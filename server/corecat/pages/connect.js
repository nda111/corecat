// A hub asking to use this server (see routes/connect.py), in two steps:
//   1. which account, when accounts are signed in here already (as tabcat's list of them): one picked becomes the one in use
//      (accounts/switch); another can be signed in from here (the sign-in page, back here after), or every one signed out of.
//   2. connect this server as that account: yes (a code for the hub, and back to it with it) or no (back to it, saying so).
// Signed in just now to connect (none here before, or another added from step 1: the sign-in page says so, ?signed=1),
// that account is meant: straight to 2.
import { $, api, go, h, say, t, tint, reveal } from './pages.js';

const params = new URLSearchParams(location.search);
const back = params.get('return');
const hub = document.querySelector('meta[name=asker]')?.content || new URL(back).host; // (a hub's address, or an app's extension: as the server names it)
const apps = (params.get('apps') || '').split(',').filter(Boolean);
const signed = params.get('signed') === '1';
if (signed) { params.delete('signed'); history.replaceState(null, '', `${location.pathname}?${params}`); }
const here = `${location.pathname}?${params}`;

// (Connect and Cancel answer from the start: pressed as soon as the page shows, they still do)
$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('#ask').hidden) return;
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

const hello = await api('hello').catch(() => ({}));
const server = hello.name || location.hostname; // (this server by its name, the computer's; its address under it)
$('#title').textContent = t('connectTitle', { server });
$('#where').textContent = location.host;
$('#choose-where').textContent = t('connectChooseFor', { server });
$('#text').textContent = t('connectText', { hub }); // (who asks: never to be left out)
$('#apps').textContent = apps.length ? t('connectApps', { apps: apps.join(', ') }) : t('connectAllApps');

const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const photo = (a) => tint(h('span', { class: 'avatar', 'aria-hidden': 'true' }, a.avatar ? Object.assign(document.createElement('img'), { src: a.avatar, alt: '' }) : [...a.username][0].toUpperCase()), a.color);
const role = (a) => [...(a.name ? [a.username] : []), t(a.admin ? 'connectRoleAdmin' : 'connectRoleUser')].join(' · ');
const who = (a) => h('span', { class: 'pick-who' }, h('span', { class: 'pick-name' }, a.name || a.username), h('span', { class: 'pick-id' }, role(a)));

// Step 1: the accounts here, the one in use marked; picking one goes on to 2 as that one
async function choose() {
  const { accounts, max } = await api('accounts');
  const full = accounts.length >= max;
  $('#pick').setAttribute('aria-label', t('connectChoose'));
  $('#pick').replaceChildren(
    ...accounts.map((a) => {
      const row = h('button', { type: 'button', class: 'pick-row', 'aria-pressed': String(a.current), 'data-id': a.id, onclick: () => pick(a) }, photo(a), who(a));
      if (a.current) row.insertAdjacentHTML('beforeend', `<span class="pick-mark">${CHECK}</span>`);
      return row;
    }),
    h('button', { type: 'button', class: 'pick-add', disabled: full, onclick: () => go(`/login?add=1&next=${encodeURIComponent(here)}`) },
      h('span', { class: 'avatar', 'aria-hidden': 'true' }, '+'), h('span', {}, t('connectAnother'))),
    ...(full ? [h('p', { class: 'pick-full' }, t('connectFull', { n: max }))] : []));
  show('choose');
}
async function pick(a) {
  for (const b of $('#pick').querySelectorAll('button')) b.disabled = true;
  if (!a.current) {
    try { await api('accounts/switch', { method: 'POST', body: { id: a.id } }); }
    catch (err) { for (const b of $('#pick').querySelectorAll('button')) b.disabled = false; return say($('#msg'), err.message, 'error'); }
  }
  await ask();
}

// Step 2: as whom, and yes or no; another account: back to 1
async function ask() {
  const me = await api('me');
  $('#as').replaceChildren(photo(me), who(me),
    h('button', { type: 'button', class: 'as-other', onclick: () => choose() }, t('connectOtherAccount')));
  show('ask');
  $('#go').focus();
}

function show(step) {
  $('#choose').hidden = step !== 'choose';
  $('#ask').hidden = step !== 'ask';
}

// Out of every account here at once: the others first, then the one in use; then signing in again, back here after (to 2)
$('#out-all').addEventListener('click', async () => {
  for (const b of document.querySelectorAll('#pick button, #out-all')) b.disabled = true;
  try {
    const { accounts } = await api('accounts');
    for (const a of accounts.filter((x) => !x.current)) await api('accounts/logout', { method: 'POST', body: { id: a.id } });
    await api('logout', { method: 'POST' });
  } catch { /* (whatever's left: the sign-in page says) */ }
  go(`/login?next=${encodeURIComponent(here)}`, true);
});

if (signed) await ask();
else await choose();
await reveal();
