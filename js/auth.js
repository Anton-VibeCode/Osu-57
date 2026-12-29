const OSU_CLIENT_ID = '80457'; // твой Client ID
const FUNCTION_URL = 'https://zlnuzfqqlofqhibtrgzq.supabase.co/functions/v1/osu-auth';
const AUTH_URL = 'https://osu.ppy.sh/oauth/authorize';

const REDIRECT_URI = new URL('callback.html', location.href).href;

function saveTokens(data) {
  sessionStorage.setItem('osu_access_token', data.access_token ?? '');
  sessionStorage.setItem('osu_refresh_token', data.refresh_token ?? '');
  const expiresIn = Number(data.expires_in ?? 3600);
  sessionStorage.setItem('osu_token_expires_at', String(Date.now() + expiresIn * 1000));
}

// Кнопка входа на index.html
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

    location.href = `${AUTH_URL}?${params.toString()}`;
  });
}

// Обработка callback.html
const statusEl = document.getElementById('status');
if (statusEl && location.pathname.endsWith('/callback.html')) {
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  const state = params.get('state');
  const savedState = sessionStorage.getItem('osu_oauth_state');

  if (!code) {
    statusEl.textContent = 'Ошибка: в URL нет code.';
  } else if (savedState && state !== savedState) {
    statusEl.textContent = 'Ошибка: state не совпадает. Попробуй войти заново.';
  } else {
    sessionStorage.removeItem('osu_oauth_state');

    fetch(`${FUNCTION_URL}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data.access_token) {
          throw new Error(data.error_description || data.error || JSON.stringify(data));
        }
        saveTokens(data);
        location.href = 'dashboard.html';
      })
      .catch((err) => {
        statusEl.textContent = 'Ошибка обмена кода: ' + err.message;
      });
  }
}

// Кнопка выхода на dashboard.html
const logoutBtn = document.getElementById('logout-btn');
if (logoutBtn) {
  logoutBtn.addEventListener('click', () => {
    sessionStorage.clear();
    location.href = 'index.html';
  });
}