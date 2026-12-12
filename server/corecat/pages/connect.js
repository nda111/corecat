// A hub asking to use this server (see routes/connect.py), in two steps:
//   1. which account, when accounts are signed in here already (as tabcat's list of them): one picked becomes the one in use
//      (accounts/switch); another can be signed in from here (the sign-in page, back here after), or every one signed out of.
//   2. connect this server as that account: yes (a code for the hub, and back to it with it) or no (back to it, saying so).
// Signed in just now to connect (none here before, or another added from step 1: the sign-in page says so, ?signed=1),
// that account is meant: straight to 2.
import { $, api, go, h, leaving, say, t, tint, reveal } from './pages.js';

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
// (the title and the line under it, as each step has them)
// (the server's name in them its own span: in both steps, it moves from the one place to the other as they change)
const named = (key) => {
  const [a, b] = t(key, { server: '\u0001' }).split('\u0001');
  return b === undefined ? [a] : [a, h('span', { class: 'srv' }, server), b];
};
const HEADS = { choose: () => [named('connectChoose'), named('connectChooseFor')], ask: () => [named('connectTitle'), [location.host]] };
$('#no-where').textContent = t('connectNoWhere', { hub });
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
  await show('choose', $('#as')); // (the row in use takes the focus once it's there: carried, it can't till then)
  if (shown && !$('#choose').hidden) $('#pick .pick-row[aria-pressed="true"]')?.focus();
}
async function pick(a) {
  fromAsk = false;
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
  $('#as').replaceChildren(photo(me), who(me));
  show('ask', $(`#pick .pick-row[data-id="${CSS.escape(String(me.id))}"]`));
  $('#go').focus();
}
// Another account: back to 1. Esc on 1: come from 2 so, back to 2 as it was (the account in use carried back as it came); come
// straight from an app's page (its account switch), back to that page, the loading
// circle over this one as it goes (the browser shows the app as it was left). Come from the hub: nothing (Cancel is there for that).
let fromAsk = false;
$('#other').addEventListener('click', () => { fromAsk = true; choose(); });
// (the app's account switch says so, from=app (client/src/hub reconnect): not the referrer, which the sign-in's redirect drops)
const fromApp = params.get('from') === 'app' && history.length > 1;
let leavingBack = false;
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented || $('#choose').hidden || leavingBack) return;
  if ($('#pick button:disabled.pick-row')) return; // (an account being picked: that goes on to 2 by itself)
  if (fromAsk) { e.preventDefault(); fromAsk = false; ask(); return; }
  if (!fromApp) return;
  e.preventDefault();
  leavingBack = true;
  leaving();
  history.back();
  // (still here a while after: there was nothing to go back to; the circle away again)
  setTimeout(() => { document.querySelector('.corecat-loading-leaving')?.remove(); leavingBack = false; }, 3000);
});

// From one step to the other: the box's height glides from the one's to the other's while the old step fades out, then the
// new one fades in, in the same place (the old laid over it until gone). What both steps have moves from where it is in the
// one to where it is in the other, its look changing on the way (two copies drawn over the box meanwhile, one fading into
// the other): the account picked (step 1's row, step 2's box), and the server's name (in the line under step 1's title,
// in step 2's title). The rest of the title and the line under it cross-fade in place: the old fading out as the new fade in, at once.
// Every place is measured before anything moves, so what's carried lands exactly where the real one is.
// The box's top stays put as it changes size (the page lays it out in the middle: from then on from the top, where it is;
// the window resized, in the middle again). Before the page has come up, or with less motion asked for: at once.
// Over (or cut short by the next): what it gives.
const GLIDE = 'cubic-bezier(.22, 1, .36, 1)';
const MOVE = { duration: 340, easing: GLIDE, fill: 'forwards' };
const XFADE = { duration: 280, easing: 'ease-in-out', fill: 'both' };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const HEADERS = () => [$('#title'), $('#where')];
let shown = false, swapping = null;
function show(step, carried = null) {
  const now = $(`#${step}`), was = $(step === 'choose' ? '#ask' : '#choose');
  swapping?.();
  const moving = shown && !was.hidden && now.hidden;
  if (moving) pin();
  const heads = HEADS[step]();
  if (!moving || calm.matches) {
    HEADERS().forEach((el, i) => el.replaceChildren(...heads[i]));
    was.hidden = true; now.hidden = false;
    return Promise.resolve();
  }
  const card = $('#form');
  card.style.position = 'relative';
  const c0 = card.getBoundingClientRect();
  const at = (el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left - c0.left - card.clientLeft, top: r.top - c0.top - card.clientTop, width: r.width, height: r.height };
  };
  // (where things are now)
  const from = card.offsetHeight;
  const boxFrom = carried && was.contains(carried) ? at(carried) : null;
  const srvWas = $('#title .srv, #where .srv'), srvFrom = srvWas && at(srvWas), srvGhost = srvWas && textCopy(srvWas, srvFrom);
  // (then the new: the titles' old words and new stacked in place; the old step out of the flow, over the new)
  const stacks = HEADERS().map((el, i) => {
    const old = h('span', { 'aria-hidden': 'true' }, ...el.childNodes), fresh = h('span', {}, ...heads[i]);
    el.replaceChildren(h('span', { class: 'xfade' }, fresh, old));
    return { el, old, fresh };
  });
  Object.assign(was.style, { position: 'absolute', left: `${was.offsetLeft}px`, top: `${was.offsetTop}px`, width: `${was.offsetWidth}px`, pointerEvents: 'none' });
  was.inert = true;
  now.hidden = false;
  // (where things will be: measured before anything moves)
  const to = card.offsetHeight;
  const target = step === 'ask' ? $('#as') : $('#pick .pick-row[aria-pressed="true"]');
  const boxTo = boxFrom && target ? at(target) : null;
  const srvNow = stacks.map((x) => x.fresh.querySelector('.srv')).find(Boolean), srvTo = srvNow && at(srvNow);
  card.style.overflow = 'hidden';
  const out = { duration: 130, easing: 'ease-in', fill: 'forwards' }, into = { duration: 240, delay: 120, easing: 'ease-out', fill: 'backwards' };
  const anims = [
    card.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 340, easing: GLIDE }),
    was.animate([{ opacity: 1 }, { opacity: 0 }], out),
    now.animate([{ opacity: 0 }, { opacity: 1 }], into),
    // (the title's words: both at once, the same time and pace, in the same place)
    ...stacks.flatMap(({ old, fresh }) => [old.animate([{ opacity: 1 }, { opacity: 0 }], XFADE), fresh.animate([{ opacity: 0 }, { opacity: 1 }], XFADE)]),
  ];
  const ghosts = [], hid = [];
  const hide = (...els) => els.forEach((el) => { el.style.visibility = 'hidden'; hid.push(el); });
  // the account: a copy of each look, both going from the one box to the other, the one fading into the other
  if (boxFrom && boxTo) {
    const px = (r) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    for (const [el, a, b] of [[carried, 1, 0], [target, 0, 1]]) {
      const g = el.cloneNode(true);
      g.removeAttribute('id'); g.inert = true; g.setAttribute('aria-hidden', 'true');
      Object.assign(g.style, { position: 'absolute', margin: '0', boxSizing: 'border-box', pointerEvents: 'none', ...px(boxFrom) });
      card.append(g); ghosts.push(g);
      anims.push(g.animate([{ ...px(boxFrom), opacity: a }, { offset: .35, opacity: (a + b) / 2 }, { ...px(boxTo), opacity: b }], MOVE));
    }
    hide(carried, target);
  }
  // the server's name: its old look and its new, moved and grown (or shrunk) from the one place to the other
  if (srvFrom && srvTo) {
    const k = parseFloat(getComputedStyle(srvNow).fontSize) / parseFloat(getComputedStyle(srvWas).fontSize);
    const dx = srvTo.left + srvTo.width / 2 - (srvFrom.left + srvFrom.width / 2), dy = srvTo.top + srvTo.height / 2 - (srvFrom.top + srvFrom.height / 2);
    const fresh = textCopy(srvNow, srvTo);
    card.append(srvGhost, fresh); ghosts.push(srvGhost, fresh);
    anims.push(
      srvGhost.animate([{ transform: 'none', opacity: 1 }, { offset: .45, opacity: 0 }, { transform: `translate(${dx}px, ${dy}px) scale(${k})`, opacity: 0 }], MOVE),
      fresh.animate([{ transform: `translate(${-dx}px, ${-dy}px) scale(${1 / k})`, opacity: 0 }, { offset: .25, opacity: 0 }, { offset: .6, opacity: 1 }, { transform: 'none', opacity: 1 }], MOVE));
    hide(srvWas, srvNow);
  }
  let ended;
  const over = new Promise((r) => { ended = r; });
  const done = () => {
    if (swapping !== done) return;
    swapping = null;
    ended();
    anims.forEach((a) => a.cancel());
    ghosts.forEach((g) => g.remove());
    hid.forEach((el) => { el.style.visibility = ''; });
    stacks.forEach(({ el, fresh }) => el.replaceChildren(...fresh.childNodes));
    card.style.overflow = card.style.position = '';
    was.hidden = true; was.inert = false;
    for (const k of ['position', 'left', 'top', 'width', 'pointerEvents']) was.style[k] = '';
  };
  swapping = done;
  Promise.all(anims.map((a) => a.finished)).then(done, () => {});
  return over;
}
// (a piece of text drawn over the box where it is, in its own look: to be moved)
function textCopy(el, r) {
  const cs = getComputedStyle(el);
  const g = h('span', { 'aria-hidden': 'true' }, el.textContent);
  Object.assign(g.style, { position: 'absolute', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: '0',
    whiteSpace: 'pre', fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, lineHeight: `${r.height}px`, letterSpacing: cs.letterSpacing,
    color: cs.color, pointerEvents: 'none', transformOrigin: 'center' });
  return g;
}
let pinned = false;
function pin() {
  if (pinned) return;
  const wrap = $('.wrap'), brand = $('.brand'), top = brand.getBoundingClientRect().top;
  wrap.style.justifyContent = 'flex-start';
  wrap.style.paddingTop = `${brand.offsetTop - wrap.offsetTop}px`;
  wrap.style.paddingTop = `${brand.offsetTop - wrap.offsetTop + top - brand.getBoundingClientRect().top}px`;
  pinned = true;
}
addEventListener('resize', () => {
  if (!pinned) return;
  const wrap = $('.wrap');
  wrap.style.justifyContent = wrap.style.paddingTop = '';
  pinned = false;
});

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
shown = true;
