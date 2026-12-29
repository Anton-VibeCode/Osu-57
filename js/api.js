const FUNCTION_URL = 'https://zlnuzfqqlofqhibtrgzq.supabase.co/functions/v1/osu-auth';
const SKILL_RU = {
  aim: 'Прицеливание (Aim)', speed: 'Скорость (Speed)', precision: 'Точность (Precision)',
  accuracy: 'Аккуратность (Accuracy)', reading: 'Чтение (Reading)', stamina: 'Выносливость (Stamina)',
  tenacity: 'Упорство (Tenacity)', agility: 'Ловкость (Agility)', memory: 'Память (Memory)',
  tap: 'Тап (Tap)', rhythm: 'Ритм (Rhythm)', flow: 'Поток (Flow)', consistency: 'Стабильность (Consistency)',
};
const I18N = {
  ru: { nav_players: 'Игроки', nav_compare: 'Сравнение', nav_admin: 'Админка', logout: 'Выйти', recent_7d: 'Недавние игры за 7 дней', rank_history: 'История ранга', plays_by_month: 'Игры по месяцам', skills_title: 'Навыки osu!Skills', players_title: 'Игроки сайта', compare_title: 'Сравнение профилей' },
  en: { nav_players: 'Players', nav_compare: 'Compare', nav_admin: 'Admin', logout: 'Log out', recent_7d: 'Recent plays (7 days)', rank_history: 'Rank history', plays_by_month: 'Plays by month', skills_title: 'osu!Skills', players_title: 'Site players', compare_title: 'Compare profiles' },
};
const state = {
  mode: localStorage.getItem('osu57_mode') || 'osu',
  lang: localStorage.getItem('osu57_lang') || 'ru',
  viewer: null, previewGuest: false, previewUser: null, compareTarget: '',
};

function applyTheme() {
  const theme = localStorage.getItem('osu57_theme') || 'dark';
  document.documentElement.dataset.theme = theme;
  const g = document.getElementById('rank-chart');
  if (g?._chartInstance) {
    const p = state._lastProfile;
    if (p) { renderRankChart(p.rank_history?.data ?? []); renderPlaycountChart(p.monthly_playcounts ?? []); }
  }
}
function applyLang() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    if (I18N[state.lang]?.[key]) el.textContent = I18N[state.lang][key];
  });
}
applyTheme(); applyLang();

async function refreshAccessToken() {
  const rt = sessionStorage.getItem('osu_refresh_token');
  if (!rt) throw new Error('Нет refresh_token — войди заново');
  const res = await fetch(`${FUNCTION_URL}/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: rt }) });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error(data.error_description || data.error || 'Не удалось обновить токен');
  sessionStorage.setItem('osu_access_token', data.access_token);
  if (data.refresh_token) sessionStorage.setItem('osu_refresh_token', data.refresh_token);
  sessionStorage.setItem('osu_token_expires_at', String(Date.now() + Number(data.expires_in ?? 3600) * 1000));
  return data.access_token;
}
async function getValidAccessToken() {
  const token = sessionStorage.getItem('osu_access_token');
  const exp = Number(sessionStorage.getItem('osu_token_expires_at') ?? 0);
  if (!token || (exp && Date.now() > exp - 30000)) return await refreshAccessToken();
  return token;
}
async function apiFetch(path, options = {}) {
  let token = await getValidAccessToken();
  const doFetch = (t) => {
    const headers = { ...(options.headers || {}), Authorization: `Bearer ${t}` };
    if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    return fetch(`${FUNCTION_URL}${path}`, { ...options, headers });
  };
  let res = await doFetch(token);
  if (res.status === 401) { token = await refreshAccessToken(); res = await doFetch(token); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Ошибка API (${res.status})`);
  return data;
}
async function publicFetch(path) {
  const res = await fetch(`${FUNCTION_URL}${path}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Ошибка API (${res.status})`);
  return data;
}

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function skillNameRu(s) { return SKILL_RU[String(s.key || '').toLowerCase()] || s.name || s.key; }
function formatPlayTime(sec) { const s = Number(sec || 0); return `${Math.floor(s / 3600)} ч ${Math.floor((s % 3600) / 60)} мин`; }
function periodCutoff(days) { return Date.now() - Number(days) * 86400000; }
function sumPpInPeriod(scores, days) {
  const cut = periodCutoff(days);
  return (scores || []).filter((s) => new Date(s.created_at).getTime() >= cut).reduce((a, s) => a + (Number(s.pp) || 0), 0);
}
function isStaff() {
  const v = state.viewer;
  if (!v || state.previewGuest) return false;
  return Boolean(v.is_admin || v.is_root_admin || v.is_moderator);
}
function isAdmin() {
  const v = state.viewer;
  if (!v || state.previewGuest) return false;
  return Boolean(v.is_admin || v.is_root_admin);
}

// ---------- НАСТРОЙКИ ----------
function renderSettingsModal() {
  const root = document.getElementById('settings-modal-root');
  if (!root) return;
  root.innerHTML = `
    <div class="modal-backdrop" id="settings-backdrop">
      <div class="modal">
        <h3>Настройки</h3>
        <div class="setting-row"><span>Тема сайта</span>
          <select id="set-theme"><option value="dark">Тёмная</option><option value="light">Светлая</option></select>
        </div>
        <div class="setting-row"><span>Основной режим</span>
          <select id="set-mode"><option value="osu">osu!</option><option value="taiko">taiko</option><option value="fruits">fruits</option><option value="mania">mania</option></select>
        </div>
        <div class="setting-row"><span>Язык интерфейса</span>
          <select id="set-lang"><option value="ru">Русский</option><option value="en">English</option></select>
        </div>
        <div class="setting-row"><span>Компактные графики</span>
          <input type="checkbox" id="set-compact" />
        </div>
        <div style="margin-top:14px;text-align:right"><button class="btn-primary" id="set-close">Закрыть</button></div>
      </div>
    </div>`;
  document.getElementById('set-theme').value = localStorage.getItem('osu57_theme') || 'dark';
  document.getElementById('set-mode').value = state.mode;
  document.getElementById('set-lang').value = state.lang;
  document.getElementById('set-compact').checked = localStorage.getItem('osu57_compact') === '1';
  document.getElementById('set-close').onclick = () => root.innerHTML = '';
  document.getElementById('settings-backdrop').onclick = (e) => { if (e.target.id === 'settings-backdrop') root.innerHTML = ''; };
  document.getElementById('set-theme').onchange = (e) => { localStorage.setItem('osu57_theme', e.target.value); applyTheme(); };
  document.getElementById('set-mode').onchange = (e) => { state.mode = e.target.value; localStorage.setItem('osu57_mode', state.mode); syncModeButtons(); if (document.getElementById('profile-card')) syncAndLoad(); };
  document.getElementById('set-lang').onchange = (e) => { state.lang = e.target.value; localStorage.setItem('osu57_lang', state.lang); applyLang(); };
  document.getElementById('set-compact').onchange = (e) => {
    localStorage.setItem('osu57_compact', e.target.checked ? '1' : '0');
    document.body.classList.toggle('compact-charts', e.target.checked);
  };
  document.body.classList.toggle('compact-charts', localStorage.getItem('osu57_compact') === '1');
}
document.getElementById('settings-btn')?.addEventListener('click', renderSettingsModal);

function syncModeButtons() {
  document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.mode));
}

// ---------- ГЛАВНАЯ (НОВОСТИ) ----------
function renderNewsForm() {
  const panel = document.getElementById('news-admin-form');
  if (!panel) return;
  const staff = isStaff();
  panel.classList.toggle('hidden', !staff);
  if (!staff) return;
  document.getElementById('news-form-title').textContent = isAdmin() ? 'Новая новость' : 'Предложить новость модератору';
  document.getElementById('news-submit-btn').textContent = isAdmin() ? 'Опубликовать' : 'Отправить на проверку';
}

async function loadHome() {
  const listEl = document.getElementById('news-list');
  if (!listEl) return;
  try {
    const [newsData, onlineData] = await Promise.all([
      publicFetch('/news'),
      publicFetch('/online').catch(() => ({ users: [], online_count: 0 })),
    ]);
    renderOnline(onlineData.users);
    renderNewsList(newsData.news);
    renderHomeAuthArea();
    renderNewsForm();
  } catch (err) {
    listEl.innerHTML = `<p class="error">Ошибка: ${esc(err.message)}</p>`;
  }
}

function renderHomeAuthArea() {
  const el = document.getElementById('home-auth-area');
  if (!el) return;
  if (sessionStorage.getItem('osu_access_token')) {
    el.innerHTML = `<button id="go-dashboard-btn" class="btn-primary">Профиль / Дашборд</button><button id="home-settings-btn" class="icon-btn">⚙</button>`;
    document.getElementById('go-dashboard-btn').onclick = () => location.href = 'dashboard.html#profile';
    document.getElementById('home-settings-btn').onclick = renderSettingsModal;
  } else {
    el.innerHTML = `<button id="home-login-btn" class="btn-primary">Войти через osu!</button><button id="home-settings-btn" class="icon-btn">⚙</button>`;
    document.getElementById('home-login-btn').onclick = () => window.startLogin('dashboard.html#profile');
    document.getElementById('home-settings-btn').onclick = renderSettingsModal;
  }
}

function renderOnline(users) {
  const el = document.getElementById('online-players');
  if (!el) return;
  if (!users?.length) { el.innerHTML = '<p class="muted">Сейчас никого нет онлайн.</p>'; return; }
  el.innerHTML = users.map((u) => `
    <div class="online-card" onclick="${sessionStorage.getItem('osu_access_token') ? `location.href='dashboard.html#player-${encodeURIComponent(u.username)}'` : `window.startLogin('dashboard.html#player-${encodeURIComponent(u.username)}')`}">
      <img class="user-avatar" src="${esc(u.avatar_url || '')}" alt="" />
      <div class="user-main">
        <div class="user-name">${esc(u.username)} ${u.is_admin ? '<span class="badge badge-admin">ADMIN</span>' : ''} ${u.is_moderator ? '<span class="badge badge-mod">MOD</span>' : ''}</div>
      </div>
    </div>
  `).join('');
}

function renderNewsList(news) {
  const el = document.getElementById('news-list');
  if (!el) return;
  if (!news?.length) { el.innerHTML = '<div class="panel"><p class="muted">Новостей пока нет.</p></div>'; return; }
  el.innerHTML = news.map((n) => {
    const fmt = n.format || {};
    const style = [
      fmt.bold ? 'font-weight:700;' : '',
      fmt.italic ? 'font-style:italic;' : '',
      fmt.underline ? 'text-decoration:underline;' : '',
      fmt.center ? 'text-align:center;' : '',
      fmt.size ? `font-size:${fmt.size}em;` : '',
    ].join('');
    const commentsHtml = (n.comments || []).map((c) => `
      <div class="comment" id="comment-${c.id}">
        <div class="comment-head">
          <b>${esc(c.username)}</b>
          <span class="muted">${new Date(c.created_at).toLocaleString('ru-RU')}</span>
        </div>
        <div class="comment-text">${esc(c.text)}</div>
        <div class="comment-actions">
          <button class="vote-btn ${c.my_vote === 1 ? 'active-up' : ''}" onclick="voteComment(${c.id}, 1)">👍 ${c.likes}</button>
          <button class="vote-btn ${c.my_vote === -1 ? 'active-down' : ''}" onclick="voteComment(${c.id}, -1)">👎 ${c.dislikes}</button>
          ${isStaff() ? `<button class="btn-ghost" onclick="deleteComment(${c.id})">Удалить</button>` : ''}
        </div>
      </div>
    `).join('');
    return `
      <article class="news-card" id="news-${n.id}">
        <div class="news-title">${esc(n.title)}</div>
        <div class="news-meta">
          <span>Автор: ${esc(n.author_username || '—')} (${esc(n.author_role || 'admin')})</span>
          <span>${new Date(n.created_at).toLocaleString('ru-RU')}</span>
        </div>
        <div class="news-content" style="${style}">${esc(n.content)}</div>
        <div class="news-actions">
          <button class="vote-btn ${n.my_vote === 1 ? 'active-up' : ''}" onclick="voteNews(${n.id}, 1)">👍 ${n.likes}</button>
          <button class="vote-btn ${n.my_vote === -1 ? 'active-down' : ''}" onclick="voteNews(${n.id}, -1)">👎 ${n.dislikes}</button>
          <span class="muted">Комментарии: ${(n.comments || []).length}</span>
          ${isAdmin() ? `<button class="btn-danger" onclick="deleteNews(${n.id})">Удалить новость</button>` : ''}
        </div>
        <div class="comments-box" id="comments-${n.id}">
          ${commentsHtml || '<p class="muted">Комментариев пока нет.</p>'}
          ${sessionStorage.getItem('osu_access_token')
            ? `<div class="comment-form"><input id="comment-input-${n.id}" type="text" placeholder="Написать комментарий..." /><button class="btn-primary" onclick="postComment(${n.id})">Отправить</button></div>`
            : `<button class="btn-primary" onclick="window.startLogin('index.html#comments-${n.id}')">Войти, чтобы комментировать</button>`}
        </div>
      </article>`;
  }).join('');
  if (location.hash.startsWith('#comments-')) {
    const target = document.getElementById(location.hash.slice(1));
    target?.scrollIntoView({ behavior: 'smooth' });
  }
}

async function voteNews(id, val) {
  if (!sessionStorage.getItem('osu_access_token')) return window.startLogin(`index.html#comments-${id}`);
  try {
    await apiFetch(`/news/${id}/vote`, { method: 'POST', body: JSON.stringify({ value: val }) });
    await loadHome();
  } catch (e) { alert(e.message); }
}
async function voteComment(id, val) {
  if (!sessionStorage.getItem('osu_access_token')) return window.startLogin('index.html');
  try { await apiFetch(`/comments/${id}/vote`, { method: 'POST', body: JSON.stringify({ value: val }) }); await loadHome(); }
  catch (e) { alert(e.message); }
}
async function postComment(newsId) {
  if (!sessionStorage.getItem('osu_access_token')) return window.startLogin(`index.html#comments-${newsId}`);
  const input = document.getElementById(`comment-input-${newsId}`);
  const text = input?.value.trim();
  if (!text) return;
  try { await apiFetch(`/news/${newsId}/comments`, { method: 'POST', body: JSON.stringify({ text }) }); await loadHome(); }
  catch (e) { alert(e.message); }
}
async function deleteComment(id) {
  if (!confirm('Удалить комментарий?')) return;
  try { await apiFetch(`/comments/${id}`, { method: 'PATCH' }); await loadHome(); } catch (e) { alert(e.message); }
}
async function deleteNews(id) {
  if (!confirm('Удалить новость?')) return;
  try { await apiFetch(`/news/${id}`, { method: 'PATCH', body: JSON.stringify({ is_deleted: true }) }); await loadHome(); } catch (e) { alert(e.message); }
}
document.getElementById('news-submit-btn')?.addEventListener('click', async () => {
  const title = document.getElementById('news-title')?.value.trim();
  const content = document.getElementById('news-content')?.value.trim();
  if (!title || !content) return alert('Заполните заголовок и текст');
  const format = {
    bold: document.getElementById('fmt-bold').checked,
    italic: document.getElementById('fmt-italic').checked,
    underline: document.getElementById('fmt-underline').checked,
    center: document.getElementById('fmt-center').checked,
    size: Number(document.getElementById('fmt-size').value || 1),
  };
  try {
    await apiFetch('/news', { method: 'POST', body: JSON.stringify({ title, content, format }) });
    document.getElementById('news-title').value = '';
    document.getElementById('news-content').value = '';
    await loadHome();
    alert(isAdmin() ? 'Новость опубликована' : 'Новость отправлена администратору');
  } catch (e) { alert(e.message); }
});

// ---------- ДАШБОРД ----------
function renderProfileCard(containerId, profile, skills, site, options = {}) {
  const el = document.getElementById(containerId);
  if (!el || !profile) return;
  const s = profile.statistics || {}, g = s.grade_counts || {};
  const flag = (profile.country_code || '—').toUpperCase();
  el.innerHTML = `
    <div class="profile-big">
      <img class="avatar" src="${esc(profile.avatar_url)}" alt="" />
      <div class="profile-info">
        <div class="profile-name">
          ${esc(profile.username)}
          ${site?.is_admin ? '<span class="badge badge-admin">ADMIN</span>' : ''}
          ${site?.is_root_admin ? '<span class="badge badge-root">ROOT</span>' : ''}
          ${site?.is_moderator ? '<span class="badge badge-mod">MOD</span>' : ''}
          <span class="badge badge-country">${esc(flag)}</span>
        </div>
        <div class="profile-meta">В osu! с ${profile.join_date ? new Date(profile.join_date).toLocaleDateString('ru-RU') : '—'} · Подписчики: ${profile.follower_count ?? 0}</div>
        <div class="profile-rows">
          <div class="row"><span>PP</span><b>${Math.round(s.pp || 0)}</b></div>
          <div class="row"><span>Глобальный ранг</span><b>#${s.global_rank ?? '—'}</b></div>
          <div class="row"><span>Ранг в стране</span><b>#${s.country_rank ?? '—'}</b></div>
          <div class="row"><span>Точность</span><b>${Number(s.hit_accuracy || 0).toFixed(2)}%</b></div>
          <div class="row"><span>Игр сыграно</span><b>${s.play_count ?? 0}</b></div>
          <div class="row"><span>Время в игре</span><b>${formatPlayTime(s.play_time)}</b></div>
          <div class="row"><span>Уровень</span><b>${s.level?.current ?? '—'}</b></div>
          <div class="row"><span>Макс. комбо</span><b>${s.maximum_combo ?? '—'}</b></div>
          <div class="row"><span>Ranked Score</span><b>${Number(s.ranked_score || 0).toLocaleString('ru-RU')}</b></div>
          <div class="row"><span>Всего попаданий</span><b>${Number(s.total_hits || 0).toLocaleString('ru-RU')}</b></div>
          <div class="row"><span>SS / S / A</span><b>${(g.ssh + g.ss || 0)} / ${(g.sh + g.s || 0)} / ${g.a || 0}</b></div>
        </div>
        ${options.showCompareButton ? `<button class="btn-primary" style="margin-top:12px" onclick="compareWith('${esc(profile.username)}')">Сравнить</button>` : ''}
      </div>
    </div>`;
  renderSkills(skills, options.skillsContainerId || 'my-skills');
}
function renderSkills(skills, id) {
  const el = document.getElementById(id); if (!el) return;
  if (!skills?.skills?.length) { el.innerHTML = '<p class="muted">Навыки osu!Skills недоступны (только osu! std).</p>'; return; }
  el.innerHTML = skills.skills.map((s) => `<div class="skill-card"><div class="skill-name">${esc(skillNameRu(s))}</div><div class="skill-value">${Number(s.value).toFixed(2)}</div></div>`).join('');
}
function renderRecent(scores, id) {
  const el = document.getElementById(id); if (!el) return;
  const cut = periodCutoff(7), list = (scores || []).filter((s) => new Date(s.created_at).getTime() >= cut);
  if (!list.length) { el.innerHTML = '<p class="muted">За последние 7 дней игр нет.</p>'; return; }
  const totalPp = list.reduce((a, s) => a + (Number(s.pp) || 0), 0);
  el.innerHTML = `<p class="muted">Сыграно за 7 дней: ${list.length} · Суммарно PP: ${Math.round(totalPp)}pp</p>` + list.map((s) => `
    <div class="recent-row">
      <div><div>${esc(s.beatmapset?.artist || '')} — ${esc(s.beatmap?.title || 'Unknown')}${s.beatmap?.version ? ` [${esc(s.beatmap.version)}]` : ''}</div>
      <div class="recent-sub">${s.mods?.length ? 'Моды: ' + s.mods.join(', ') : 'Без модов'} · Комбо: ${s.max_combo ?? '—'} · Промахи: ${s.statistics?.count_miss ?? 0}</div></div>
      <div class="recent-meta"><span class="rank rank-${String(s.rank).toLowerCase()}">${s.rank}</span><span>${((Number(s.accuracy) || 0) * 100).toFixed(2)}%</span><span>${s.pp ? Math.round(s.pp) + 'pp' : '—'}</span><span>${new Date(s.created_at).toLocaleString('ru-RU')}</span></div>
    </div>`).join('');
}

async function syncAndLoad() {
  try {
    const data = await apiFetch('/sync', { method: 'POST', body: JSON.stringify({ mode: state.mode }) });
    state.viewer = data.viewer;
    const nick = document.getElementById('nick-btn'); if (nick) nick.textContent = data.viewer.username;
    const adminTab = document.getElementById('admin-tab-btn');
    if (adminTab) adminTab.classList.toggle('hidden', !isStaff());
    const banner = document.getElementById('announcement-banner');
    if (banner) { if (data.announcement?.active) { banner.textContent = 'Объявление: ' + data.announcement.text; banner.classList.remove('hidden'); } else banner.classList.add('hidden'); }
    await loadOwnProfile(data.profile);
  } catch (err) {
    document.getElementById('profile-card').innerHTML = `<p class="error">Ошибка: ${esc(err.message)}</p>`;
  }
}

async function loadOwnProfile(profile) {
  if (!profile) {
    const id = sessionStorage.getItem('osu_user_id');
    const r = await apiFetch(`/profile?mode=${state.mode}${id ? `&id=${id}` : ''}`);
    profile = r.profile;
  }
  state._lastProfile = profile;
  const skills = await apiFetch(`/profile?mode=${state.mode}&id=${profile.id}`).then((r) => r.skills).catch(() => null);
  const recent = await apiFetch(`/api/users/${profile.id}/scores/recent?mode=${state.mode}&limit=50&include_fails=0`).catch(() => []);
  renderProfileCard('profile-card', profile, skills, state.viewer, { showCompareButton: false });
  renderRecent(recent, 'recent-scores');
  renderRankChart(profile.rank_history?.data ?? []);
  renderPlaycountChart(profile.monthly_playcounts ?? []);
  renderProfileTopActions();
}

function renderProfileTopActions() {
  const el = document.getElementById('profile-top-actions'); if (!el) return;
  if (!isAdmin()) { el.innerHTML = ''; return; }
  el.innerHTML = `
    <button class="btn-ghost" id="preview-guest-btn">${state.previewGuest ? 'Вернуть админ-вид' : 'Смотреть как обычный пользователь'}</button>
    <select id="preview-player-select"><option value="">Смотреть как другой игрок...</option></select>
  `;
  document.getElementById('preview-guest-btn').onclick = () => { state.previewGuest = !state.previewGuest; state.previewUser = null; if (state.previewGuest) document.getElementById('admin-tab-btn')?.classList.add('hidden'); else syncAndLoad(); renderProfileTopActions(); };
  const sel = document.getElementById('preview-player-select');
  apiFetch(`/directory?mode=${state.mode}&limit=50`).then((d) => {
    (d.users || []).forEach((u) => { const o = document.createElement('option'); o.value = u.username; o.textContent = u.username; sel.appendChild(o); });
  }).catch(() => {});
  sel.onchange = async () => {
    if (!sel.value) { state.previewUser = null; loadOwnProfile(); return; }
    state.previewUser = sel.value;
    openOtherProfile(sel.value, true);
  };
}

async function openOtherProfile(username, asPreview = false) {
  switchTab('profile');
  try {
    const data = await apiFetch(`/profile?mode=${state.mode}&username=${encodeURIComponent(username)}`);
    state._lastProfile = data.profile;
    renderProfileCard('profile-card', data.profile, data.skills, data.site, { showCompareButton: !asPreview });
    renderRecent(data.recent || [], 'recent-scores');
    renderRankChart(data.profile.rank_history?.data ?? []);
    renderPlaycountChart(data.profile.monthly_playcounts ?? []);
    if (!asPreview && isAdmin()) {
      document.getElementById('profile-top-actions').innerHTML = `<button class="btn-ghost" onclick="loadOwnProfile()">← Вернуться к своему профилю</button>`;
    }
  } catch (err) { document.getElementById('profile-card').innerHTML = `<p class="error">${esc(err.message)}</p>`; }
}

async function loadDirectory() {
  try {
    const search = document.getElementById('dir-search')?.value.trim() || '';
    const sort = document.getElementById('dir-sort')?.value || 'pp';
    const p = new URLSearchParams({ mode: state.mode, sort, limit: '50' }); if (search) p.set('search', search);
    const d = await apiFetch(`/directory?${p}`);
    document.getElementById('online-count').textContent = `Онлайн: ${d.online} · Всего: ${d.total}`;
    document.getElementById('directory-list').innerHTML = (d.users || []).map((u) => `
      <div class="user-row">
        <img class="user-avatar" src="${esc(u.avatar_url || '')}" alt="" />
        <div class="user-main"><div class="user-name">${esc(u.username)} ${u.is_admin ? '<span class="badge badge-admin">ADMIN</span>' : ''} ${u.is_moderator ? '<span class="badge badge-mod">MOD</span>' : ''}</div>
        <div class="user-sub">PP: ${u.summary?.pp != null ? Math.round(u.summary.pp) : '—'} · Ранг: #${u.summary?.global_rank ?? '—'} · Точность: ${u.summary?.accuracy ?? '—'}%</div></div>
        <div class="user-actions"><button class="btn-ghost" onclick="openOtherProfile('${esc(u.username)}')">Профиль</button><button class="btn-primary" onclick="compareWith('${esc(u.username)}')">Сравнить</button></div>
      </div>`).join('') || '<p class="muted">Никого не найдено.</p>';
  } catch (e) { document.getElementById('directory-list').innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}

function compareWith(username) {
  switchTab('compare');
  const input = document.getElementById('compare-input'); if (input) input.value = username;
  runCompare(username);
}
async function runCompare(username) {
  if (!username) return; state.compareTarget = username;
  const selected = document.getElementById('opt-full')?.checked
    ? ['pp','rank','country_rank','accuracy','playcount','level','maxcombo','score','hits','grades','skills','ppPeriod','recent','common']
    : [...document.querySelectorAll('#compare-checks input[data-metric]:checked')].map((cb) => cb.dataset.metric);
  if (!selected.length) return document.getElementById('comparison').innerHTML = '<p class="error">Выберите показатели.</p>';
  const period = Number(document.getElementById('compare-period')?.value || 7);
  document.getElementById('comparison').innerHTML = '<p class="muted">Сравниваем...</p>';
  try {
    const d = await apiFetch(`/compare?mode=${state.mode}&username=${encodeURIComponent(username)}`);
    renderComparison(d, selected, period);
  } catch (e) { document.getElementById('comparison').innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}
function renderComparison(d, sel, period) {
  const me = d.me.profile, other = d.other.profile, ms = me.statistics || {}, os = other.statistics || {};
  const mg = ms.grade_counts || {}, og = os.grade_counts || {}, rows = [];
  if (sel.includes('pp')) rows.push(['PP', Math.round(ms.pp || 0), Math.round(os.pp || 0)]);
  if (sel.includes('rank')) rows.push(['Глобальный ранг', '#' + (ms.global_rank ?? '—'), '#' + (os.global_rank ?? '—')]);
  if (sel.includes('country_rank')) rows.push(['Ранг в стране', '#' + (ms.country_rank ?? '—'), '#' + (os.country_rank ?? '—')]);
  if (sel.includes('accuracy')) rows.push(['Точность', Number(ms.hit_accuracy || 0).toFixed(2) + '%', Number(os.hit_accuracy || 0).toFixed(2) + '%']);
  if (sel.includes('playcount')) rows.push(['Игр сыграно', ms.play_count ?? 0, os.play_count ?? 0]);
  if (sel.includes('level')) rows.push(['Уровень', ms.level?.current ?? '—', os.level?.current ?? '—']);
  if (sel.includes('maxcombo')) rows.push(['Макс. комбо', ms.maximum_combo ?? '—', os.maximum_combo ?? '—']);
  if (sel.includes('score')) rows.push(['Ranked Score', Number(ms.ranked_score || 0).toLocaleString('ru-RU'), Number(os.ranked_score || 0).toLocaleString('ru-RU')]);
  if (sel.includes('hits')) rows.push(['Всего попаданий', Number(ms.total_hits || 0).toLocaleString('ru-RU'), Number(os.total_hits || 0).toLocaleString('ru-RU')]);
  if (sel.includes('grades')) rows.push(['SS / S / A', `${(mg.ssh + mg.ss || 0)} / ${(mg.sh + mg.s || 0)} / ${mg.a || 0}`, `${(og.ssh + og.ss || 0)} / ${(og.sh + og.s || 0)} / ${og.a || 0}`]);
  let html = `<div class="compare-grid">
    <div class="compare-col"><h3>${esc(me.username)}</h3>${rows.map((r) => `<div class="row"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}</div>
    <div class="compare-col"><h3>${esc(other.username)}</h3>${rows.map((r) => `<div class="row"><span>${r[0]}</span><b>${r[2]}</b></div>`).join('')}</div></div>`;
  if (sel.includes('skills')) {
    const msks = d.me.skills?.skills || [], osks = d.other.skills?.skills || [];
    if (!msks.length && !osks.length) html += `<p class="muted">Навыки osu!Skills недоступны для режима ${esc(d.mode)}.</p>`;
    else html += `<h4>Навыки osu!Skills</h4><div class="compare-grid">
      <div class="compare-col"><h3>${esc(me.username)}</h3>${msks.map((s) => `<div class="row"><span>${esc(skillNameRu(s))}</span><b>${Number(s.value).toFixed(2)}</b></div>`).join('') || '<p class="muted">Нет данных</p>'}</div>
      <div class="compare-col"><h3>${esc(other.username)}</h3>${osks.map((s) => `<div class="row"><span>${esc(skillNameRu(s))}</span><b>${Number(s.value).toFixed(2)}</b></div>`).join('') || '<p class="muted">Нет данных</p>'}</div></div>`;
  }
  if (sel.includes('ppPeriod')) {
    const a = sumPpInPeriod(d.recent.me, period), b = sumPpInPeriod(d.recent.other, period);
    html += `<h4>PP за период (${period} дн.)</h4><div class="compare-grid">
      <div class="compare-col"><h3>${esc(me.username)}</h3><div class="row"><span>Сумма PP за карты</span><b>${Math.round(a)}pp</b></div></div>
      <div class="compare-col"><h3>${esc(other.username)}</h3><div class="row"><span>Сумма PP за карты</span><b>${Math.round(b)}pp</b></div></div></div>`;
  }
  if (sel.includes('recent')) {
    const cut = periodCutoff(period), mr = (d.recent.me || []).filter((s) => new Date(s.created_at).getTime() >= cut), or = (d.recent.other || []).filter((s) => new Date(s.created_at).getTime() >= cut);
    html += `<h4>Недавние игры (${period} дн.)</h4><div class="compare-grid">
      <div class="compare-col"><h3>${esc(me.username)}</h3>${mr.slice(0, 10).map((s) => `<div class="recent-row"><div>${esc(s.beatmapset?.artist || '')} — ${esc(s.beatmap?.title || '')}</div><div class="recent-meta"><span class="rank rank-${String(s.rank).toLowerCase()}">${s.rank}</span><span>${Math.round(s.pp || 0)}pp</span></div></div>`).join('') || '<p class="muted">Нет игр</p>'}</div>
      <div class="compare-col"><h3>${esc(other.username)}</h3>${or.slice(0, 10).map((s) => `<div class="recent-row"><div>${esc(s.beatmapset?.artist || '')} — ${esc(s.beatmap?.title || '')}</div><div class="recent-meta"><span class="rank rank-${String(s.rank).toLowerCase()}">${s.rank}</span><span>${Math.round(s.pp || 0)}pp</span></div></div>`).join('') || '<p class="muted">Нет игр</p>'}</div></div>`;
  }
  if (sel.includes('common')) {
    const cut = periodCutoff(period), map = new Map();
    (d.recent.me || []).forEach((s) => { if (new Date(s.created_at).getTime() >= cut && s.beatmap?.id) map.set(s.beatmap.id, s); });
    const common = (d.recent.other || []).filter((s) => new Date(s.created_at).getTime() >= cut && map.has(s.beatmap?.id)).map((s) => ({ my: map.get(s.beatmap.id), other: s }));
    html += `<h4>Общие карты (${period} дн.) — ${common.length}</h4>` + (common.map((c) => `<div class="recent-row"><div>${esc(c.my.beatmapset?.artist || '')} — ${esc(c.my.beatmap?.title || '')}</div><div class="recent-meta"><span>${esc(me.username)}: ${Math.round(c.my.pp || 0)}pp</span><span>${esc(other.username)}: ${Math.round(c.other.pp || 0)}pp</span></div></div>`).join('') || '<p class="muted">Не найдено</p>');
  }
  document.getElementById('comparison').innerHTML = html;
}

// ---------- АДМИНКА ----------
async function loadAdmin() {
  try {
    const [ov, us, sug] = await Promise.all([
      apiFetch('/admin/overview'), apiFetch(`/admin/users?status=${document.getElementById('admin-status')?.value || 'all'}`), apiFetch('/news/suggestions').catch(() => ({ suggestions: [] })),
    ]);
    const m = ov.metrics;
    document.getElementById('admin-metrics').innerHTML = `
      <div class="card"><div class="label">Всего</div><div class="value">${m.total}</div></div>
      <div class="card"><div class="label">Онлайн</div><div class="value">${m.online}</div></div>
      <div class="card"><div class="label">Новые 7д</div><div class="value">${m.new_7d}</div></div>
      <div class="card"><div class="label">Забанены</div><div class="value">${m.banned}</div></div>
      <div class="card"><div class="label">Админы</div><div class="value">${m.admins}</div></div>
      <div class="card"><div class="label">Модераторы</div><div class="value">${m.moderators}</div></div>
      <div class="card"><div class="label">Заявки</div><div class="value">${m.pending_news}</div></div>`;
    renderAdminRegChart(ov.registrations);
    document.getElementById('announcement-text').value = ov.announcement?.text || '';
    document.getElementById('announcement-active').checked = Boolean(ov.announcement?.active);
    document.getElementById('admin-suggestions').innerHTML = (sug.suggestions || []).map((n) => `
      <div class="admin-user-row"><div class="user-main"><div class="user-name">${esc(n.title)}</div><div class="user-sub">Автор: ${esc(n.author_username)} · ${esc(n.content.slice(0, 120))}...</div></div>
      <div class="admin-actions"><button class="btn-primary" onclick="approveNews(${n.id})">Опубликовать</button><button class="btn-danger" onclick="deleteNewsAdmin(${n.id})">Удалить</button></div></div>`).join('') || '<p class="muted">Заявок нет.</p>';
    document.getElementById('admin-users-list').innerHTML = (us.users || []).map((u) => `
      <div class="admin-user-row">
        <img class="user-avatar" src="${esc(u.avatar_url || '')}" alt="" />
        <div class="user-main"><div class="user-name">${esc(u.username)} (ID ${u.osu_id}) ${u.is_admin ? 'ADMIN' : ''} ${u.is_root_admin ? 'ROOT' : ''} ${u.is_moderator ? 'MOD' : ''}</div>
        <div class="user-sub">${u.is_banned ? 'Бан: ' + (u.ban_reason || 'без причины') : 'Активен'} · ${u.is_hidden ? 'Скрыт' : 'Виден'}</div></div>
        <div class="admin-actions">
          <button class="btn-ghost" onclick="adminAct(${u.osu_id},'ban')">Бан</button>
          <button class="btn-ghost" onclick="adminAct(${u.osu_id},'unban')">Разбан</button>
          <button class="btn-ghost" onclick="adminAct(${u.osu_id},'hide')">Скрыть</button>
          <button class="btn-ghost" onclick="adminAct(${u.osu_id},'unhide')">Показать</button>
          <button class="btn-ghost" onclick="adminAct(${u.osu_id},'make_moderator')">Сделать модером</button>
          <button class="btn-ghost" onclick="adminAct(${u.osu_id},'remove_moderator')">Снять модера</button>
          <button class="btn-ghost" onclick="adminAct(${u.osu_id},'promote')">Админ</button>
          <button class="btn-ghost" onclick="adminAct(${u.osu_id},'demote')">Снять админа</button>
          <button class="btn-ghost" onclick="adminAct(${u.osu_id},'feature')">В топ</button>
          <button class="btn-ghost" onclick="adminAct(${u.osu_id},'note')">Заметка</button>
          <button class="btn-ghost" onclick="adminAct(${u.osu_id},'refresh_skills')">Скиллы</button>
        </div>
      </div>`).join('');
    document.getElementById('admin-audit').innerHTML = (ov.audit || []).map((e) => `<div class="audit-row"><b>${esc(e.admin_username)}</b>: ${esc(e.action)} ${e.target_username ? '→ ' + esc(e.target_username) : ''} <span class="muted">${new Date(e.created_at).toLocaleString('ru-RU')}</span></div>`).join('') || '<p class="muted">Действий нет.</p>';
  } catch (e) { document.getElementById('admin-metrics').innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}
async function approveNews(id) { try { await apiFetch(`/news/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'published' }) }); await loadAdmin(); } catch (e) { alert(e.message); } }
async function deleteNewsAdmin(id) { try { await apiFetch(`/news/${id}`, { method: 'PATCH', body: JSON.stringify({ is_deleted: true }) }); await loadAdmin(); } catch (e) { alert(e.message); } }
async function adminAct(osuId, action) {
  const body = { action };
  if (action === 'ban') body.reason = prompt('Причина бана:') || '';
  if (action === 'note') body.note = prompt('Заметка:') || '';
  try { await apiFetch(`/admin/users/${osuId}`, { method: 'PATCH', body: JSON.stringify(body) }); await loadAdmin(); }
  catch (e) { alert(e.message); }
}

function switchTab(tab) {
  document.querySelectorAll('.tab-section').forEach((s) => s.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
  document.getElementById(`tab-${tab}`)?.classList.add('active');
  document.querySelector(`.tab-btn[data-tab="${tab}"]`)?.classList.add('active');
}

// ---------- ИНИЦИАЛИЗАЦИЯ ----------
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('brand-link')?.addEventListener('click', () => location.href = 'index.html');

  if (document.getElementById('news-list')) {
    loadHome();
    return;
  }
  if (!document.getElementById('profile-card')) return;

  if (!sessionStorage.getItem('osu_access_token')) { location.href = 'index.html'; return; }

  document.getElementById('nick-btn')?.addEventListener('click', () => { state.previewUser = null; switchTab('profile'); loadOwnProfile(); });
  document.querySelectorAll('.tab-btn').forEach((btn) => btn.addEventListener('click', () => {
    const tab = btn.dataset.tab; switchTab(tab);
    if (tab === 'directory') loadDirectory();
    if (tab === 'admin') loadAdmin();
  }));
  document.querySelectorAll('.mode-btn').forEach((btn) => btn.addEventListener('click', () => {
    state.mode = btn.dataset.mode; localStorage.setItem('osu57_mode', state.mode); syncModeButtons(); syncAndLoad();
    if (document.getElementById('tab-directory')?.classList.contains('active')) loadDirectory();
  }));
  syncModeButtons();

  document.getElementById('dir-refresh')?.addEventListener('click', loadDirectory);
  document.getElementById('dir-search')?.addEventListener('keydown', (e) => e.key === 'Enter' && loadDirectory());
  document.getElementById('dir-sort')?.addEventListener('change', loadDirectory);

  const optFull = document.getElementById('opt-full');
  const checks = document.querySelectorAll('#compare-checks input[data-metric]');
  optFull?.addEventListener('change', () => checks.forEach((cb) => { cb.disabled = optFull.checked; if (optFull.checked) cb.checked = false; }));
  document.getElementById('compare-btn')?.addEventListener('click', () => { const u = document.getElementById('compare-input')?.value.trim(); if (u) runCompare(u); });
  document.getElementById('compare-period')?.addEventListener('change', () => { if (state.compareTarget) runCompare(state.compareTarget); });

  document.getElementById('admin-users-refresh')?.addEventListener('click', loadAdmin);
  document.getElementById('admin-search')?.addEventListener('keydown', (e) => e.key === 'Enter' && loadAdmin());
  document.getElementById('admin-status')?.addEventListener('change', loadAdmin);
  document.getElementById('announcement-save')?.addEventListener('click', async () => {
    try { await apiFetch('/admin/announcement', { method: 'POST', body: JSON.stringify({ text: document.getElementById('announcement-text').value, active: document.getElementById('announcement-active').checked }) }); alert('Сохранено'); }
    catch (e) { alert(e.message); }
  });

  syncAndLoad().then(() => {
    if (location.hash === '#profile') { switchTab('profile'); loadOwnProfile(); }
    else if (location.hash.startsWith('#player-')) {
      const uname = decodeURIComponent(location.hash.slice(8));
      if (uname) openOtherProfile(uname);
      else switchTab('profile');
    } else switchTab('profile');
  });
});