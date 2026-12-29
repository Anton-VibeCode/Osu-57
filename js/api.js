const FUNCTION_URL = 'https://zlnuzfqqlofqhibtrgzq.supabase.co/functions/v1/osu-auth';
const SKILL_RU = {
  aim: 'Прицеливание (Aim)', speed: 'Скорость (Speed)', precision: 'Точность (Precision)',
  accuracy: 'Аккуратность (Accuracy)', reading: 'Чтение (Reading)', stamina: 'Выносливость (Stamina)',
  tenacity: 'Упорство (Tenacity)', agility: 'Ловкость (Agility)', memory: 'Память (Memory)',
  tap: 'Тап (Tap)', rhythm: 'Ритм (Rhythm)', flow: 'Поток (Flow)', consistency: 'Стабильность (Consistency)',
};

const S = {
  mode: localStorage.getItem('osu57_mode') || 'osu',
  viewer: null,
  previewGuest: false,
  previewUser: null,
  lastProfile: null,
  compareTarget: '',
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const skillRu = (s) => SKILL_RU[String(s.key || '').toLowerCase()] || s.name || s.key;
const cutOff = (d) => Date.now() - Number(d) * 86400000;
const sumPp = (arr, d) => { const cut = cutOff(d); return (arr || []).filter((s) => new Date(s.created_at).getTime() >= cut).reduce((a, s) => a + (Number(s.pp) || 0), 0); };

async function refreshToken() {
  const rt = sessionStorage.getItem('osu_refresh_token');
  if (!rt) throw new Error('Войдите заново');
  const r = await fetch(`${FUNCTION_URL}/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: rt }) });
  const d = await r.json();
  if (!r.ok || !d.access_token) throw new Error(d.error || 'Ошибка токена');
  saveTokens(d);
  return d.access_token;
}
async function getToken() {
  const t = sessionStorage.getItem('osu_access_token'), exp = Number(sessionStorage.getItem('osu_token_expires_at') ?? 0);
  if (!t || (exp && Date.now() > exp - 30000)) return await refreshToken();
  return t;
}
async function api(path, opt = {}) {
  let t = await getToken();
  const go = (tok) => {
    const h = { ...(opt.headers || {}), Authorization: `Bearer ${tok}` };
    if (opt.body && !h['Content-Type']) h['Content-Type'] = 'application/json';
    return fetch(`${FUNCTION_URL}${path}`, { ...opt, headers: h });
  };
  let r = await go(t);
  if (r.status === 401) { t = await refreshToken(); r = await go(t); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Ошибка API (${r.status})`);
  return d;
}
async function pub(path) {
  const token = sessionStorage.getItem('osu_access_token');
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const r = await fetch(`${FUNCTION_URL}${path}`, { headers });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Ошибка API (${r.status})`);
  return d;
}
const isLogged = () => !!sessionStorage.getItem('osu_access_token');
const isAdmin = () => isLogged() && !S.previewGuest && !!(S.viewer?.is_admin || S.viewer?.is_root_admin);

// ---------- ТЕМА И НАСТРОЙКИ ----------
function applyTheme() {
  document.documentElement.dataset.theme = localStorage.getItem('osu57_theme') || 'dark';
  if (S.lastProfile && document.getElementById('rank-chart')) {
    renderRankChart(S.lastProfile.rank_history?.data ?? []);
    renderPlaycountChart(S.lastProfile.monthly_playcounts ?? []);
  }
}
function openSettings() {
  const root = document.getElementById('modal-root'); if (!root) return;
  const cur = localStorage.getItem('osu57_theme') || 'dark';
  root.innerHTML = `<div class="modal-backdrop" id="mb"><div class="modal">
    <h3 style="margin-bottom:12px">Настройки</h3>
    <div class="setting-row"><span>Тема сайта</span>
      <select id="set-theme"><option value="dark" ${cur === 'dark' ? 'selected' : ''}>Тёмная</option><option value="light" ${cur === 'light' ? 'selected' : ''}>Светлая</option></select>
    </div>
    <div style="margin-top:14px;text-align:right"><button class="btn-primary" id="set-close">Закрыть</button></div>
  </div></div>`;
  document.getElementById('set-close').onclick = () => root.innerHTML = '';
  document.getElementById('mb').onclick = (e) => { if (e.target.id === 'mb') root.innerHTML = ''; };
  document.getElementById('set-theme').onchange = (e) => { localStorage.setItem('osu57_theme', e.target.value); applyTheme(); };
}

function renderTopbarRight() {
  const el = document.getElementById('topbar-right') || document.querySelector('.topbar-right');
  if (!el) return;
  if (document.getElementById('topbar-right')) {
    el.innerHTML = '';
    if (isLogged()) {
      const nick = localStorage.getItem('osu57_username') || 'Профиль';
      el.innerHTML = `<button id="tb-profile" class="nick-btn">${esc(nick)}</button><button id="tb-set" class="icon-btn" title="Настройки">⚙</button><button id="tb-out" class="btn-ghost">Выйти</button>`;
      document.getElementById('tb-profile').onclick = () => location.href = 'dashboard.html#profile';
      document.getElementById('tb-out').onclick = logout;
    } else {
      el.innerHTML = `<button id="tb-login" class="btn-primary">Войти через osu!</button><button id="tb-set" class="icon-btn" title="Настройки">⚙</button>`;
      document.getElementById('tb-login').onclick = () => startLogin('dashboard.html#profile');
    }
    document.getElementById('tb-set').onclick = openSettings;
  }
}

// ---------- ГЛАВНАЯ (НОВОСТИ) ----------
async function initHome() {
  renderTopbarRight();
  document.getElementById('brand-link')?.addEventListener('click', () => location.href = 'index.html');
  document.querySelector('.brand')?.addEventListener('click', () => location.href = 'index.html');

  await loadHome();
  document.getElementById('news-add-btn')?.addEventListener('click', async () => {
    const title = document.getElementById('news-title').value.trim();
    const content = document.getElementById('news-content').value.trim();
    if (!title || !content) return alert('Заполните заголовок и текст');
    const format = {
      bold: document.getElementById('fmt-bold').checked,
      italic: document.getElementById('fmt-italic').checked,
      underline: document.getElementById('fmt-underline').checked,
      center: document.getElementById('fmt-center').checked,
      size: Number(document.getElementById('fmt-size').value || 1),
    };
    try {
      await api('/news', { method: 'POST', body: JSON.stringify({ title, content, format }) });
      document.getElementById('news-title').value = '';
      document.getElementById('news-content').value = '';
      await loadHome();
    } catch (e) { alert(e.message); }
  });
}

async function loadHome() {
  const listEl = document.getElementById('news-list');
  if (!listEl) return;
  try {
    const [nd, od] = await Promise.all([
      pub('/news'),
      pub('/online').catch(() => ({ users: [] })),
    ]);
    S.announcement = nd.announcement || null;
    renderAnnouncement();
    renderOnline(od.users || []);
    renderNews(nd.news || []);

    if (isLogged() && !S.viewer) {
      try {
        const prof = await api(`/profile?mode=${S.mode}`);
        S.viewer = prof.site || { username: prof.profile.username };
      } catch (e) {
        console.error('viewer load', e);
      }
    }
    renderNewsForm();
  } catch (e) {
    listEl.innerHTML = `<p class="error">Ошибка: ${esc(e.message)}</p>`;
  }
}

function renderAnnouncement() {
  const el = document.getElementById('announcement'); if (!el) return;
  if (S.announcement?.active && S.announcement.text) { el.textContent = 'Объявление: ' + S.announcement.text; el.classList.remove('hidden'); }
  else el.classList.add('hidden');
}

function renderNewsForm() {
  const f = document.getElementById('news-form'); if (!f) return;
  f.classList.toggle('hidden', !isAdmin());
}

function renderOnline(users) {
  const el = document.getElementById('online-list'); if (!el) return;
  if (!users.length) { el.innerHTML = '<p class="muted">Сейчас никого нет онлайн.</p>'; return; }
  el.innerHTML = users.map((u) => `
    <div class="online-card" onclick="goPlayer('${esc(u.username)}')">
      <img class="user-avatar" src="${esc(u.avatar_url || '')}" alt="" />
      <div class="user-main"><div class="user-name">${esc(u.username)} ${u.is_admin ? '<span class="badge badge-admin">ADMIN</span>' : ''}</div></div>
    </div>`).join('');
}
window.goPlayer = function (u) {
  if (isLogged()) location.href = 'dashboard.html#player-' + encodeURIComponent(u);
  else startLogin('dashboard.html#player-' + encodeURIComponent(u));
};

function renderNews(news) {
  const el = document.getElementById('news-list'); if (!el) return;
  if (!news.length) { el.innerHTML = '<div class="panel"><p class="muted">Новостей пока нет.</p></div>'; return; }
  el.innerHTML = news.map((n) => {
    const f = n.format || {};
    const st = [f.bold ? 'font-weight:700;' : '', f.italic ? 'font-style:italic;' : '', f.underline ? 'text-decoration:underline;' : '', f.center ? 'text-align:center;' : '', f.size ? `font-size:${f.size}em;` : ''].join('');
    const comments = (n.comments || []).map((c) => `
      <div class="comment" id="comment-${c.id}">
        <div class="comment-head"><b>${esc(c.username)}</b><span class="muted">${new Date(c.created_at).toLocaleString('ru-RU')}</span></div>
        <div class="comment-text">${esc(c.text)}</div>
        <div class="comment-actions">
          <button class="vote-btn ${c.my_vote === 1 ? 'up' : ''}" onclick="voteComment(${c.id},1)">👍 ${c.likes}</button>
          <button class="vote-btn ${c.my_vote === -1 ? 'down' : ''}" onclick="voteComment(${c.id},-1)">👎 ${c.dislikes}</button>
          ${isAdmin() ? `<button class="btn-ghost" onclick="delComment(${c.id})">Удалить</button>` : ''}
        </div>
      </div>`).join('');
    return `<article class="news-card" id="news-${n.id}">
      <div class="news-title">${esc(n.title)}</div>
      <div class="news-meta"><span>Автор: ${esc(n.author_username || '—')}</span><span>${new Date(n.created_at).toLocaleString('ru-RU')}</span></div>
      <div class="news-content" style="${st}">${esc(n.content)}</div>
      <div class="news-actions">
        <button class="vote-btn ${n.my_vote === 1 ? 'up' : ''}" onclick="voteNews(${n.id},1)">👍 ${n.likes}</button>
        <button class="vote-btn ${n.my_vote === -1 ? 'down' : ''}" onclick="voteNews(${n.id},-1)">👎 ${n.dislikes}</button>
        <span class="muted">Комментариев: ${(n.comments || []).length}</span>
        ${isAdmin() ? `<button class="btn-danger" onclick="delNews(${n.id})">Удалить</button>` : ''}
      </div>
      <div class="comments-box">
        ${comments || '<p class="muted">Комментариев нет.</p>'}
        ${isLogged()
          ? `<div class="comment-form"><input id="ci-${n.id}" type="text" placeholder="Комментарий..." /><button class="btn-primary" onclick="sendComment(${n.id})">Отправить</button></div>`
          : `<button class="btn-primary" onclick="startLogin('index.html#news-${n.id}')">Войти, чтобы комментировать</button>`}
      </div>
    </article>`;
  }).join('');
  if (location.hash.startsWith('#news-')) {
    setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }), 100);
  }
}

window.voteNews = async (id, v) => {
  if (!isLogged()) return startLogin(`index.html#news-${id}`);
  try { await api(`/news/${id}/vote`, { method: 'POST', body: JSON.stringify({ value: v }) }); await loadHome(); } catch (e) { alert(e.message); }
};
window.voteComment = async (id, v) => {
  if (!isLogged()) return startLogin('index.html');
  try { await api(`/comments/${id}/vote`, { method: 'POST', body: JSON.stringify({ value: v }) }); await loadHome(); } catch (e) { alert(e.message); }
};
window.sendComment = async (nid) => {
  if (!isLogged()) return startLogin(`index.html#news-${nid}`);
  const inp = document.getElementById(`ci-${nid}`), text = inp?.value.trim();
  if (!text) return;
  try { await api(`/news/${nid}/comments`, { method: 'POST', body: JSON.stringify({ text }) }); await loadHome(); } catch (e) { alert(e.message); }
};
window.delComment = async (id) => {
  if (!confirm('Удалить комментарий?')) return;
  try { await api(`/comments/${id}`, { method: 'PATCH' }); await loadHome(); } catch (e) { alert(e.message); }
};
window.delNews = async (id) => {
  if (!confirm('Удалить новость?')) return;
  try { await api(`/news/${id}`, { method: 'PATCH', body: JSON.stringify({ is_deleted: true }) }); await loadHome(); } catch (e) { alert(e.message); }
};

// ---------- ДАШБОРД ----------
function switchTab(tab) {
  document.querySelectorAll('.tab-section').forEach((s) => s.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
  document.getElementById(`tab-${tab}`)?.classList.add('active');
  document.querySelector(`.tab-btn[data-tab="${tab}"]`)?.classList.add('active');
}

function renderProfile(profile, skills, site, showCompare = false) {
  const el = document.getElementById('profile-card'); if (!el || !profile) return;
  const s = profile.statistics || {}, g = s.grade_counts || {};
  const flag = (profile.country_code || '—').toUpperCase();
  const showAdminBadges = !S.previewGuest && !S.previewUser;
  el.innerHTML = `<div class="profile-big">
    <img class="avatar" src="${esc(profile.avatar_url)}" alt="" />
    <div class="profile-info">
      <div class="profile-name">
        ${esc(profile.username)}
        ${showAdminBadges && site?.is_admin ? '<span class="badge badge-admin">ADMIN</span>' : ''}
        ${showAdminBadges && site?.is_root_admin ? '<span class="badge badge-root">ROOT</span>' : ''}
        <span class="badge badge-country">${esc(flag)}</span>
      </div>
      <div class="profile-meta">В osu! с ${profile.join_date ? new Date(profile.join_date).toLocaleDateString('ru-RU') : '—'} · Подписчики: ${profile.follower_count ?? 0}</div>
      <div class="profile-rows">
        <div class="row"><span>PP</span><b>${Math.round(s.pp || 0)}</b></div>
        <div class="row"><span>Глобальный ранг</span><b>#${s.global_rank ?? '—'}</b></div>
        <div class="row"><span>Ранг в стране</span><b>#${s.country_rank ?? '—'}</b></div>
        <div class="row"><span>Точность</span><b>${Number(s.hit_accuracy || 0).toFixed(2)}%</b></div>
        <div class="row"><span>Игр сыграно</span><b>${s.play_count ?? 0}</b></div>
        <div class="row"><span>Уровень</span><b>${s.level?.current ?? '—'}</b></div>
        <div class="row"><span>Макс. комбо</span><b>${s.maximum_combo ?? '—'}</b></div>
        <div class="row"><span>Ranked Score</span><b>${Number(s.ranked_score || 0).toLocaleString('ru-RU')}</b></div>
        <div class="row"><span>Попаданий</span><b>${Number(s.total_hits || 0).toLocaleString('ru-RU')}</b></div>
        <div class="row"><span>SS / S / A</span><b>${(g.ssh + g.ss || 0)} / ${(g.sh + g.s || 0)} / ${g.a || 0}</b></div>
      </div>
      ${showCompare && !S.previewGuest ? `<button class="btn-primary" style="margin-top:10px" onclick="compareWith('${esc(profile.username)}')">Сравнить</button>` : ''}
    </div>
  </div>`;
  renderSkills(skills);
}

function renderSkills(skills) {
  const el = document.getElementById('my-skills'); if (!el) return;
  if (!skills?.skills?.length) { el.innerHTML = '<p class="muted">Навыки osu!Skills недоступны (только osu! std).</p>'; return; }
  el.innerHTML = skills.skills.map((s) => `<div class="skill-card"><div class="skill-name">${esc(skillRu(s))}</div><div class="skill-value">${Number(s.value).toFixed(2)}</div></div>`).join('');
}

function renderRecent(scores) {
  const el = document.getElementById('recent-scores'); if (!el) return;
  const cut = cutOff(7), list = (scores || []).filter((s) => new Date(s.created_at).getTime() >= cut);
  if (!list.length) { el.innerHTML = '<p class="muted">За 7 дней игр нет.</p>'; return; }
  el.innerHTML = list.map((s) => `<div class="recent-row">
    <div><div>${esc(s.beatmapset?.artist || '')} — ${esc(s.beatmap?.title || 'Unknown')}</div>
    <div class="recent-sub">${s.mods?.length ? 'Моды: ' + s.mods.join(', ') : 'Без модов'} · Комбо: ${s.max_combo ?? '—'} · Промахи: ${s.statistics?.count_miss ?? 0}</div></div>
    <div class="recent-meta"><span class="rank rank-${String(s.rank).toLowerCase()}">${s.rank}</span><span>${((Number(s.accuracy) || 0) * 100).toFixed(2)}%</span><span>${s.pp ? Math.round(s.pp) + 'pp' : '—'}</span></div>
  </div>`).join('');
}

function renderPreviewBar() {
  const el = document.getElementById('preview-bar'); if (!el) return;
  if (!isLogged() || !(S.viewer?.is_admin || S.viewer?.is_root_admin)) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.innerHTML = `<span>Админ-режим:</span>
    <button class="btn-ghost" id="pv-guest">${S.previewGuest ? 'Вернуться как админ' : 'Смотреть как не-админ'}</button>
    <select id="pv-user"><option value="">Свой профиль</option></select>`;
  const sel = el.querySelector('#pv-user');
  api(`/directory?mode=${S.mode}`).then((d) => {
    (d.users || []).forEach((u) => { const o = document.createElement('option'); o.value = u.username; o.textContent = u.username; if (S.previewUser === u.username) o.selected = true; sel.appendChild(o); });
  }).catch(() => {});
  el.querySelector('#pv-guest').onclick = () => { S.previewGuest = !S.previewGuest; document.getElementById('admin-tab-btn').classList.toggle('hidden', !isAdmin()); loadOwnProfile(); renderPreviewBar(); };
  sel.onchange = () => {
    if (!sel.value) { S.previewUser = null; loadOwnProfile(); }
    else { S.previewUser = sel.value; openPlayerProfile(sel.value); }
  };
}

async function syncAndLoad() {
  try {
    const d = await api('/sync', { method: 'POST', body: JSON.stringify({ mode: S.mode }) });
    S.viewer = d.viewer;
    if (d.viewer?.username) localStorage.setItem('osu57_username', d.viewer.username);
    S.announcement = d.announcement;
    const nick = document.getElementById('nick-btn'); if (nick) nick.textContent = d.viewer.username;
    document.getElementById('admin-tab-btn')?.classList.toggle('hidden', !isAdmin());
    renderAnnouncement();
    await loadOwnProfile(d.profile);
  } catch (e) {
    document.getElementById('profile-card').innerHTML = `<p class="error">Ошибка: ${esc(e.message)}</p>`;
  }
}

async function loadOwnProfile(given) {
  let p = given;
  if (!p) {
    const d = await api(`/profile?mode=${S.mode}`);
    p = d.profile;
    const r = await api(`/profile?mode=${S.mode}&id=${p.id}`);
    S.lastProfile = p;
    renderProfile(p, r.skills, S.viewer, false);
    renderRecent(r.recent || []);
    renderRankChart(p.rank_history?.data ?? []);
    renderPlaycountChart(p.monthly_playcounts ?? []);
    return;
  }
  S.lastProfile = p;
  const r = await api(`/profile?mode=${S.mode}&id=${p.id}`);
  renderProfile(p, r.skills, S.viewer, false);
  renderRecent(r.recent || []);
  renderRankChart(p.rank_history?.data ?? []);
  renderPlaycountChart(p.monthly_playcounts ?? []);
  renderPreviewBar();
}

async function openPlayerProfile(username) {
  switchTab('profile');
  try {
    const d = await api(`/profile?mode=${S.mode}&username=${encodeURIComponent(username)}`);
    S.lastProfile = d.profile;
    const isSelf = Number(d.profile.id) === Number(S.viewer?.osu_id);
    renderProfile(d.profile, d.skills, d.site, !isSelf && !S.previewGuest);
    renderRecent(d.recent || []);
    renderRankChart(d.profile.rank_history?.data ?? []);
    renderPlaycountChart(d.profile.monthly_playcounts ?? []);
    renderPreviewBar();
  } catch (e) { document.getElementById('profile-card').innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}

window.compareWith = function (u) {
  switchTab('compare');
  document.getElementById('compare-input').value = u;
  runCompare(u);
};

async function loadDirectory() {
  try {
    const search = document.getElementById('dir-search').value.trim();
    const sort = document.getElementById('dir-sort').value;
    const p = new URLSearchParams({ mode: S.mode, sort }); if (search) p.set('search', search);
    const d = await api(`/directory?${p}`);
    document.getElementById('online-count').textContent = `Онлайн: ${d.online} · Всего: ${d.total}`;
    document.getElementById('directory-list').innerHTML = (d.users || []).map((u) => `
      <div class="user-row">
        <img class="user-avatar" src="${esc(u.avatar_url || '')}" alt="" />
        <div class="user-main"><div class="user-name">${esc(u.username)} ${u.is_admin ? '<span class="badge badge-admin">ADMIN</span>' : ''}</div>
        <div class="user-sub">PP: ${u.summary?.pp != null ? Math.round(u.summary.pp) : '—'} · Ранг: #${u.summary?.global_rank ?? '—'} · Точность: ${u.summary?.accuracy ?? '—'}%</div></div>
        <div class="user-actions"><button class="btn-ghost" onclick="openPlayerProfile('${esc(u.username)}')">Профиль</button><button class="btn-primary" onclick="compareWith('${esc(u.username)}')">Сравнить</button></div>
      </div>`).join('') || '<p class="muted">Не найдено.</p>';
  } catch (e) { document.getElementById('directory-list').innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}

async function runCompare(username) {
  if (!username) return;
  S.compareTarget = username;
  const sel = document.getElementById('opt-full').checked
    ? ['pp','rank','country_rank','accuracy','playcount','level','maxcombo','score','skills','recent','common','ppPeriod']
    : [...document.querySelectorAll('#compare-checks input[data-metric]:checked')].map((c) => c.dataset.metric);
  if (!sel.length) return document.getElementById('comparison').innerHTML = '<p class="error">Выберите показатели.</p>';
  const period = Number(document.getElementById('compare-period').value || 7);
  document.getElementById('comparison').innerHTML = '<p class="muted">Загрузка...</p>';
  try {
    const d = await api(`/compare?mode=${S.mode}&username=${encodeURIComponent(username)}`);
    renderComparison(d, sel, period);
  } catch (e) { document.getElementById('comparison').innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}

function renderComparison(d, sel, period) {
  const me = d.me.profile, o = d.other.profile, ms = me.statistics || {}, os = o.statistics || {};
  const mg = ms.grade_counts || {}, og = os.grade_counts || {};
  const rows = [];
  if (sel.includes('pp')) rows.push(['PP', Math.round(ms.pp || 0), Math.round(os.pp || 0)]);
  if (sel.includes('rank')) rows.push(['Глобальный ранг', '#' + (ms.global_rank ?? '—'), '#' + (os.global_rank ?? '—')]);
  if (sel.includes('country_rank')) rows.push(['Ранг в стране', '#' + (ms.country_rank ?? '—'), '#' + (os.country_rank ?? '—')]);
  if (sel.includes('accuracy')) rows.push(['Точность', Number(ms.hit_accuracy || 0).toFixed(2) + '%', Number(os.hit_accuracy || 0).toFixed(2) + '%']);
  if (sel.includes('playcount')) rows.push(['Игр сыграно', ms.play_count ?? 0, os.play_count ?? 0]);
  if (sel.includes('level')) rows.push(['Уровень', ms.level?.current ?? '—', os.level?.current ?? '—']);
  if (sel.includes('maxcombo')) rows.push(['Макс. комбо', ms.maximum_combo ?? '—', os.maximum_combo ?? '—']);
  if (sel.includes('score')) rows.push(['Ranked Score', Number(ms.ranked_score || 0).toLocaleString('ru-RU'), Number(os.ranked_score || 0).toLocaleString('ru-RU')]);
  if (sel.includes('grades')) rows.push(['SS/S/A', `${mg.ssh + mg.ss || 0}/${mg.sh + mg.s || 0}/${mg.a || 0}`, `${og.ssh + og.ss || 0}/${og.sh + og.s || 0}/${og.a || 0}`]);

  let html = `<div class="compare-grid">
    <div class="compare-col"><h3>${esc(me.username)}</h3>${rows.map((r) => `<div class="row"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}</div>
    <div class="compare-col"><h3>${esc(o.username)}</h3>${rows.map((r) => `<div class="row"><span>${r[0]}</span><b>${r[2]}</b></div>`).join('')}</div>
  </div>`;

  if (sel.includes('skills')) {
    const a = d.me.skills?.skills || [], b = d.other.skills?.skills || [];
    html += `<h4 style="margin:10px 0">Навыки osu!Skills</h4>`;
    if (!a.length && !b.length) html += `<p class="muted">Недоступно для режима ${esc(d.mode)}.</p>`;
    else html += `<div class="compare-grid">
      <div class="compare-col"><h3>${esc(me.username)}</h3>${a.map((s) => `<div class="row"><span>${esc(skillRu(s))}</span><b>${Number(s.value).toFixed(2)}</b></div>`).join('') || '<p class="muted">Нет данных</p>'}</div>
      <div class="compare-col"><h3>${esc(o.username)}</h3>${b.map((s) => `<div class="row"><span>${esc(skillRu(s))}</span><b>${Number(s.value).toFixed(2)}</b></div>`).join('') || '<p class="muted">Нет данных</p>'}</div>
    </div>`;
  }
  if (sel.includes('ppPeriod')) {
    const a = sumPp(d.recent.me, period), b = sumPp(d.recent.other, period);
    html += `<h4 style="margin:10px 0">PP за ${period} дн.</h4><div class="compare-grid">
      <div class="compare-col"><h3>${esc(me.username)}</h3><div class="row"><span>Сумма PP</span><b>${Math.round(a)}pp</b></div></div>
      <div class="compare-col"><h3>${esc(o.username)}</h3><div class="row"><span>Сумма PP</span><b>${Math.round(b)}pp</b></div></div>
    </div>`;
  }
  if (sel.includes('recent')) {
    const cut = cutOff(period), ar = (d.recent.me || []).filter((s) => new Date(s.created_at).getTime() >= cut), br = (d.recent.other || []).filter((s) => new Date(s.created_at).getTime() >= cut);
    html += `<h4 style="margin:10px 0">Недавние игры (${period} дн.)</h4><div class="compare-grid">
      <div class="compare-col"><h3>${esc(me.username)}</h3>${ar.slice(0, 8).map((s) => `<div class="recent-row"><div>${esc(s.beatmap?.title || 'Unknown')}</div><div class="recent-meta"><span class="rank rank-${String(s.rank).toLowerCase()}">${s.rank}</span><span>${Math.round(s.pp || 0)}pp</span></div></div>`).join('') || '<p class="muted">Нет</p>'}</div>
      <div class="compare-col"><h3>${esc(o.username)}</h3>${br.slice(0, 8).map((s) => `<div class="recent-row"><div>${esc(s.beatmap?.title || 'Unknown')}</div><div class="recent-meta"><span class="rank rank-${String(s.rank).toLowerCase()}">${s.rank}</span><span>${Math.round(s.pp || 0)}pp</span></div></div>`).join('') || '<p class="muted">Нет</p>'}</div>
    </div>`;
  }
  if (sel.includes('common')) {
    const cut = cutOff(period), mp = new Map();
    (d.recent.me || []).forEach((s) => { if (new Date(s.created_at).getTime() >= cut && s.beatmap?.id) mp.set(s.beatmap.id, s); });
    const com = (d.recent.other || []).filter((s) => new Date(s.created_at).getTime() >= cut && mp.has(s.beatmap?.id));
    html += `<h4 style="margin:10px 0">Общие карты (${period} дн.) — ${com.length}</h4>` + (com.map((s) => `<div class="recent-row"><div>${esc(s.beatmapset?.artist || '')} — ${esc(s.beatmap?.title || '')}</div><div class="recent-meta"><span>${Math.round(mp.get(s.beatmap.id).pp || 0)}pp vs ${Math.round(s.pp || 0)}pp</span></div></div>`).join('') || '<p class="muted">Не найдено</p>');
  }
  document.getElementById('comparison').innerHTML = html;
}

async function loadAdmin() {
  if (!isAdmin()) return;
  try {
    const [ov, us] = await Promise.all([api('/admin/overview'), api('/admin/users')]);
    const m = ov.metrics;
    document.getElementById('admin-metrics').innerHTML = `
      <div class="card"><div class="label">Всего</div><div class="value">${m.total}</div></div>
      <div class="card"><div class="label">Онлайн</div><div class="value">${m.online}</div></div>
      <div class="card"><div class="label">Новые 7д</div><div class="value">${m.new_7d}</div></div>
      <div class="card"><div class="label">Баны</div><div class="value">${m.banned}</div></div>
      <div class="card"><div class="label">Админы</div><div class="value">${m.admins}</div></div>`;
    renderAdminRegChart(ov.registrations);
    document.getElementById('announcement-text').value = ov.announcement?.text || '';
    document.getElementById('announcement-active').checked = !!ov.announcement?.active;
    document.getElementById('admin-users-list').innerHTML = (us.users || []).map((u) => `
      <div class="admin-user-row">
        <img class="user-avatar" src="${esc(u.avatar_url || '')}" alt="" />
        <div class="user-main"><div class="user-name">${esc(u.username)} (ID ${u.osu_id}) ${u.is_admin ? 'ADMIN' : ''} ${u.is_root_admin ? 'ROOT' : ''}</div>
        <div class="user-sub">${u.is_banned ? 'Бан: ' + (u.ban_reason || '—') : 'Активен'} · ${u.is_hidden ? 'Скрыт' : 'Виден'}</div></div>
        <div class="admin-actions">
          <button class="btn-ghost" onclick="admAct(${u.osu_id},'ban')">Бан</button>
          <button class="btn-ghost" onclick="admAct(${u.osu_id},'unban')">Разбан</button>
          <button class="btn-ghost" onclick="admAct(${u.osu_id},'hide')">Скрыть</button>
          <button class="btn-ghost" onclick="admAct(${u.osu_id},'unhide')">Показать</button>
          <button class="btn-ghost" onclick="admAct(${u.osu_id},'promote')">Админ</button>
          <button class="btn-ghost" onclick="admAct(${u.osu_id},'demote')">Снять админа</button>
          <button class="btn-ghost" onclick="admAct(${u.osu_id},'note')">Заметка</button>
        </div>
      </div>`).join('');
    document.getElementById('admin-audit').innerHTML = (ov.audit || []).map((e) => `<div class="recent-sub"><b>${esc(e.admin_username)}</b>: ${esc(e.action)} ${e.target_username ? '→ ' + esc(e.target_username) : ''}</div>`).join('') || '<p class="muted">Нет действий.</p>';
  } catch (e) { document.getElementById('admin-metrics').innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}

window.admAct = async (id, action) => {
  const body = { action };
  if (action === 'ban') body.reason = prompt('Причина бана:') || '';
  if (action === 'note') body.note = prompt('Заметка:') || '';
  try { await api(`/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }); await loadAdmin(); } catch (e) { alert(e.message); }
};

// ---------- СТАРТ ----------
document.addEventListener('DOMContentLoaded', () => {
  document.documentElement.dataset.theme = localStorage.getItem('osu57_theme') || 'dark';
  if (document.getElementById('news-list')) { initHome(); return; }
  if (!document.getElementById('profile-card')) return;
  if (!isLogged()) { location.href = 'index.html'; return; }

  document.getElementById('settings-btn')?.addEventListener('click', openSettings);
  document.getElementById('nick-btn')?.addEventListener('click', () => { S.previewGuest = false; S.previewUser = null; switchTab('profile'); loadOwnProfile(); renderPreviewBar(); });
  document.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.tab; switchTab(t);
    if (t === 'directory') loadDirectory();
    if (t === 'admin') loadAdmin();
  }));
  document.querySelectorAll('.mode-btn').forEach((b) => b.addEventListener('click', () => {
    S.mode = b.dataset.mode; localStorage.setItem('osu57_mode', S.mode);
    document.querySelectorAll('.mode-btn').forEach((x) => x.classList.toggle('active', x.dataset.mode === S.mode));
    syncAndLoad();
    if (document.getElementById('tab-directory')?.classList.contains('active')) loadDirectory();
  }));
  document.querySelectorAll('.mode-btn').forEach((x) => x.classList.toggle('active', x.dataset.mode === S.mode));

  document.getElementById('dir-refresh')?.addEventListener('click', loadDirectory);
  document.getElementById('dir-search')?.addEventListener('keydown', (e) => e.key === 'Enter' && loadDirectory());

  const full = document.getElementById('opt-full'), checks = document.querySelectorAll('#compare-checks input[data-metric]');
  full?.addEventListener('change', () => checks.forEach((c) => { c.disabled = full.checked; if (full.checked) c.checked = false; }));
  document.getElementById('compare-btn')?.addEventListener('click', () => { const u = document.getElementById('compare-input').value.trim(); if (u) runCompare(u); });
  document.getElementById('compare-period')?.addEventListener('change', () => { if (S.compareTarget) runCompare(S.compareTarget); });

  document.getElementById('admin-users-refresh')?.addEventListener('click', loadAdmin);
  document.getElementById('announcement-save')?.addEventListener('click', async () => {
    try { await api('/admin/announcement', { method: 'POST', body: JSON.stringify({ text: document.getElementById('announcement-text').value, active: document.getElementById('announcement-active').checked }) }); alert('Сохранено'); } catch (e) { alert(e.message); }
  });

  syncAndLoad().then(() => {
    if (location.hash.startsWith('#player-')) openPlayerProfile(decodeURIComponent(location.hash.slice(8)));
  });
});