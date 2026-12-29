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

// ---------- Загрузчики ----------
async function loadProfile(mode = 'osu') {
  const me = await osuApiGet(`/me/${mode}`);
  sessionStorage.setItem('osu_username', me.username);
  sessionStorage.setItem('osu_user_id', me.id);
  sessionStorage.setItem('osu_avatar', me.avatar_url);
  return me;
}

async function loadRecentScores(mode = 'osu', limit = 50) {
  const me = await loadProfile(mode);
  return await osuApiGet(`/users/${me.id}/scores/recent?mode=${mode}&limit=${limit}&include_fails=0`);
}

async function loadOtherUser(username, mode = 'osu') {
  return await osuApiGet(`/users/${encodeURIComponent(username)}/${mode}`);
}

async function loadOtherUserRecent(username, mode = 'osu', limit = 50) {
  const user = await loadOtherUser(username, mode);
  return await osuApiGet(`/users/${user.id}/scores/recent?mode=${mode}&limit=${limit}&include_fails=0`);
}

// ---------- Рендер большой плашки профиля ----------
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
  const topbarName = document.getElementById('username-display');
  if (topbarName) topbarName.textContent = me.username;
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
    const title = s.beatmap?.title ?? 'Unknown';
    const artist = s.beatmapset?.artist ?? '';
    const date = new Date(s.created_at).toLocaleDateString('ru-RU');
    return `
      <div class="recent-row">
        <div class="recent-map">${artist} — ${title}</div>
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

// ---------- Рендер сравнения с выбором метрик ----------
function renderComparison(me, other, myRecent, otherRecent, selected) {
  const mStats = me.statistics;
  const oStats = other.statistics;
  const rows = [];

  if (selected.includes('pp')) rows.push({ label: 'PP', my: Math.round(mStats.pp), other: Math.round(oStats.pp) });
  if (selected.includes('rank')) rows.push({ label: 'Глобальный ранг', my: `#${mStats.global_rank ?? '—'}`, other: `#${oStats.global_rank ?? '—'}` });
  if (selected.includes('accuracy')) rows.push({ label: 'Точность', my: `${Number(mStats.hit_accuracy).toFixed(2)}%`, other: `${Number(oStats.hit_accuracy).toFixed(2)}%` });
  if (selected.includes('playcount')) rows.push({ label: 'Игр сыграно', my: mStats.play_count, other: oStats.play_count });
  if (selected.includes('level')) rows.push({ label: 'Уровень', my: mStats.level?.current ?? '—', other: oStats.level?.current ?? '—' });
  if (selected.includes('maxcombo')) rows.push({ label: 'Макс. комбо', my: mStats.maximum_combo ?? '—', other: oStats.maximum_combo ?? '—' });

  let html = `
    <div class="compare-grid">
      <div class="compare-col">
        <h3>${me.username}</h3>
        ${rows.map((r) => `<div class="row"><span>${r.label}</span><b>${r.my}</b></div>`).join('')}
      </div>
      <div class="compare-col">
        <h3>${other.username}</h3>
        ${rows.map((r) => `<div class="row"><span>${r.label}</span><b>${r.other}</b></div>`).join('')}
      </div>
    </div>
  `;

  if (selected.includes('recent')) {
    html += `
      <h4>Недавние игры</h4>
      <div class="compare-grid">
        <div class="compare-col">
          <h3>${me.username}</h3>
          ${myRecent.slice(0, 5).map((s) => `
            <div class="recent-row">
              <div class="recent-map">${s.beatmapset?.artist ?? ''} — ${s.beatmap?.title ?? 'Unknown'}</div>
              <div class="recent-meta"><span>${Math.round(s.pp ?? 0)}pp</span></div>
            </div>
          `).join('') || '<p class="muted">Нет игр</p>'}
        </div>
        <div class="compare-col">
          <h3>${other.username}</h3>
          ${otherRecent.slice(0, 5).map((s) => `
            <div class="recent-row">
              <div class="recent-map">${s.beatmapset?.artist ?? ''} — ${s.beatmap?.title ?? 'Unknown'}</div>
              <div class="recent-meta"><span>${Math.round(s.pp ?? 0)}pp</span></div>
            </div>
          `).join('') || '<p class="muted">Нет игр</p>'}
        </div>
      </div>
    `;
  }

  if (selected.includes('common')) {
    const myMaps = new Map(myRecent.map((s) => [s.beatmap?.id, s]));
    const common = otherRecent.filter((s) => myMaps.has(s.beatmap?.id)).map((s) => ({
      my: myMaps.get(s.beatmap.id),
      other: s,
    }));

    html += `
      <h4>Общие карты (${common.length})</h4>
      ${common.length ? common.map((c) => `
        <div class="recent-row">
          <div class="recent-map">${c.my.beatmapset?.artist ?? ''} — ${c.my.beatmap?.title ?? 'Unknown'}</div>
          <div class="recent-meta">
            <span>${me.username}: ${Math.round(c.my.pp ?? 0)}pp</span>
            <span>${other.username}: ${Math.round(c.other.pp ?? 0)}pp</span>
          </div>
        </div>
      `).join('') : '<p class="muted">Общих карт за последние 50 игр не найдено</p>'}
    `;
  }

  if (selected.includes('ppPeriod')) {
    html += `
      <h4>PP за период</h4>
      <p class="muted">Для точного PP за день/неделю/месяц/год нужны сохранённые снапшоты PP. Пока выводим приблизительную оценку по истории ранга.</p>
    `;
  }

  document.getElementById('comparison').innerHTML = html;
}

function getSelectedMetrics() {
  const fullProfile = document.getElementById('opt-profile')?.checked;
  if (fullProfile) {
    return ['pp', 'rank', 'accuracy', 'playcount', 'level', 'maxcombo', 'recent', 'common', 'ppPeriod'];
  }
  const selected = [];
  document.querySelectorAll('.compare-checks input[data-metric]').forEach((cb) => {
    if (cb.checked) selected.push(cb.dataset.metric);
  });
  return selected;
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
    const profileCard = document.getElementById('profile-card');
    if (profileCard) profileCard.innerHTML = `<p class="error">Ошибка: ${err.message}</p>`;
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

// ---------- Логика чекбоксов сравнения ----------
const optProfile = document.getElementById('opt-profile');
const metricCheckboxes = document.querySelectorAll('.compare-checks input[data-metric]');

optProfile?.addEventListener('change', () => {
  metricCheckboxes.forEach((cb) => {
    cb.disabled = optProfile.checked;
    if (optProfile.checked) cb.checked = false;
  });
});

// ---------- Кнопка «Сравнить» ----------
document.getElementById('compare-btn')?.addEventListener('click', async () => {
  const username = document.getElementById('compare-input').value.trim();
  if (!username) return;

  const selected = getSelectedMetrics();
  if (!selected.length) {
    document.getElementById('comparison').innerHTML =
      '<p class="error">Выберите хотя бы один показатель или «Профиль целиком».</p>';
    return;
  }

  try {
    const me = await loadProfile(currentMode);
    const other = await loadOtherUser(username, currentMode);

    let myRecent = [];
    let otherRecent = [];
    if (selected.includes('recent') || selected.includes('common')) {
      myRecent = await loadRecentScores(currentMode, 50);
      otherRecent = await loadOtherUserRecent(username, currentMode, 50);
    }

    renderComparison(me, other, myRecent, otherRecent, selected);
  } catch (err) {
    document.getElementById('comparison').innerHTML = `<p class="error">Ошибка: ${err.message}</p>`;
  }
});

// ---------- Выход ----------
document.getElementById('logout-btn')?.addEventListener('click', () => {
  sessionStorage.clear();
  location.href = 'index.html';
});

// ---------- Старт ----------
loadDashboard();