const OSU_CLIENT_ID = '80457';
const OSU57_API = 'https://zlnuzfqqlofqhibtrgzq.supabase.co/functions/v1/osu-auth';
const AUTH_URL = 'https://osu.ppy.sh/oauth/authorize';
const REDIRECT_URI = new URL('callback.html', location.href).href;

document.documentElement.dataset.theme = localStorage.getItem('osu57_theme') || 'dark';

window.startLogin = function (target = 'dashboard.html#profile') {
  sessionStorage.setItem('oauth_redirect', target);
  const state = crypto.randomUUID();
  sessionStorage.setItem('osu_oauth_state', state);
  const p = new URLSearchParams({
    client_id: OSU_CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: 'public identify',
    state,
  });
  location.href = `${AUTH_URL}?${p}`;
};

window.saveTokens = function (d) {
  sessionStorage.setItem('osu_access_token', d.access_token ?? '');
  sessionStorage.setItem('osu_refresh_token', d.refresh_token ?? '');
  sessionStorage.setItem('osu_token_expires_at', String(Date.now() + Number(d.expires_in ?? 3600) * 1000));
};

window.logout = function () {
  sessionStorage.clear();
  localStorage.removeItem('osu57_username');
  location.href = 'index.html';
};

document.getElementById('logout-btn')?.addEventListener('click', () => window.logout());

const st = document.getElementById('status');
if (st && location.pathname.endsWith('/callback.html')) {
  const p = new URLSearchParams(location.search);
  const code = p.get('code');
  const state = p.get('state');
  const saved = sessionStorage.getItem('osu_oauth_state');

  if (!code) st.textContent = 'Ошибка: нет code в URL.';
  else if (saved && state !== saved) st.textContent = 'Ошибка: state не совпадает.';
  else {
    sessionStorage.removeItem('osu_oauth_state');
    (async () => {
      try {
        st.textContent = 'Обмениваем код на токен...';
        const r = await fetch(`${OSU57_API}/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code }),
        });
        const d = await r.json();
        if (!r.ok || !d.access_token) throw new Error(d.error_description || d.error || 'Ошибка токена');
        saveTokens(d);

        st.textContent = 'Синхронизируем профиль...';
        const mode = localStorage.getItem('osu57_mode') || 'osu';
        const sr = await fetch(`${OSU57_API}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${d.access_token}` },
          body: JSON.stringify({ mode }),
        });
        const sd = await sr.json().catch(() => ({}));
        if (!sr.ok) throw new Error(sd.error || 'Ошибка sync');
        if (sd.viewer?.username) localStorage.setItem('osu57_username', sd.viewer.username);

        const target = sessionStorage.getItem('oauth_redirect') || 'dashboard.html#profile';
        sessionStorage.removeItem('oauth_redirect');
        location.href = target;
      } catch (e) {
        st.textContent = 'Ошибка: ' + e.message;
      }
    })();
  }
}