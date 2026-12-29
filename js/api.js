const FUNCTION_URL = 'https://zlnuzfqqlofqhibtrgzq.supabase.co/functions/v1/osu-auth';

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
  if (data.refresh_token) {
    sessionStorage.setItem('osu_refresh_token', data.refresh_token);
  }
  const expiresIn = Number(data.expires_in ?? 3600);
  sessionStorage.setItem('osu_token_expires_at', String(Date.now() + expiresIn * 1000));
  return data.access_token;
}

async function getValidAccessToken() {
  const token = sessionStorage.getItem('osu_access_token');
  const expiresAt = Number(sessionStorage.getItem('osu_token_expires_at') ?? 0);
  const isExpired = !token || (expiresAt && Date.now() > expiresAt - 30000);

  if (isExpired) {
    return await refreshAccessToken();
  }
  return token;
}

async function osuApiGet(path) {
  let token = await getValidAccessToken();

  let res = await fetch(`${FUNCTION_URL}/api${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  // Если токен всё-таки протух — обновляем и пробуем один раз снова
  if (res.status === 401) {
    token = await refreshAccessToken();
    res = await fetch(`${FUNCTION_URL}/api${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  if (!res.ok) {
    throw new Error(`osu! API error: ${res.status}`);
  }
  return res.json();
}

async function loadDashboard() {
  try {
    const me = await osuApiGet('/me/osu');
    sessionStorage.setItem('osu_username', me.username);
    document.getElementById('username-display').textContent = me.username;

    renderCards(me.statistics);
    renderRankChart(me.rank_history?.data ?? []);
    renderPlaycountChart(me.monthly_playcounts ?? []);
  } catch (err) {
    document.getElementById('username-display').textContent = 'Ошибка: ' + err.message;
  }
}

function renderCards(stats) {
  const cards = [
    { label: 'PP', value: Math.round(stats.pp) },
    { label: 'Глобальный ранг', value: '#' + stats.global_rank },
    { label: 'Точность', value: stats.hit_accuracy.toFixed(2) + '%' },
    { label: 'Игр сыграно', value: stats.play_count },
  ];
  document.getElementById('stat-cards').innerHTML = cards
    .map((c) => `<div class="card"><div class="label">${c.label}</div><div class="value">${c.value}</div></div>`)
    .join('');
}

loadDashboard();