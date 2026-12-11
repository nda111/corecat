// A hub asking to use this server with the account signed in here (see routes/connect.py): yes (a code for it, and
// back to the hub with it) or no (back to the hub, saying so)
import { $, api, go, say, t, reveal } from './pages.js';

const params = new URLSearchParams(location.search);
const back = params.get('return');
const hub = document.querySelector('meta[name=asker]')?.content || new URL(back).host; // (a hub's address, or an app's extension: as the server names it)
const apps = (params.get('apps') || '').split(',').filter(Boolean);

const me = await api('me');
$('#title').textContent = t('connectTitle', { hub });
$('#text').textContent = t('connectText', { hub, user: me.name ? `${me.name} (${me.username})` : me.username, server: location.host });
$('#apps').textContent = apps.length ? t('connectApps', { apps: apps.join(', ') }) : t('connectAllApps');
$('#other').textContent = t('connectOther');
await reveal();
$('#go').focus();

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#go').disabled = true;
  try {
    const { url } = await api('connect', { method: 'POST', body: { return: back, state: params.get('state') || '', challenge: params.get('challenge') || '', apps: apps.join(',') } });
    go(url, true);
  } catch (err) {
    say($('#msg'), err.message, 'error');
    $('#go').disabled = false;
  }
});

// (no: back to the hub, which hears it was turned down, as OAuth says it: error=access_denied)
$('#no').addEventListener('click', () => {
  const u = new URL(back);
  u.searchParams.set('error', 'access_denied');
  if (params.get('state')) u.searchParams.set('state', params.get('state'));
  go(u.href, true);
});
