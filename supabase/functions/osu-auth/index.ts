// @ts-nocheck
// osu! stats — единый backend для OAuth, каталога игроков, профилей,
// сравнения и админ-панели. Внешних импортов нет, чтобы функция собиралась
// в редакторе Supabase без дополнительной сборки.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
};

const OSU_API = 'https://osu.ppy.sh/api/v2';
const OSU_CLIENT_ID = (Deno.env.get('OSU_CLIENT_ID') ?? '').trim();
const OSU_CLIENT_SECRET = (Deno.env.get('OSU_CLIENT_SECRET') ?? '').trim();
const OSU_REDIRECT_URI = (Deno.env.get('OSU_REDIRECT_URI') ?? '').trim();
const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');

const ROOT_ADMIN_USERNAME = 'myangelanton';
const MODES = ['osu', 'taiko', 'fruits', 'mania'];
const ONLINE_WINDOW_MS = 30 * 60 * 1000;
const SKILLS_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_PUBLIC_USERS = 1000;

class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

function getServiceKey() {
  const bundle = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (bundle) {
    try {
      const parsed = JSON.parse(bundle);
      const key = parsed?.default ?? Object.values(parsed ?? {})[0];
      if (typeof key === 'string' && key.trim()) return key.trim();
    } catch (err) {
      console.error('Unable to parse SUPABASE_SECRET_KEYS', err);
    }
  }
  return (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function errorResponse(err) {
  if (err instanceof ApiError) {
    return jsonResponse({ error: err.message, code: err.code, ...(err.extra ?? {}) }, err.status);
  }
  console.error('UNHANDLED ERROR:', err);
  return jsonResponse(
    {
      error: 'Не удалось выполнить запрос. Попробуйте ещё раз чуть позже.',
      code: 'server_error',
    },
    500,
  );
}

function modeFrom(value) {
  const mode = String(value ?? 'osu').toLowerCase();
  return MODES.includes(mode) ? mode : 'osu';
}

function toInt(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function round(value, digits = 2) {
  const n = Number(value);
  return Number.isFinite(n) ? Number(n.toFixed(digits)) : null;
}

function bearer(req) {
  const header = req.headers.get('Authorization') ?? '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function encodeFilter(value) {
  return encodeURIComponent(String(value));
}

// ---------- Supabase REST (service role) ----------

async function sb(path, { method = 'GET', body, prefer = '' } = {}) {
  const key = getServiceKey();
  if (!SUPABASE_URL || !key) {
    console.error('Supabase environment is incomplete');
    throw new ApiError(500, 'server_error', 'Сервер сайта не настроен: отсутствуют ключи Supabase.');
  }

  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };
  if (prefer) headers.Prefer = prefer;

  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    console.error('Supabase network error:', err);
    throw new ApiError(502, 'database_unavailable', 'База данных временно недоступна.');
  }

  const text = await res.text();
  if (!res.ok) {
    console.error(`Supabase error ${res.status} for ${method} ${path}:`, text.slice(0, 800));
    if (res.status === 404) {
      throw new ApiError(
        500,
        'database_not_ready',
        'База сайта ещё не инициализирована. Примените SQL-миграцию из папки supabase/migrations.',
      );
    }
    throw new ApiError(500, 'server_error', 'Ошибка базы данных сайта. Попробуйте ещё раз позже.');
  }

  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (err) {
    console.error('Invalid JSON from Supabase:', text.slice(0, 300));
    return null;
  }
}

// ---------- osu! API ----------

async function osuFetch(token, path) {
  let res;
  try {
    res = await fetch(`${OSU_API}${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
  } catch (err) {
    console.error('osu! API network error:', err);
    throw new ApiError(502, 'osu_unavailable', 'osu! API временно недоступен. Попробуйте позже.');
  }

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }

  if (!res.ok) {
    console.error(`osu! API ${res.status} ${path}:`, text.slice(0, 400));
    if (res.status === 401) {
      throw new ApiError(401, 'osu_unauthorized', 'Сессия osu! истекла. Войдите заново.');
    }
    if (res.status === 404) {
      throw new ApiError(404, 'osu_not_found', 'Игрок не найден в osu!. Проверьте ник или ID.');
    }
    if (res.status === 429) {
      throw new ApiError(429, 'osu_rate_limited', 'osu! временно ограничил запросы. Попробуйте через минуту.');
    }
    throw new ApiError(
      res.status >= 500 ? 502 : 400,
      'osu_error',
      data?.error ?? data?.message ?? 'osu! API не смог выполнить запрос.',
    );
  }
  return data;
}

async function osuOAuth(payload) {
  let res;
  try {
    res = await fetch('https://osu.ppy.sh/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ client_id: Number(OSU_CLIENT_ID) || OSU_CLIENT_ID, client_secret: OSU_CLIENT_SECRET, ...payload }),
    });
  } catch (err) {
    console.error('osu! OAuth network error:', err);
    throw new ApiError(502, 'osu_unavailable', 'osu! OAuth временно недоступен.');
  }
  const text = await res.text();
  return new Response(text, {
    status: res.status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function readJson(req, optional = false) {
  try {
    return await req.json();
  } catch {
    if (optional) return {};
    throw new ApiError(400, 'bad_request', 'Некорректный формат запроса.');
  }
}

// ---------- Пользователи сайта ----------

function accuracyOf(stats) {
  if (!stats) return null;
  if (stats.accuracy !== undefined && stats.accuracy !== null) {
    const n = Number(stats.accuracy);
    if (Number.isFinite(n)) return round(n <= 1 ? n * 100 : n, 2);
  }
  if (stats.hit_accuracy !== undefined && stats.hit_accuracy !== null) {
    const n = Number(stats.hit_accuracy);
    if (Number.isFinite(n)) return round(n, 2);
  }
  return null;
}

function summarizeProfile(profile, mode) {
  const stats = profile?.statistics;
  if (!stats || typeof stats !== 'object') return null;
  const summary = {
    pp: stats.pp === null || stats.pp === undefined ? null : round(stats.pp, 2),
    global_rank: stats.global_rank ?? null,
    country_rank: stats.country_rank ?? null,
    accuracy: accuracyOf(stats),
    play_count: stats.play_count ?? null,
    level: stats.level?.current ?? null,
    max_combo: stats.maximum_combo ?? null,
    mode,
    updated_at: new Date().toISOString(),
  };
  const hasAnything = Object.entries(summary).some(
    ([key, value]) => key !== 'mode' && key !== 'updated_at' && value !== null,
  );
  return hasAnything ? summary : null;
}

function publicUser(row) {
  return {
    osu_id: Number(row.osu_id),
    username: row.username,
    avatar_url: row.avatar_url,
    country_code: row.country_code,
    is_admin: Boolean(row.is_admin),
    is_root_admin: Boolean(row.is_root_admin),
    is_featured: Boolean(row.is_featured),
    last_mode: row.last_mode ?? 'osu',
    stats: row.stats ?? {},
    created_at: row.created_at,
    last_seen_at: row.last_seen_at,
  };
}

function adminUser(row) {
  return {
    ...publicUser(row),
    is_banned: Boolean(row.is_banned),
    ban_reason: row.ban_reason ?? null,
    is_hidden: Boolean(row.is_hidden),
    admin_note: row.admin_note ?? null,
    updated_at: row.updated_at,
  };
}

async function getSiteRow(osuId) {
  const rows = await sb(`site_users?osu_id=eq.${encodeFilter(osuId)}&select=*`);
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

async function getAnnouncement() {
  const rows = await sb('site_settings?key=eq.announcement&select=*');
  const row = Array.isArray(rows) ? rows[0] : null;
  const value = row?.value ?? null;
  if (!row || !value || !value.active || !String(value.text ?? '').trim()) return null;
  return {
    text: String(value.text).trim(),
    active: true,
    updated_at: row.updated_at,
  };
}

function bannedError(row) {
  return new ApiError(
    403,
    'banned',
    'Доступ к сайту ограничен администратором.',
    { reason: row.ban_reason ?? '' },
  );
}

async function getViewer(req) {
  const token = bearer(req);
  if (!token) throw new ApiError(401, 'osu_unauthorized', 'Нужна авторизация через osu!.');
  const me = await osuFetch(token, '/me');
  const row = await getSiteRow(me.id);
  if (!row) {
    throw new ApiError(403, 'not_registered', 'Профиль сайта ещё не создан. Обновите страницу или войдите заново.');
  }
  if (row.is_banned) throw bannedError(row);
  return { token, me, viewer: row };
}

function requireAdmin(viewer) {
  if (!viewer?.is_admin && !viewer?.is_root_admin) {
    throw new ApiError(403, 'forbidden', 'Это действие доступно только администратору сайта.');
  }
}

async function logAdmin(viewer, action, target, details = {}) {
  try {
    await sb('admin_audit', {
      method: 'POST',
      prefer: 'return=minimal',
      body: {
        admin_osu_id: Number(viewer.me.id),
        admin_username: viewer.viewer.username,
        action,
        target_osu_id: target ? Number(target.osu_id) : null,
        target_username: target?.username ?? null,
        details,
      },
    });
  } catch (err) {
    console.error('Audit log failed:', err);
  }
}

// ---------- Навыки osu!Skills (публичная страница игрока) ----------

function decodeHtml(value) {
  return String(value ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .trim();
}

function parseOsuSkills(html) {
  const skills = [];
  const seen = new Set();
  const skillRe = /<div class="skillLabel">(?:<a[^>]*\/skill\/([a-z]+)[^>]*>([^<]+)<\/a>|([^<]+))<\/div>\s*<output class="skillValue">\s*([\d.]+)\s*<\/output>/gi;
  let match;
  while ((match = skillRe.exec(html)) !== null) {
    const key = (match[1] || match[3] || match[2] || '').trim().toLowerCase();
    const name = decodeHtml(match[2] || match[3] || match[1]);
    const value = Number(match[4]);
    if (!key || seen.has(key) || !Number.isFinite(value)) continue;
    seen.add(key);
    skills.push({ key, name, value });
  }
  const titleMatch = html.match(/<div class="userRankTitle"[^>]*>([\s\S]*?)<\/div>/i);
  const title = titleMatch ? decodeHtml(titleMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')) : null;
  return { skills, title: title || null };
}

async function fetchOsuSkills(username, osuId, mode = 'osu', force = false) {
  const sourceUrl = `https://osuskills.com/user/${encodeURIComponent(username)}`;
  const base = {
    available: false,
    username,
    mode,
    title: null,
    skills: [],
    source: 'osu!Skills',
    source_url: sourceUrl,
    fetched_at: null,
    cached: false,
  };
  if (mode !== 'osu') {
    return { ...base, reason: 'mode_not_supported' };
  }

  let cached = null;
  try {
    const rows = await sb(`osu_skills_cache?osu_id=eq.${encodeFilter(osuId)}&select=*`);
    cached = Array.isArray(rows) ? rows[0] : null;
  } catch (err) {
    console.error('Skills cache read failed:', err);
  }

  if (!force && cached?.data && Date.now() - new Date(cached.fetched_at).getTime() < SKILLS_TTL_MS) {
    return { ...cached.data, cached: true };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    let res;
    try {
      res = await fetch(sourceUrl, {
        headers: {
          Accept: 'text/html,application/xhtml+xml',
          'User-Agent': 'osu57-stats/1.0 (https://github.com/Anton-VibeCode/Osu-57)',
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new Error(`osu!Skills HTTP ${res.status}`);
    const html = await res.text();
    const parsed = parseOsuSkills(html);
    const data = {
      ...base,
      title: parsed.title,
      skills: parsed.skills,
      available: parsed.skills.some((s) => s.value > 0),
      fetched_at: new Date().toISOString(),
      cached: false,
    };
    if (!data.available && parsed.skills.every((s) => s.value === 0)) {
      data.reason = 'not_calculated';
    }

    try {
      await sb('osu_skills_cache?on_conflict=osu_id', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: {
          osu_id: Number(osuId),
          username,
          data,
          fetched_at: data.fetched_at,
        },
      });
    } catch (err) {
      console.error('Skills cache write failed:', err);
    }
    return data;
  } catch (err) {
    console.error('osu!Skills fetch failed:', err);
    if (cached?.data) {
      return { ...cached.data, cached: true, stale: true, reason: 'source_unavailable' };
    }
    return { ...base, reason: 'source_unavailable' };
  }
}

// ---------- Endpoint handlers ----------

async function handleSync(req) {
  const body = await readJson(req, true);
  const mode = modeFrom(body?.mode);
  const token = bearer(req);
  if (!token) throw new ApiError(401, 'osu_unauthorized', 'Нужна авторизация через osu!.');

  const profile = await osuFetch(token, `/me/${mode}`);
  if (!profile?.id || !profile?.username) {
    throw new ApiError(502, 'osu_error', 'osu! вернул неполные данные профиля.');
  }

  const osuId = Number(profile.id);
  const existing = await getSiteRow(osuId);
  if (existing?.is_banned) throw bannedError(existing);

  const isRootName = String(profile.username).trim().toLowerCase() === ROOT_ADMIN_USERNAME;
  const isRoot = Boolean(existing?.is_root_admin) || isRootName;
  const isAdmin = Boolean(existing?.is_admin) || isRoot;
  const stats = { ...(existing?.stats ?? {}) };
  const summary = summarizeProfile(profile, mode);
  if (summary) stats[mode] = summary;
  else if (!(mode in stats)) stats[mode] = null;

  const now = new Date().toISOString();
  const payload = {
    osu_id: osuId,
    username: profile.username,
    avatar_url: profile.avatar_url ?? null,
    country_code: profile.country_code ?? profile.country?.code ?? null,
    is_admin: isAdmin,
    is_root_admin: isRoot,
    stats,
    last_mode: mode,
    updated_at: now,
    last_seen_at: now,
  };

  const rows = await sb('site_users?on_conflict=osu_id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=representation',
    body: payload,
  });
  const saved = Array.isArray(rows) ? rows[0] : payload;

  return jsonResponse({
    viewer: publicUser(saved),
    profile,
    announcement: await getAnnouncement(),
  });
}

async function handleDirectory(req, url) {
  await getViewer(req);
  const mode = modeFrom(url.searchParams.get('mode'));
  const search = String(url.searchParams.get('search') ?? '').trim().toLowerCase().slice(0, 64);
  const sortRaw = String(url.searchParams.get('sort') ?? 'pp').toLowerCase();
  const sort = ['pp', 'rank', 'recent', 'name', 'new'].includes(sortRaw) ? sortRaw : 'pp';
  const limit = Math.min(50, Math.max(1, toInt(url.searchParams.get('limit'), 24)));
  const offset = Math.max(0, toInt(url.searchParams.get('offset'), 0));

  const rows = await sb(
    'site_users?select=osu_id,username,avatar_url,country_code,is_admin,is_root_admin,is_featured,stats,last_seen_at,created_at,last_mode&is_hidden=eq.false&is_banned=eq.false&order=last_seen_at.desc&limit=1000',
  );
  const all = Array.isArray(rows) ? rows.slice(0, MAX_PUBLIC_USERS) : [];
  const now = Date.now();

  let list = all;
  if (search) {
    list = list.filter(
      (row) => String(row.username ?? '').toLowerCase().includes(search) || String(row.osu_id) === search,
    );
  }

  const summaryOf = (row) => row.stats?.[mode] ?? null;
  const numeric = (value, fallback = Number.POSITIVE_INFINITY) =>
    value === null || value === undefined || !Number.isFinite(Number(value)) ? fallback : Number(value);

  if (sort === 'pp') {
    list = [...list].sort(
      (a, b) => numeric(summaryOf(a)?.pp) - numeric(summaryOf(b)?.pp) || String(a.username).localeCompare(String(b.username)),
    );
  } else if (sort === 'rank') {
    list = [...list].sort(
      (a, b) =>
        numeric(summaryOf(a)?.global_rank) - numeric(summaryOf(b)?.global_rank) ||
        numeric(summaryOf(a)?.pp) - numeric(summaryOf(b)?.pp),
    );
  } else if (sort === 'name') {
    list = [...list].sort((a, b) => String(a.username).localeCompare(String(b.username), 'ru'));
  } else if (sort === 'new') {
    list = [...list].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  } else {
    list = [...list].sort((a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime());
  }

  const total = list.length;
  const online = all.filter((row) => now - new Date(row.last_seen_at).getTime() <= ONLINE_WINDOW_MS).length;
  const users = list.slice(offset, offset + limit).map((row) => ({
    ...publicUser(row),
    summary: summaryOf(row),
  }));

  return jsonResponse({ users, total, online, mode, sort, limit, offset });
}

async function handleProfile(req, url) {
  const { token } = await getViewer(req);
  const mode = modeFrom(url.searchParams.get('mode'));
  const rawId = url.searchParams.get('id');
  const username = url.searchParams.get('username');
  if (!rawId && !username) throw new ApiError(400, 'bad_request', 'Укажите ID или ник игрока.');
  const identifier = rawId || username;
  const profile = await osuFetch(token, `/users/${encodeURIComponent(identifier)}/${mode}`);
  if (!profile?.id) throw new ApiError(404, 'osu_not_found', 'Игрок не найден в osu!.');

  const [row, skills] = await Promise.all([
    getSiteRow(profile.id),
    fetchOsuSkills(profile.username, profile.id, mode),
  ]);

  return jsonResponse({
    profile,
    site: row ? publicUser(row) : null,
    skills,
  });
}

async function handleCompare(req, url) {
  const { token, me, viewer } = await getViewer(req);
  const mode = modeFrom(url.searchParams.get('mode'));
  const otherId = url.searchParams.get('other_id') || url.searchParams.get('id');
  const otherUsername = url.searchParams.get('username');
  if (!otherId && !otherUsername) throw new ApiError(400, 'bad_request', 'Выберите игрока для сравнения.');

  const otherProfile = await osuFetch(
    token,
    `/users/${encodeURIComponent(otherId || otherUsername)}/${mode}`,
  );
  if (!otherProfile?.id) throw new ApiError(404, 'osu_not_found', 'Игрок не найден в osu!.');
  if (Number(otherProfile.id) === Number(me.id)) {
    throw new ApiError(400, 'self_compare', 'Нельзя сравнить профиль с самим собой. Выберите другого игрока.');
  }

  const safeRecent = async (osuId) => {
    try {
      const result = await osuFetch(token, `/users/${osuId}/scores/recent?mode=${mode}&limit=50&include_fails=0`);
      return Array.isArray(result) ? result : [];
    } catch (err) {
      console.error('Recent scores failed for compare:', err);
      return [];
    }
  };

  const [myProfile, mySkills, otherSkills, myRecent, otherRecent, otherRow] = await Promise.all([
    osuFetch(token, `/users/${me.id}/${mode}`),
    fetchOsuSkills(me.username, me.id, mode),
    fetchOsuSkills(otherProfile.username, otherProfile.id, mode),
    safeRecent(me.id),
    safeRecent(otherProfile.id),
    getSiteRow(otherProfile.id),
  ]);

  return jsonResponse({
    mode,
    viewer: publicUser(viewer),
    me: { profile: myProfile, skills: mySkills },
    other: {
      profile: otherProfile,
      skills: otherSkills,
      site: otherRow ? publicUser(otherRow) : null,
    },
    recent: { me: myRecent, other: otherRecent },
  });
}

async function handleAdminOverview(req) {
  const viewer = await getViewer(req);
  requireAdmin(viewer.viewer);

  const [rawRows, auditRows, announcement] = await Promise.all([
    sb('site_users?select=*&order=last_seen_at.desc&limit=1000'),
    sb('admin_audit?select=*&order=created_at.desc&limit=8'),
    getAnnouncement(),
  ]);
  const rows = Array.isArray(rawRows) ? rawRows : [];
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  const registrations = [];
  for (let i = 13; i >= 0; i--) {
    const date = new Date(now - i * dayMs).toISOString().slice(0, 10);
    registrations.push({
      date,
      count: rows.filter((row) => new Date(row.created_at).toISOString().slice(0, 10) === date).length,
    });
  }

  const mode_distribution = MODES.map((mode) => ({
    mode,
    count: rows.filter((row) => row.stats?.[mode] && row.stats[mode].pp !== null).length,
  }));

  const top_players = MODES.map((mode) => ({
    mode,
    users: [...rows]
      .filter((row) => row.stats?.[mode] && Number.isFinite(Number(row.stats[mode].pp)))
      .sort((a, b) => Number(b.stats[mode].pp) - Number(a.stats[mode].pp))
      .slice(0, 5)
      .map((row) => ({
        osu_id: Number(row.osu_id),
        username: row.username,
        avatar_url: row.avatar_url,
        pp: round(row.stats[mode].pp, 2),
        global_rank: row.stats[mode].global_rank ?? null,
      })),
  }));

  const countryMap = new Map();
  for (const row of rows) {
    const code = String(row.country_code ?? '').toUpperCase();
    if (!code) continue;
    countryMap.set(code, (countryMap.get(code) ?? 0) + 1);
  }
  const countries = [...countryMap.entries()]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  const recent = [...rows]
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 6)
    .map(adminUser);

  return jsonResponse({
    metrics: {
      total: rows.length,
      online: rows.filter((row) => now - new Date(row.last_seen_at).getTime() <= ONLINE_WINDOW_MS).length,
      new_7d: rows.filter((row) => now - new Date(row.created_at).getTime() <= 7 * dayMs).length,
      banned: rows.filter((row) => row.is_banned).length,
      hidden: rows.filter((row) => row.is_hidden).length,
      admins: rows.filter((row) => row.is_admin).length,
      featured: rows.filter((row) => row.is_featured).length,
    },
    registrations,
    mode_distribution,
    top_players,
    countries,
    recent,
    announcement,
    audit: Array.isArray(auditRows) ? auditRows : [],
  });
}

async function handleAdminUsers(req, url) {
  const viewer = await getViewer(req);
  requireAdmin(viewer.viewer);

  const search = String(url.searchParams.get('search') ?? '').trim().toLowerCase().slice(0, 64);
  const statusRaw = String(url.searchParams.get('status') ?? 'all').toLowerCase();
  const status = ['all', 'online', 'admins', 'banned', 'hidden', 'featured'].includes(statusRaw) ? statusRaw : 'all';
  const rows = await sb('site_users?select=*&order=last_seen_at.desc&limit=1000');
  const now = Date.now();
  let users = Array.isArray(rows) ? rows : [];

  if (search) {
    users = users.filter(
      (row) => String(row.username ?? '').toLowerCase().includes(search) || String(row.osu_id) === search,
    );
  }
  if (status === 'online') {
    users = users.filter((row) => now - new Date(row.last_seen_at).getTime() <= ONLINE_WINDOW_MS);
  } else if (status === 'admins') {
    users = users.filter((row) => row.is_admin);
  } else if (status === 'banned') {
    users = users.filter((row) => row.is_banned);
  } else if (status === 'hidden') {
    users = users.filter((row) => row.is_hidden);
  } else if (status === 'featured') {
    users = users.filter((row) => row.is_featured);
  }

  return jsonResponse({ users: users.map(adminUser), total: users.length, status });
}

const ADMIN_ACTIONS = {
  ban: 'Пользователь заблокирован',
  unban: 'Блокировка снята',
  hide: 'Профиль скрыт из каталога',
  unhide: 'Профиль возвращён в каталог',
  feature: 'Игрок добавлен в рекомендуемые',
  unfeature: 'Игрок убран из рекомендуемых',
  promote: 'Выданы права администратора',
  demote: 'Права администратора сняты',
  note: 'Изменена заметка администратора',
  refresh_skills: 'Обновлён кэш навыков osu!Skills',
};

async function handleAdminUserUpdate(req, url, idText) {
  const viewer = await getViewer(req);
  requireAdmin(viewer.viewer);
  const osuId = Number(idText);
  if (!Number.isFinite(osuId) || osuId <= 0) throw new ApiError(400, 'bad_request', 'Некорректный ID игрока.');
  const body = await readJson(req);
  const action = String(body?.action ?? '').trim().toLowerCase();
  if (!(action in ADMIN_ACTIONS)) throw new ApiError(400, 'bad_request', 'Неизвестное действие.');

  const target = await getSiteRow(osuId);
  if (!target) throw new ApiError(404, 'not_found', 'Игрок не найден в каталоге сайта.');

  const isSelf = Number(target.osu_id) === Number(viewer.me.id) || Number(target.osu_id) === Number(viewer.viewer.osu_id);
  const targetIsRoot = Boolean(target.is_root_admin);
  const viewerIsRoot = Boolean(viewer.viewer.is_root_admin);
  const patch = { updated_at: new Date().toISOString() };
  const details = {};
  let auditAction = action;
  let updated = null;
  let skillsResult = null;

  if (action === 'ban') {
    if (targetIsRoot) throw new ApiError(403, 'forbidden', 'Нельзя заблокировать главного администратора.');
    if (isSelf) throw new ApiError(400, 'bad_request', 'Нельзя заблокировать самого себя.');
    const reason = String(body?.reason ?? '').trim().slice(0, 300);
    patch.is_banned = true;
    patch.ban_reason = reason || null;
    details.reason = reason || null;
  } else if (action === 'unban') {
    patch.is_banned = false;
    patch.ban_reason = null;
  } else if (action === 'hide') {
    if (targetIsRoot) throw new ApiError(403, 'forbidden', 'Нельзя скрыть главного администратора.');
    if (isSelf) throw new ApiError(400, 'bad_request', 'Нельзя скрыть собственный профиль.');
    patch.is_hidden = true;
  } else if (action === 'unhide') {
    patch.is_hidden = false;
  } else if (action === 'feature') {
    patch.is_featured = true;
  } else if (action === 'unfeature') {
    patch.is_featured = false;
  } else if (action === 'promote') {
    if (!viewerIsRoot) throw new ApiError(403, 'forbidden', 'Назначать администраторов может только главный администратор.');
    if (!target.is_admin) {
      patch.is_admin = true;
    } else {
      throw new ApiError(400, 'bad_request', 'Игрок уже является администратором.');
    }
  } else if (action === 'demote') {
    if (!viewerIsRoot) throw new ApiError(403, 'forbidden', 'Снимать администраторов может только главный администратор.');
    if (targetIsRoot) throw new ApiError(403, 'forbidden', 'Нельзя снять права с главного администратора.');
    if (isSelf) throw new ApiError(400, 'bad_request', 'Нельзя снять права с самого себя.');
    if (!target.is_admin) throw new ApiError(400, 'bad_request', 'Игрок не является администратором.');
    patch.is_admin = false;
  } else if (action === 'note') {
    const note = String(body?.note ?? '').trim().slice(0, 500);
    patch.admin_note = note || null;
    details.note = note || null;
  } else if (action === 'refresh_skills') {
    await sb(`osu_skills_cache?osu_id=eq.${encodeFilter(osuId)}`, { method: 'DELETE', prefer: 'return=minimal' });
    skillsResult = await fetchOsuSkills(target.username, target.osu_id, 'osu', true);
    details.available = Boolean(skillsResult.available);
  }

  if (Object.keys(patch).length > 1) {
    const rows = await sb(`site_users?osu_id=eq.${encodeFilter(osuId)}`, {
      method: 'PATCH',
      prefer: 'return=representation',
      body: patch,
    });
    updated = Array.isArray(rows) ? rows[0] : { ...target, ...patch };
    await logAdmin(viewer, auditAction, { osu_id: osuId, username: target.username }, details);
  } else if (action === 'refresh_skills') {
    await logAdmin(viewer, auditAction, { osu_id: osuId, username: target.username }, details);
  }

  return jsonResponse({
    ok: true,
    user: updated ? adminUser(updated) : adminUser(target),
    ...(skillsResult ? { skills: skillsResult } : {}),
  });
}

async function handleAdminAnnouncement(req) {
  const viewer = await getViewer(req);
  requireAdmin(viewer.viewer);
  const body = await readJson(req);
  const text = String(body?.text ?? '').trim().slice(0, 500);
  const active = Boolean(body?.active);
  if (active && !text) throw new ApiError(400, 'bad_request', 'Текст объявления не может быть пустым.');
  const now = new Date().toISOString();
  const rows = await sb('site_settings?on_conflict=key', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=representation',
    body: {
      key: 'announcement',
      value: { text, active },
      updated_at: now,
      updated_by: Number(viewer.me.id),
    },
  });
  await logAdmin(viewer, active ? 'announcement_publish' : 'announcement_hide', null, { active });
  const row = Array.isArray(rows) ? rows[0] : null;
  return jsonResponse({
    ok: true,
    announcement: { text, active, updated_at: row?.updated_at ?? now },
  });
}

async function handleAdminAudit(req) {
  const viewer = await getViewer(req);
  requireAdmin(viewer.viewer);
  const rows = await sb('admin_audit?select=*&order=created_at.desc&limit=50');
  return jsonResponse({ entries: Array.isArray(rows) ? rows : [] });
}

// ---------- HTTP router ----------

async function route(req) {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  const url = new URL(req.url);
  const marker = '/osu-auth';
  const idx = url.pathname.indexOf(marker);
  let path = idx !== -1 ? url.pathname.slice(idx + marker.length) : url.pathname;
  if (!path.startsWith('/')) path = `/${path}`;
  path = path.replace(/\/+$/, '') || '/';

  if (path === '/token' && req.method === 'POST') {
    const body = await readJson(req);
    if (!body?.code) throw new ApiError(400, 'bad_request', 'В запросе нет кода авторизации.');
    return osuOAuth({
      code: body.code,
      grant_type: 'authorization_code',
      redirect_uri: OSU_REDIRECT_URI,
    });
  }

  if (path === '/refresh' && req.method === 'POST') {
    const body = await readJson(req);
    if (!body?.refresh_token) throw new ApiError(400, 'bad_request', 'В запросе нет refresh_token.');
    return osuOAuth({
      grant_type: 'refresh_token',
      refresh_token: body.refresh_token,
    });
  }

  // Прокси к osu! API сохраняем для совместимости со старым фронтендом.
  if (path.startsWith('/api/') && req.method === 'GET') {
    const osuPath = path.replace(/^\/api/, '');
    const authHeader = req.headers.get('Authorization') ?? '';
    const osuRes = await fetch(`${OSU_API}${osuPath}${url.search}`, {
      method: 'GET',
      headers: { Authorization: authHeader, Accept: 'application/json' },
    });
    const text = await osuRes.text();
    return new Response(text, {
      status: osuRes.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (path === '/sync' && req.method === 'POST') return handleSync(req);
  if (path === '/directory' && req.method === 'GET') return handleDirectory(req, url);
  if (path === '/profile' && req.method === 'GET') return handleProfile(req, url);
  if (path === '/compare' && req.method === 'GET') return handleCompare(req, url);
  if (path === '/admin/overview' && req.method === 'GET') return handleAdminOverview(req);
  if (path === '/admin/users' && req.method === 'GET') return handleAdminUsers(req, url);
  if (path === '/admin/announcement' && req.method === 'POST') return handleAdminAnnouncement(req);
  if (path === '/admin/audit' && req.method === 'GET') return handleAdminAudit(req);

  const userMatch = path.match(/^\/admin\/users\/(\d+)$/);
  if (userMatch && req.method === 'PATCH') return handleAdminUserUpdate(req, url, userMatch[1]);

  throw new ApiError(404, 'not_found', 'Метод API не найден.');
}

Deno.serve(async (req) => {
  try {
    return await route(req);
  } catch (err) {
    return errorResponse(err);
  }
});
