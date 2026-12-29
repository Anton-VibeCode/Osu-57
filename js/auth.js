const OSU_CLIENT_ID = '80457';
const FUNCTION_URL = 'https://zlnuzfqqlofqhibtrgzq.supabase.co/functions/v1/osu-auth';
const AUTH_URL = 'https://osu.ppy.sh/oauth/authorize';
const REDIRECT_URI = new URL('callback.html', location.href).href;

function saveTokens(data) {
  sessionStorage.setItem('osu_access_token', data.access_token ?? '');
  sessionStorage.setItem('osu_refresh_token', data.refresh_token ?? '');
  const expiresIn = Number(data.expires_in ?? 3600);
  sessionStorage.setItem('osu_token_expires_at', String(Date.now() + expiresIn * 1000));
}

window.startLogin = function (redirectTo = 'dashboard.html#profile') {
  sessionStorage.setItem('oauth_redirect', redirectTo);
  const state = crypto.randomUUID();
  sessionStorage.setItem('osu_oauth_state', state);
  const params = new URLSearchParams({
    client_id: OSU_CLIENT_ID, redirect_uri: REDIRECT_URI,
    response_type: 'code', scope: 'public identify', state,
  });
  location.href = `${AUTH_URL}?${params.toString()}`;
};

const statusEl = document.getElementById('status');
if (statusEl && location.pathname.endsWith('/callback.html')) {
  const params = new URLSearchParams(location.search);
  const code = params.get('code'), state = params.get('state'), savedState = sessionStorage.getItem('osu_oauth_state');
  if (!code) statusEl.textContent = 'Ошибка: нет code в URL.';
  else if (savedState && state !== savedState) statusEl.textContent = 'Ошибка: state не совпадает.';
  else {
    sessionStorage.removeItem('osu_oauth_state');
    (async () => {
      try {
        statusEl.textContent = 'Обмениваем код на токен...';
        const res = await fetch(`${FUNCTION_URL}/token`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code }),
        });
        const data = await res.json();
        if (!res.ok || !data.access_token) throw new Error(data.error_description || data.error || 'Ошибка токена');
        saveTokens(data);
        statusEl.textContent = 'Синхронизируем профиль...';
        const mode = localStorage.getItem('osu57_mode') || 'osu';
        const syncRes = await fetch(`${FUNCTION_URL}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.access_token}` },
          body: JSON.stringify({ mode }),
        });
        if (!syncRes.ok) {
          const sd = await syncRes.json().catch(() => ({}));
          throw new Error(sd.error || 'Ошибка синхронизации');
        }
        const redirect = sessionStorage.getItem('oauth_redirect') || 'dashboard.html#profile';
        sessionStorage.removeItem('oauth_redirect');
        location.href = redirect;
      } catch (err) { statusEl.textContent = 'Ошибка: ' + err.message; }
    })();
  }
}

document.getElementById('logout-btn')?.addEventListener('click', () => {
  sessionStorage.clear();
  location.href = 'index.html';
});