const FUNCTION_URL = 'https://zlnuzfqqlofqhibtrgzq.supabase.co/functions/v1/osu-auth';

const SKILL_RU = {
  aim: 'Прицеливание (Aim)',
  speed: 'Скорость (Speed)',
  precision: 'Точность (Precision)',
  accuracy: 'Аккуратность (Accuracy)',
  reading: 'Чтение (Reading)',
  stamina: 'Выносливость (Stamina)',
  tenacity: 'Упорство (Tenacity)',
  agility: 'Ловкость (Agility)',
  memory: 'Память (Memory)',
  tap: 'Тап (Tap)',
  rhythm: 'Ритм (Rhythm)',
  flow: 'Поток (Flow)',
  consistency: 'Стабильность (Consistency)',
};

let currentMode = 'osu';
let currentViewer = null;
let compareTarget = '';

async function refreshAccessToken() {
  const refreshToken = sessionStorage.getItem('osu_refresh_token');
  if (!refreshToken) throw new Error('Нет refresh_token — войди заново');
  const res = await fetch(`${FUNCTION_URL}/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'Не удалось обновить токен');
  }
  sessionStorage.setItem('osu_access_token', data.access_token);
  if (data.refresh_token) sessionStorage.setItem('osu_refresh_token', data.refresh_token);
  const expiresIn = Number(data.expires_in ?? 3600);
  sessionStorage.setItem('osu_token_expires_at', String(Date.now() + expiresIn * 1000));
  return data.access_token;
}

async function getValidAccessToken() {
  const token = sessionStorage.getItem('osu_access_token');
  const expiresAt = Number(sessionStorage.getItem('osu_token_expires_at') ?? 0);
  if (!token || (expiresAt && Date.now() > expiresAt - 30000)) {
    return await refreshAccessToken();
  }
  return token;
}

async function apiFetch(path, options = {}) {
  let token = await getValidAccessToken();
  const doFetch = async (t) => {
    const headers = { ...(options.headers || {}), Authorization: `Bearer ${t}` };
    if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    return fetch(`${FUNCTION_URL}${path}`, { ...options, headers });
  };

  let res = await doFetch(token);
  if (res.status === 401) {
    token = await refreshAccessToken();
    res = await doFetch(token);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Ошибка API (${res.status})`);
  }
  return data;
}

function skillNameRu(skill) {
  const key = String(skill.key || '').toLowerCase();
  return SKILL_RU[key] || skill.name || key;
}

function formatPlayTime(seconds) {
  const s = Number(seconds || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h} ч ${m} мин`;
}

function renderSkills(skills, containerId) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!skills || !skills.skills || !skills.skills.length) {
    el.innerHTML = `<p class="muted">Навыки osu!Skills не рассчитаны или недоступны (только для osu! std).</p>`;
    return;
  }
  el.innerHTML = skills.skills
    .map((s) => `
      <div class="skill-card">
        <div class="skill-name">${skillNameRu(s)}</div>
        <div class="skill-value">${Number(s.value).toFixed(2)}</div>
      </div>
    `)
    .join('');
}

function recentFilter7d(scores) {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  return (scores || []).filter((s) => new Date(s.created_at).getTime() >= cutoff);
}

function renderRecent(scores, containerId) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const list = recentFilter7d(scores);
  if (!list.length) {
    el.innerHTML = `<p class="muted">За последние 7 дней сыгранных карт нет.</p>`;
    return;
  }
  const totalPp = list.reduce((sum, s) => sum + (Number(s.pp) || 0), 0);
  const rows = list
    .map((s) => {
      const pp = s.pp ? `${Math.round(s.pp)}pp` : '—';
      const acc = ((Number(s.accuracy) || 0) * 100).toFixed(2);
      const rank = s.rank ?? '—';
      const title = s.beatmap?.title ?? 'Unknown';
      const version = s.beatmap?.version ? ` [${s.beatmap.version}]` : '';
      const artist = s.beatmapset?.artist ?? '';
      const mods = Array.isArray(s.mods) && s.mods.length ? s.mods.join(', ') : '';
      const date = new Date(s.created_at).toLocaleString('ru-RU');
      return `
        <div class="recent-row">
          <div class="recent-map">
            <div>${artist} — ${title}${version}</div>
            <div class="recent-sub">${mods ? `Моды: ${mods}` : 'Без модов'} · Комбо: ${s.max_combo ?? '—'} · Промахи: ${s.statistics?.count_miss ?? 0}</div>
          </div>
          <div class="recent-meta">
            <span class="rank rank-${String(rank).toLowerCase()}">${rank}</span>
            <span>${acc}%</span>
            <span>${pp}</span>
            <span>${date}</span>
          </div>
        </div>
      `;
    })
    .join('');
  el.innerHTML = `<p class="muted">Сыграно за 7 дней: ${list.length}. Суммарно PP за карты: ${Math.round(totalPp)}pp.</p>${rows}`;
}

function renderProfileCard(containerId, profile, skills, site, options = {}) {
  const el = document.getElementById(containerId);
  if (!el || !profile) return;
  const stats = profile.statistics || {};
  const grades = stats.grade_counts || {};
  const flag = profile.country_code ? profile.country_code.toUpperCase() : '—';
  const joinDate = profile.join_date ? new Date(profile.join_date).toLocaleDateString('ru-RU') : '—';

  el.innerHTML = `
    <div class="profile-big" style="border-color: ${profile.profile_colour || 'var(--border)'}">
      <img class="avatar" src="${profile.avatar_url}" alt="avatar" />
      <div class="profile-info">
        <div class="profile-name">
          ${profile.username}
          ${site?.is_admin ? '<span class="badge badge-admin">ADMIN</span>' : ''}
          ${site?.is_root_admin ? '<span class="badge badge-root">ROOT</span>' : ''}
          <span class="badge badge-country">${flag}</span>
        </div>
        <div class="profile-meta">В osu! с ${joinDate} · Подписчики: ${profile.follower_count ?? 0} · Саппортер: ${profile.is_supporter ? 'да' : 'нет'}</div>
        <div class="profile-rows">
          <div class="row"><span>PP</span><b>${Math.round(stats.pp || 0)}</b></div>
          <div class="row"><span>Глобальный ранг</span><b>#${stats.global_rank ?? '—'}</b></div>
          <div class="row"><span>Ранг в стране</span><b>#${stats.country_rank ?? '—'}</b></div>
          <div class="row"><span>Точность</span><b>${Number(stats.hit_accuracy || 0).toFixed(2)}%</b></div>
          <div class="row"><span>Игр сыграно</span><b>${stats.play_count ?? 0}</b></div>
          <div class="row"><span>Время в игре</span><b>${formatPlayTime(stats.play_time)}</b></div>
          <div class="row"><span>Уровень</span><b>${stats.level?.current ?? '—'}</b></div>
          <div class="row"><span>Макс. комбо</span><b>${stats.maximum_combo ?? '—'}</b></div>
          <div class="row"><span>Ranked Score</span><b>${Number(stats.ranked_score || 0).toLocaleString('ru-RU')}</b></div>
          <div class="row"><span>Всего попаданий</span><b>${Number(stats.total_hits || 0).toLocaleString('ru-RU')}</b></div>
          <div class="row"><span>Оценки SS / S / A</span><b>${grades.ssh + grades.ss || 0} / ${grades.sh + grades.s || 0} / ${grades.a || 0}</b></div>
          <div class="row"><span>PP в профиле</span><b>${Math.round(stats.pp || 0)}</b></div>
        </div>
        ${options.showCompareButton ? `<button class="btn-primary profile-compare-inline" data-compare-user="${profile.username}">Сравнить с моим профилем</button>` : ''}
      </div>
    </div>
  `;

  renderSkills(skills, options.skillsContainerId || 'my-skills');
}

function renderDirectory(users, total, online) {
  const el = document.getElementById('directory-list');
  const onlineEl = document.getElementById('online-count');
  if (onlineEl) onlineEl.textContent = `Онлайн: ${online} · Всего: ${total}`;
  if (!el) return;
  if (!users.length) {
    el.innerHTML = '<p class="muted">Игроки не найдены.</p>';
    return;
  }
  el.innerHTML = users
    .map((u) => {
      const s = u.summary || {};
      return `
        <div class="user-row">
          <img class="user-avatar" src="${u.avatar_url || ''}" alt="" />
          <div class="user-main">
            <div class="user-name">${u.username} ${u.is_admin ? '<span class="badge badge-admin">ADMIN</span>' : ''}</div>
            <div class="user-sub">PP: ${s.pp != null ? Math.round(s.pp) : '—'} · Ранг: #${s.global_rank ?? '—'} · Точность: ${s.accuracy != null ? s.accuracy + '%' : '—'}</div>
          </div>
          <div class="user-actions">
            <button class="btn-ghost" data-open-profile="${u.username}">Профиль</button>
            <button class="btn-primary" data-compare-user="${u.username}">Сравнить</button>
          </div>
        </div>
      `;
    })
    .join('');
}

function periodCutoff(days) {
  return Date.now() - Number(days) * 24 * 60 * 60 * 1000;
}

function sumPpInPeriod(scores, days) {
  const cutoff = periodCutoff(days);
  return (scores || [])
    .filter((s) => new Date(s.created_at).getTime() >= cutoff)
    .reduce((sum, s) => sum + (Number(s.pp) || 0), 0);
}

function renderComparison(data, selected, periodDays) {
  const me = data.me.profile;
  const other = data.other.profile;
  const mStats = me.statistics || {};
  const oStats = other.statistics || {};
  const mGrades = mStats.grade_counts || {};
  const oGrades = oStats.grade_counts || {};

  const rows = [];
  if (selected.includes('pp')) rows.push({ label: 'PP', my: Math.round(mStats.pp || 0), other: Math.round(oStats.pp || 0) });
  if (selected.includes('rank')) rows.push({ label: 'Глобальный ранг', my: `#${mStats.global_rank ?? '—'}`, other: `#${oStats.global_rank ?? '—'}` });
  if (selected.includes('country_rank')) rows.push({ label: 'Ранг в стране', my: `#${mStats.country_rank ?? '—'}`, other: `#${oStats.country_rank ?? '—'}` });
  if (selected.includes('accuracy')) rows.push({ label: 'Точность', my: `${Number(mStats.hit_accuracy || 0).toFixed(2)}%`, other: `${Number(oStats.hit_accuracy || 0).toFixed(2)}%` });
  if (selected.includes('playcount')) rows.push({ label: 'Игр сыграно', my: mStats.play_count ?? 0, other: oStats.play_count ?? 0 });
  if (selected.includes('level')) rows.push({ label: 'Уровень', my: mStats.level?.current ?? '—', other: oStats.level?.current ?? '—' });
  if (selected.includes('maxcombo')) rows.push({ label: 'Макс. комбо', my: mStats.maximum_combo ?? '—', other: oStats.maximum_combo ?? '—' });
  if (selected.includes('score')) rows.push({ label: 'Ranked Score', my: Number(mStats.ranked_score || 0).toLocaleString('ru-RU'), other: Number(oStats.ranked_score || 0).toLocaleString('ru-RU') });
  if (selected.includes('hits')) rows.push({ label: 'Всего попаданий', my: Number(mStats.total_hits || 0).toLocaleString('ru-RU'), other: Number(oStats.total_hits || 0).toLocaleString('ru-RU') });
  if (selected.includes('grades')) rows.push({
    label: 'SS / S / A',
    my: `${mGrades.ssh + mGrades.ss || 0} / ${mGrades.sh + mGrades.s || 0} / ${mGrades.a || 0}`,
    other: `${oGrades.ssh + oGrades.ss || 0} / ${oGrades.sh + oGrades.s || 0} / ${oGrades.a || 0}`,
  });

  let html = `
    <div class="compare-grid">
      <div class="compare-col">
        <h3>${me.username}</h3>
        ${rows.map((r) => `<div class="row"><span>${r.label}</span><b>${r.my}</b></div>`).join('') || '<p class="muted">Выберите показатели выше</p>'}
      </div>
      <div class="compare-col">
        <h3>${other.username}</h3>
        ${rows.map((r) => `<div class="row"><span>${r.label}</span><b>${r.other}</b></div>`).join('') || '<p class="muted">Выберите показатели выше</p>'}
      </div>
    </div>
  `;

  if (selected.includes('skills')) {
    const mySkills = data.me.skills?.skills || [];
    const otherSkills = data.other.skills?.skills || [];
    const map = new Map();
    mySkills.forEach((s) => map.set(s.key, { name: skillNameRu(s), my: s.value, other: null }));
    otherSkills.forEach((s) => {
      const key = s.key;
      if (map.has(key)) map.get(key).other = s.value;
      else map.set(key, { name: skillNameRu(s), my: null, other: s.value });
    });
    html += `
      <h4>Навыки osu!Skills</h4>
      <div class="compare-grid">
        <div class="compare-col">
          <h3>${me.username}</h3>
          ${mySkills.map((s) => `<div class="row"><span>${skillNameRu(s)}</span><b>${Number(s.value).toFixed(2)}</b></div>`).join('') || '<p class="muted">Нет данных</p>'}
        </div>
        <div class="compare-col">
          <h3>${other.username}</h3>
          ${otherSkills.map((s) => `<div class="row"><span>${skillNameRu(s)}</span><b>${Number(s.value).toFixed(2)}</b></div>`).join('') || '<p class="muted">Нет данных</p>'}
        </div>
      </div>
    `;
  }

  if (selected.includes('ppPeriod')) {
    const myPp = sumPpInPeriod(data.recent.me, periodDays);
    const otherPp = sumPpInPeriod(data.recent.other, periodDays);
    html += `
      <h4>PP за период (${periodDays} дн.)</h4>
      <p class="muted">Сумма PP по последним 50 скорам за период (приблизительная оценка прироста).</p>
      <div class="compare-grid">
        <div class="compare-col"><h3>${me.username}</h3><div class="row"><span>Сумма PP за карты</span><b>${Math.round(myPp)}pp</b></div></div>
        <div class="compare-col"><h3>${other.username}</h3><div class="row"><span>Сумма PP за карты</span><b>${Math.round(otherPp)}pp</b></div></div>
      </div>
    `;
  }

  if (selected.includes('recent')) {
    const myRecent = (data.recent.me || []).filter((s) => new Date(s.created_at).getTime() >= periodCutoff(periodDays));
    const otherRecent = (data.recent.other || []).filter((s) => new Date(s.created_at).getTime() >= periodCutoff(periodDays));
    html += `
      <h4>Недавние игры (${periodDays} дн.)</h4>
      <div class="compare-grid">
        <div class="compare-col">
          <h3>${me.username}</h3>
          ${myRecent.slice(0, 10).map((s) => `
            <div class="recent-row">
              <div class="recent-map">${s.beatmapset?.artist ?? ''} — ${s.beatmap?.title ?? 'Unknown'}</div>
              <div class="recent-meta"><span class="rank rank-${String(s.rank).toLowerCase()}">${s.rank}</span><span>${Math.round(s.pp ?? 0)}pp</span></div>
            </div>
          `).join('') || '<p class="muted">Нет игр</p>'}
        </div>
        <div class="compare-col">
          <h3>${other.username}</h3>
          ${otherRecent.slice(0, 10).map((s) => `
            <div class="recent-row">
              <div class="recent-map">${s.beatmapset?.artist ?? ''} — ${s.beatmap?.title ?? 'Unknown'}</div>
              <div class="recent-meta"><span class="rank rank-${String(s.rank).toLowerCase()}">${s.rank}</span><span>${Math.round(s.pp ?? 0)}pp</span></div>
            </div>
          `).join('') || '<p class="muted">Нет игр</p>'}
        </div>
      </div>
    `;
  }

  if (selected.includes('common')) {
    const myMaps = new Map();
    (data.recent.me || []).forEach((s) => {
      if (new Date(s.created_at).getTime() >= periodCutoff(periodDays) && s.beatmap?.id) {
        myMaps.set(s.beatmap.id, s);
      }
    });
    const common = (data.recent.other || [])
      .filter((s) => new Date(s.created_at).getTime() >= periodCutoff(periodDays) && myMaps.has(s.beatmap?.id))
      .map((s) => ({ my: myMaps.get(s.beatmap.id), other: s }));

    html += `
      <h4>Общие карты (${periodDays} дн.) — ${common.length}</h4>
      ${common.length ? common.map((c) => `
        <div class="recent-row">
          <div class="recent-map">${c.my.beatmapset?.artist ?? ''} — ${c.my.beatmap?.title ?? 'Unknown'}</div>
          <div class="recent-meta">
            <span>${me.username}: ${Math.round(c.my.pp ?? 0)}pp (${((c.my.accuracy || 0) * 100).toFixed(1)}%)</span>
            <span>${other.username}: ${Math.round(c.other.pp ?? 0)}pp (${((c.other.accuracy || 0) * 100).toFixed(1)}%)</span>
          </div>
        </div>
      `).join('') : '<p class="muted">Общих карт за выбранный период в последних 50 играх не найдено.</p>'}
    `;
  }

  document.getElementById('comparison').innerHTML = html;
}

function getSelectedMetrics() {
  if (document.getElementById('opt-full')?.checked) {
    return ['pp', 'rank', 'country_rank', 'accuracy', 'playcount', 'level', 'maxcombo', 'score', 'hits', 'grades', 'skills', 'ppPeriod', 'recent', 'common'];
  }
  const selected = [];
  document.querySelectorAll('#compare-checks input[data-metric]').forEach((cb) => {
    if (cb.checked) selected.push(cb.dataset.metric);
  });
  return selected;
}

// ---------- Загрузка дашборда ----------
async function syncAndLoad(mode = currentMode) {
  currentMode = mode;
  try {
    const data = await apiFetch('/sync', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    });
    currentViewer = data.viewer;
    const topbar = document.getElementById('username-display');
    if (topbar) topbar.textContent = data.viewer.username;
    const adminTab = document.getElementById('admin-tab-btn');
    if (adminTab) adminTab.classList.toggle('hidden', !(data.viewer.is_admin || data.viewer.is_root_admin));

    const banner = document.getElementById('announcement-banner');
    if (banner) {
      if (data.announcement?.active && data.announcement.text) {
        banner.textContent = 'Объявление: ' + data.announcement.text;
        banner.classList.remove('hidden');
      } else {
        banner.classList.add('hidden');
      }
    }

    const profile = data.profile;
    const skills = await apiFetch(`/profile?mode=${mode}&id=${profile.id}`).then((r) => r.skills).catch(() => null);
    const recent = await apiFetch(`/api/users/${profile.id}/scores/recent?mode=${mode}&limit=50&include_fails=0`).catch(() => []);

    renderProfileCard('profile-card', profile, skills, data.viewer);
    renderRecent(recent, 'recent-scores');
    renderRankChart(profile.rank_history?.data ?? []);
    renderPlaycountChart(profile.monthly_playcounts ?? []);
  } catch (err) {
    const card = document.getElementById('profile-card');
    if (card) card.innerHTML = `<p class="error">Ошибка: ${err.message}</p>`;
  }
}

async function loadDirectory() {
  try {
    const search = document.getElementById('dir-search')?.value.trim() || '';
    const sort = document.getElementById('dir-sort')?.value || 'pp';
    const params = new URLSearchParams({ mode: currentMode, sort, limit: '50' });
    if (search) params.set('search', search);
    const data = await apiFetch(`/directory?${params.toString()}`);
    renderDirectory(data.users, data.total, data.online);
  } catch (err) {
    document.getElementById('directory-list').innerHTML = `<p class="error">Ошибка: ${err.message}</p>`;
  }
}

async function openOtherProfile(username) {
  switchTab('profile');
  const card = document.getElementById('other-profile-card');
  card.innerHTML = '<p class="muted">Загрузка профиля...</p>';
  document.getElementById('other-recent-scores').innerHTML = '';
  document.getElementById('other-skills').innerHTML = '';
  try {
    const data = await apiFetch(`/profile?mode=${currentMode}&username=${encodeURIComponent(username)}`);
    renderProfileCard('other-profile-card', data.profile, data.skills, data.site, {
      skillsContainerId: 'other-skills',
      showCompareButton: true,
    });
    renderRecent(data.recent || [], 'other-recent-scores');
    document.getElementById('profile-compare-btn').dataset.user = username;
  } catch (err) {
    card.innerHTML = `<p class="error">Ошибка: ${err.message}</p>`;
  }
}

async function runCompare(username) {
  if (!username) return;
  compareTarget = username;
  const selected = getSelectedMetrics();
  if (!selected.length) {
    document.getElementById('comparison').innerHTML = '<p class="error">Выберите хотя бы один показатель.</p>';
    return;
  }
  const period = document.getElementById('compare-period')?.value || '7';
  document.getElementById('comparison').innerHTML = '<p class="muted">Сравниваем...</p>';
  try {
    const params = new URLSearchParams({ mode: currentMode, username });
    const data = await apiFetch(`/compare?${params.toString()}`);
    renderComparison(data, selected, Number(period));
  } catch (err) {
    document.getElementById('comparison').innerHTML = `<p class="error">Ошибка: ${err.message}</p>`;
  }
}

function switchTab(tab) {
  document.querySelectorAll('.tab-section').forEach((s) => s.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
  const section = document.getElementById(`tab-${tab}`);
  if (section) section.classList.add('active');
  const btn = document.querySelector(`.tab-btn[data-tab="${tab}"]`);
  if (btn) btn.classList.add('active');
}

// ---------- Админка ----------
async function loadAdmin() {
  try {
    const [overview, users] = await Promise.all([
      apiFetch('/admin/overview'),
      apiFetch('/admin/users?status=' + (document.getElementById('admin-status')?.value || 'all')),
    ]);
    const m = overview.metrics;
    document.getElementById('admin-metrics').innerHTML = `
      <div class="card"><div class="label">Всего</div><div class="value">${m.total}</div></div>
      <div class="card"><div class="label">Онлайн</div><div class="value">${m.online}</div></div>
      <div class="card"><div class="label">Новые 7д</div><div class="value">${m.new_7d}</div></div>
      <div class="card"><div class="label">Забанены</div><div class="value">${m.banned}</div></div>
      <div class="card"><div class="label">Скрыты</div><div class="value">${m.hidden}</div></div>
      <div class="card"><div class="label">Админы</div><div class="value">${m.admins}</div></div>
    `;
    renderAdminRegChart(overview.registrations);

    const ann = overview.announcement;
    document.getElementById('announcement-text').value = ann?.text || '';
    document.getElementById('announcement-active').checked = Boolean(ann?.active);

    renderAdminUsers(users.users);
    renderAdminAudit(overview.audit);
  } catch (err) {
    document.getElementById('admin-metrics').innerHTML = `<p class="error">${err.message}</p>`;
  }
}

function renderAdminUsers(users) {
  const el = document.getElementById('admin-users-list');
  if (!el) return;
  if (!users.length) {
    el.innerHTML = '<p class="muted">Пользователи не найдены.</p>';
    return;
  }
  el.innerHTML = users
    .map((u) => `
      <div class="admin-user-row">
        <img class="user-avatar" src="${u.avatar_url || ''}" alt="" />
        <div class="user-main">
          <div class="user-name">${u.username} (ID ${u.osu_id}) ${u.is_admin ? 'ADMIN' : ''} ${u.is_root_admin ? 'ROOT' : ''}</div>
          <div class="user-sub">${u.is_banned ? 'Бан: ' + (u.ban_reason || 'без причины') : 'Активен'} · ${u.is_hidden ? 'Скрыт' : 'Виден'} · ${u.is_featured ? 'Рекомендуемый' : '—'}</div>
        </div>
        <div class="admin-actions">
          <button class="btn-ghost" data-admin-action="ban" data-user-id="${u.osu_id}">Бан</button>
          <button class="btn-ghost" data-admin-action="unban" data-user-id="${u.osu_id}">Разбан</button>
          <button class="btn-ghost" data-admin-action="hide" data-user-id="${u.osu_id}">Скрыть</button>
          <button class="btn-ghost" data-admin-action="unhide" data-user-id="${u.osu_id}">Показать</button>
          <button class="btn-ghost" data-admin-action="feature" data-user-id="${u.osu_id}">В топ</button>
          <button class="btn-ghost" data-admin-action="unfeature" data-user-id="${u.osu_id}">Из топа</button>
          <button class="btn-ghost" data-admin-action="promote" data-user-id="${u.osu_id}">Сделать админом</button>
          <button class="btn-ghost" data-admin-action="demote" data-user-id="${u.osu_id}">Снять админа</button>
          <button class="btn-ghost" data-admin-action="refresh_skills" data-user-id="${u.osu_id}">Обновить скиллы</button>
          <button class="btn-ghost" data-admin-action="note" data-user-id="${u.osu_id}">Заметка</button>
        </div>
      </div>
    `)
    .join('');
}

function renderAdminAudit(entries) {
  const el = document.getElementById('admin-audit');
  if (!el) return;
  if (!entries || !entries.length) {
    el.innerHTML = '<p class="muted">Действий пока нет.</p>';
    return;
  }
  el.innerHTML = entries
    .map((e) => `
      <div class="audit-row">
        <b>${e.admin_username}</b>: ${e.action}
        ${e.target_username ? ` → ${e.target_username}` : ''}
        <span class="muted">${new Date(e.created_at).toLocaleString('ru-RU')}</span>
      </div>
    `)
    .join('');
}

async function adminAction(osuId, action) {
  let body = { action };
  if (action === 'ban') {
    const reason = prompt('Причина бана (необязательно):') || '';
    body.reason = reason;
  }
  if (action === 'note') {
    const note = prompt('Заметка администратора:') || '';
    body.note = note;
  }
  try {
    await apiFetch(`/admin/users/${osuId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
    await loadAdmin();
  } catch (err) {
    alert(err.message);
  }
}

// ---------- Инициализация ----------
document.addEventListener('DOMContentLoaded', () => {
  if (!sessionStorage.getItem('osu_access_token')) {
    location.href = 'index.html';
    return;
  }

  // Вкладки
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      switchTab(tab);
      if (tab === 'directory') loadDirectory();
      if (tab === 'admin') loadAdmin();
    });
  });

  // Режимы
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      syncAndLoad(btn.dataset.mode);
      if (document.getElementById('tab-directory')?.classList.contains('active')) loadDirectory();
    });
  });

  // Каталог
  document.getElementById('dir-refresh')?.addEventListener('click', loadDirectory);
  document.getElementById('dir-search')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadDirectory();
  });
  document.getElementById('dir-sort')?.addEventListener('change', loadDirectory);

  // Делегирование кнопок в списках
  document.body.addEventListener('click', (e) => {
    const openBtn = e.target.closest('[data-open-profile]');
    if (openBtn) {
      openOtherProfile(openBtn.dataset.openProfile);
      return;
    }
    const compareBtn = e.target.closest('[data-compare-user]');
    if (compareBtn) {
      const user = compareBtn.dataset.compareUser;
      switchTab('compare');
      const input = document.getElementById('compare-input');
      if (input) input.value = user;
      runCompare(user);
      return;
    }
    const adminBtn = e.target.closest('[data-admin-action]');
    if (adminBtn) {
      adminAction(adminBtn.dataset.userId, adminBtn.dataset.adminAction);
    }
  });

  // Назад из профиля
  document.getElementById('profile-back-btn')?.addEventListener('click', () => {
    switchTab('directory');
    loadDirectory();
  });
  document.getElementById('profile-compare-btn')?.addEventListener('click', (e) => {
    const user = e.currentTarget.dataset.user;
    switchTab('compare');
    const input = document.getElementById('compare-input');
    if (input) input.value = user;
    runCompare(user);
  });

  // Сравнение
  const optFull = document.getElementById('opt-full');
  const checks = document.querySelectorAll('#compare-checks input[data-metric]');
  optFull?.addEventListener('change', () => {
    checks.forEach((cb) => {
      cb.disabled = optFull.checked;
      if (optFull.checked) cb.checked = false;
    });
  });
  document.getElementById('compare-btn')?.addEventListener('click', () => {
    const user = document.getElementById('compare-input')?.value.trim();
    if (user) runCompare(user);
  });
  document.getElementById('compare-period')?.addEventListener('change', () => {
    if (compareTarget) runCompare(compareTarget);
  });

  // Админка: фильтры и объявление
  document.getElementById('admin-users-refresh')?.addEventListener('click', loadAdmin);
  document.getElementById('admin-search')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadAdmin();
  });
  document.getElementById('admin-status')?.addEventListener('change', loadAdmin);
  document.getElementById('announcement-save')?.addEventListener('click', async () => {
    try {
      await apiFetch('/admin/announcement', {
        method: 'POST',
        body: JSON.stringify({
          text: document.getElementById('announcement-text').value,
          active: document.getElementById('announcement-active').checked,
        }),
      });
      alert('Объявление сохранено');
    } catch (err) {
      alert(err.message);
    }
  });

  syncAndLoad(currentMode);
});