const OSU_CLIENT_ID = '80457'; // замените
const REDIRECT_URI = new URL('callback.html', location.href).href;
const AUTH_URL = 'https://osu.ppy.sh/oauth/authorize';
const FUNCTION_URL = 'https://zlnuzfqqlofqhibtrgzq.supabase.co/functions/v1/osu-auth';

// --- index.html: кнопка входа ---
const loginBtn = document.getElementById('login-btn');
if (loginBtn) {
  loginBtn.addEventListener('click', () => {
    const state = crypto.randomUUID();
    sessionStorage.setItem('osu_oauth_state', state);
    const params = new URLSearchParams({
      client_id: OSU_CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: 'public identify',
      state,
    });
    location.href = `${AUTH_URL}?${params}`;
  });
}

// --- callback.html: обмен code на токен ---
const statusEl = document.getElementById('status');
if (statusEl && location.pathname.endsWith('callback.html')) {
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  const state = params.get('state');
  const savedState = sessionStorage.getItem('osu_oauth_state');

  if (!code || state !== savedState) {
    statusEl.textContent = 'Ошибка авторизации: неверный state или отсутствует code.';
  } else {
    sessionStorage.removeItem('osu_oauth_state');
    fetch(`${FUNCTION_URL}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.access_token) {
          sessionStorage.setItem('osu_access_token', data.access_token);
          sessionStorage.setItem('osu_refresh_token', data.refresh_token ?? '');
          location.href = 'dashboard.html';
        } else {
          statusEl.textContent = 'Не удалось получить токен: ' + JSON.stringify(data);
        }
      })
      .catch((err) => {
        statusEl.textContent = 'Ошибка сети: ' + err.message;
      });
  }
}

// --- dashboard.html: выход ---
const logoutBtn = document.getElementById('logout-btn');
if (logoutBtn) {
  logoutBtn.addEventListener('click', () => {
    sessionStorage.removeItem('osu_access_token');
    sessionStorage.removeItem('osu_refresh_token');
    location.href = 'index.html';
  });
}