const FUNCTION_URL = 'https://zlnuzfqqlofqhibtrgzq.supabase.co/functions/v1/osu-auth';

async function osuApiGet(path) {
  const token = sessionStorage.getItem('osu_access_token');
  if (!token) throw new Error('Нет токена — войдите заново');

  const res = await fetch(`${FUNCTION_URL}/api${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`osu! API error: ${res.status}`);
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
    { label: 'Точность', value: (stats.hit_accuracy).toFixed(2) + '%' },
    { label: 'Игр сыграно', value: stats.play_count },
  ];
  document.getElementById('stat-cards').innerHTML = cards
    .map((c) => `<div class="card"><div class="label">${c.label}</div><div class="value">${c.value}</div></div>`)
    .join('');
}

loadDashboard();