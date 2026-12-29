const FUNCTION_URL = 'https://zlnuzfqqlofqhibtrgzq.supabase.co/functions/v1/osu-auth';

// ---------- Токены ----------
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

async function osuApiGet(path) {
  let token = await getValidAccessToken();
  let res = await fetch(`${FUNCTION_URL}/api${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    token = await refreshAccessToken();
    res = await fetch(`${FUNCTION_URL}/api${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  }
  if (!res.ok) throw new Error(`osu! API error: ${res.status}`);
  return res.json();
}

// ---------- Основные загрузчики ----------
async function loadProfile(mode = 'osu') {
  const me = await osuApiGet(`/me/${mode}`);
  sessionStorage.setItem('osu_username', me.username);
  sessionStorage.setItem('osu_user_id', me.id);
  sessionStorage.setItem('osu_avatar', me.avatar_url);
  return me;
}

async function loadRecentScores(mode = 'osu', limit = 50) {
  const me = await loadProfile(mode);
  const scores = await osuApiGet(`/users/${me.id}/scores/recent?mode=${mode}&limit=${limit}&include_fails=0`);
  return scores;
}

async function loadOtherUser(username, mode = 'osu') {
  return await osuApiGet(`/users/${encodeURIComponent(username)}/${mode}`);
}

async function loadOtherUserRecent(username, mode = 'osu', limit = 50) {
  const user = await loadOtherUser(username, mode);
  return await osuApiGet(`/users/${user.id}/scores/recent?mode=${mode}&limit=${limit}&include_fails=0`);
}

// ---------- Рендер профиля (большая плашка) ----------
function renderProfileCard(me) {
  const stats = me.statistics;
  const html = `
    <div class="profile-big">
      <img class="avatar" src="${me.avatar_url}" alt="avatar" />
      <div class="profile-info">
        <div class="profile-name">${me.username}</div>
        <div class="profile-rows">
          <div class="row"><span>PP</span><b>${Math.round(stats.pp)}</b></div>
          <div class="row"><span>Глобальный ранг</span><b>#${stats.global_rank ?? '—'}</b></div>
          <div class="row"><span>Точность</span><b>${Number(stats.hit_accuracy).toFixed(2)}%</b></div>
          <div class="row"><span>Игр сыграно</span><b>${stats.play_count}</b></div>
          <div class="row"><span>Уровень</span><b>${stats.level?.current ?? '—'}</b></div>
          <div class="row"><span>Макс. комбо</span><b>${stats.maximum_combo ?? '—'}</b></div>
        </div>
      </div>
    </div>
  `;
  document.getElementById('profile-card').innerHTML = html;
}

// ---------- Рендер недавних игр ----------
function renderRecentScores(scores) {
  if (!scores.length) {
    document.getElementById('recent-scores').innerHTML = '<p class="muted">Нет недавних игр</p>';
    return;
  }
  const rows = scores.map((s) => {
    const pp = s.pp ? `${Math.round(s.pp)}pp` : '—';
    const acc = (s.accuracy * 100).toFixed(2);
    const rank = s.rank ?? '—';
    const map = s.beatmap?.title ?? s.beatmap?.version ?? 'Unknown';
    const artist = s.beatmapset?.artist ?? '';
    const date = new Date(s.created_at).toLocaleDateString('ru-RU');
    return `
      <div class="recent-row">
        <div class="recent-map">${artist} — ${map}</div>
        <div class="recent-meta">
          <span class="rank rank-${rank.toLowerCase()}">${rank}</span>
          <span>${acc}%</span>
          <span>${pp}</span>
          <span>${date}</span>
        </div>
      </div>
    `;
  }).join('');
  document.getElementById('recent-scores').innerHTML = rows;
}

// ---------- Рендер сравнения ----------
function renderComparison(me, other, myRecent, otherRecent) {
  const common = [];
  const myMaps = new Map(myRecent.map((s) => [s.beatmap?.id, s]));
  otherRecent.forEach((s) => {
    if (myMaps.has(s.beatmap?.id)) {
      common.push({ my: myMaps.get(s.beatmap.id), other: s });
    }
  });

  const html = `
    <div class="compare-grid">
      <div class="compare-col">
        <h3>${me.username}</h3>
        <div class="row"><span>PP</span><b>${Math.round(me.statistics.pp)}</b></div>
        <div class="row"><span>Ранг</span><b>#${me.statistics.global_rank ?? '—'}</b></div>
        <div class="row"><span>Точность</span><b>${Number(me.statistics.hit_accuracy).toFixed(2)}%</b></div>
      </div>
      <div class="compare-col">
        <h3>${other.username}</h3>
        <div class="row"><span>PP</span><b>${Math.round(other.statistics.pp)}</b></div>
        <div class="row"><span>Ранг</span><b>#${other.statistics.global_rank ?? '—'}</b></div>
        <div class="row"><span>Точность</span><b>${Number(other.statistics.hit_accuracy).toFixed(2)}%</b></div>
      </div>
    </div>
    <h4>Общие карты (${common.length})</h4>
    ${common.length ? common.map((c) => `
      <div class="recent-row">
        <div class="recent-map">${c.my.beatmapset?.artist ?? ''} — ${c.my.beatmap?.title ?? 'Unknown'}</div>
        <div class="recent-meta">
          <span>${me.username}: ${Math.round(c.my.pp ?? 0)}pp</span>
          <span>${other.username}: ${Math.round(c.other.pp ?? 0)}pp</span>
        </div>
      </div>
    `).join('') : '<p class="muted">Общих карт за период не найдено</p>'}
  `;
  document.getElementById('comparison').innerHTML = html;
}

// ---------- Главная загрузка дашборда ----------
let currentMode = 'osu';

async function loadDashboard(mode = currentMode) {
  currentMode = mode;
  try {
    const me = await loadProfile(mode);
    renderProfileCard(me);
    renderRankChart(me.rank_history?.data ?? []);
    renderPlaycountChart(me.monthly_playcounts ?? []);

    const recent = await loadRecentScores(mode, 20);
    renderRecentScores(recent);
  } catch (err) {
    document.getElementById('profile-card').innerHTML = `<p class="error">Ошибка: ${err.message}</p>`;
  }
}

// ---------- Переключатель режимов ----------
document.querySelectorAll('.mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    loadDashboard(btn.dataset.mode);
  });
});

// ---------- Сравнение с другим пользователем ----------
document.getElementById('compare-btn')?.addEventListener('click', async () => {
  const username = document.getElementById('compare-input').value.trim();
  if (!username) return;
  try {
    const me = await loadProfile(currentMode);
    const other = await loadOtherUser(username, currentMode);
    const myRecent = await loadRecentScores(currentMode, 50);
    const otherRecent = await loadOtherUserRecent(username, currentMode, 50);
    renderComparison(me, other, myRecent, otherRecent);
  } catch (err) {
    document.getElementById('comparison').innerHTML = `<p class="error">Ошибка: ${err.message}</p>`;
  }
});

loadDashboard();