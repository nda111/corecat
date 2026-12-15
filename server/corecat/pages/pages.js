import { liveStream } from './live.js';
// What the server's pages share: the language (English or Korean), the text in it, and calling the server's API.
import { STRINGS } from './strings.js';

const store = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

// the language: the one a hub passed for this sign-in (?lang=en|ko, on this page's address or on the page it goes
// back to after, `next`: /connect sends to /login with its whole address there), kept for the rest of this tab's
// visit (sessionStorage: the connect page after signing in, adding another account and back); else one set here
// before ('auto': the browser's), else the browser's. (Accounts have no language of their own (yet): the passed one
// simply stays for the visit.) A value not one of the pages' languages is ignored.
const LANGS = Object.keys(STRINGS);
const FLOW = 'corecat:flowLang';
function passedLang() {
  const params = new URLSearchParams(location.search);
  let l = params.get('lang');
  if (!l && params.get('next')) { try { l = new URL(params.get('next'), location.origin).searchParams.get('lang'); } catch { /* not an address */ } }
  return LANGS.includes(l) ? l : null;
}
function pickLang() {
  const passed = passedLang();
  try {
    if (passed) sessionStorage.setItem(FLOW, passed);
    const kept = passed || sessionStorage.getItem(FLOW);
    if (LANGS.includes(kept)) return kept;
  } catch { if (passed) return passed; } // (storage unavailable: this page at least)
  const set = store('corecat:lang');
  if (set && set !== 'auto' && LANGS.includes(set)) return set;
  for (const l of navigator.languages || [navigator.language]) {
    const hit = LANGS.find((x) => x.toLowerCase() === l.toLowerCase()) || LANGS.find((x) => x.split('-')[0] === l.split('-')[0]);
    if (hit) return hit;
  }
  return 'en';
}
export const lang = pickLang();
document.documentElement.lang = lang;
export function t(key, vars = {}) {
  const s = STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
}
for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
for (const el of document.querySelectorAll('[data-t-placeholder]')) el.placeholder = t(el.dataset.tPlaceholder);
for (const el of document.querySelectorAll('[data-t-title]')) { el.title = t(el.dataset.tTitle); el.setAttribute('aria-label', el.title); }

// (the look: look.js, before the first paint)

export const $ = (s, root = document) => root.querySelector(s);
export const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
};

// The API: JSON both ways; a failure is an Error carrying the status, its message in the page's language
const KNOWN = { 401: 'errWrong', 429: 'errMany' };
export async function api(path, { method = 'GET', body } = {}) {
  // (no answer at all: the server unreachable, or starting again; said so, not left silent)
  const r = await fetch(`/api/core/${path}`, {
    method, credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }).catch(() => { throw Object.assign(new Error(t('errOffline')), { status: 0 }); });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json().catch(() => null) : null;
  if (!r.ok) {
    const detail = data?.detail || r.statusText;
    const key = /turned off/.test(detail) ? 'errOff' : /closed/.test(detail) ? 'errClosed' : /invitation/.test(detail) ? 'errInvite'
      : /taken/.test(detail) ? 'errTaken' : /bad username|too short/.test(detail) ? 'errBad' : /last admin/.test(detail) ? 'errLastAdmin'
      : /current password/.test(detail) ? 'errCurrent' : /file there already/.test(detail) ? 'errDbExists' : /not a usable path/.test(detail) ? 'errDbPath'
      : /where it is/.test(detail) ? 'errDbSame' : /not an image/.test(detail) ? 'errPhoto' : /name is too long/.test(detail) ? 'errNameLong' : /wrong code/.test(detail) ? 'errCode' : /took too long/.test(detail) ? 'errTicket' : /server computer/.test(detail) ? 'dbOnlyHere' : /not open to this address/.test(detail) ? 'adminHereTitle' : /store_backup: a full path/.test(detail) ? 'storeBackupPath' : /store_backup: not the store/.test(detail) ? 'storeBackupInside' : /store_backup: a folder/.test(detail) ? 'storeBackupWrite' : /^store_move: a full path/.test(detail) ? 'storeBackupPath' : /^store_move: not where/.test(detail) ? 'storeMoveWhere' : /^store_move: an empty/.test(detail) ? 'storeMoveEmpty' : /^store_move: a folder the server/.test(detail) ? 'storeBackupWrite' : /^store_move: a move is/.test(detail) ? 'storeMoveBusy' : /^store_move: not enough room/.test(detail) ? 'diskSmallText' : /^store_move: the disk/.test(detail) || /storage disk is not connected/.test(detail) ? 'storeAway' : /^store_move: /.test(detail) ? 'storeMoveBad' : /only on the server computer/.test(detail) ? 'dbOnlyHere' : KNOWN[r.status];
    const err = new Error(key ? t(key, { why: String(detail).replace(/^store_move: /, '') }) : t('errGeneric', { detail }));
    err.status = r.status;
    err.data = data; // (more than a message: e.g. where to turn something on)
    throw err;
  }
  return data;
}

// a form's message line. A new message fades in. Where the line keeps its room (class 'keep'), that's all;
// elsewhere the line opens to its height as one comes and closes as it goes, what's below gliding with it.
const BOX = ['height', 'marginTop', 'marginBottom', 'paddingTop', 'paddingBottom'];
const box = (el) => { const cs = getComputedStyle(el); return Object.fromEntries(BOX.map((k) => [k, cs[k]])); };
const shut = Object.fromEntries(BOX.map((k) => [k, '0px']));
export function say(el, text, kind = '') {
  text = text || '';
  const keep = el.classList.contains('keep') ? ' keep' : '';
  const was = el.textContent;
  el.closing?.cancel();
  el.closing = null;
  if (was === text) { el.className = `msg ${kind}${keep}`; return; }
  const inRow = !!el.closest('.row');
  if (!keep && !inRow && was && !text) { // (closing: the old message shrinks away first)
    const from = box(el);
    el.style.overflow = 'hidden';
    const a = el.closing = el.animate([{ ...from, opacity: 1 }, { ...shut, opacity: 0 }], { duration: 220, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' });
    a.finished.then(() => { el.closing = null; el.textContent = ''; el.className = `msg ${kind}`; el.style.overflow = ''; a.cancel(); }, () => { el.style.overflow = ''; });
    return;
  }
  const from = was ? null : box(el);
  el.textContent = text;
  el.className = `msg ${kind}${keep}`;
  if (!text) return;
  if (!keep && !inRow && from) { // (opening)
    const to = box(el);
    el.style.overflow = 'hidden';
    el.animate([{ ...shut, opacity: 0 }, { ...to, opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.22, 1, .36, 1)' })
      .finished.finally(() => { el.style.overflow = ''; }).catch(() => {});
  } else el.animate([{ opacity: 0, transform: 'translateY(-3px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'ease-out' });
}

// A short note at the bottom (copied, saved): it rises in, and goes after a while or on a click, as the
// apps' toasts
export function toast(text) {
  let stack = document.getElementById('toast');
  if (!stack) { stack = h('div', { id: 'toast', 'aria-live': 'polite' }); document.body.append(stack); }
  const item = h('div', { class: 'toast-item', onclick: () => away(true) }, text);
  stack.append(item);
  item.animate([{ opacity: 0, transform: 'translateY(10px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.34, 1.2, .64, 1)' });
  const timer = setTimeout(() => away(false), 3000);
  let gone = false;
  function away(clicked) {
    if (gone) return;
    gone = true;
    clearTimeout(timer);
    item.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: clicked ? 'scale(.9)' : 'translateY(8px)' }],
      { duration: 170, easing: 'ease-in', fill: 'forwards' }).finished.then(() => {
      const before = new Map([...stack.children].map((el) => [el, el.getBoundingClientRect().top]));
      item.remove();
      for (const el of stack.children) {
        const dy = before.get(el) - el.getBoundingClientRect().top;
        if (Math.abs(dy) > .5) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.22, 1, .36, 1)' });
      }
    });
  }
}

// Change something that changes an element's width (its text, its shape), and let the width glide there
export function morph(el, change, duration = 280) {
  const from = el.getBoundingClientRect().width;
  change();
  const to = el.getBoundingClientRect().width;
  if (Math.abs(from - to) > .5) el.animate([{ width: `${from}px` }, { width: `${to}px` }], { duration, easing: 'cubic-bezier(.22, 1, .36, 1)' });
}

// An account's letter, where it has no photo: in a circle of its colour (picked at random as it was made: see db.PALETTE)
const HUES = { red: 25, orange: 55, yellow: 90, lime: 125, green: 150, teal: 185, sky: 225, blue: 262, purple: 300, pink: 350 };
export function tint(el, accent) {
  if (accent === 'orange' || accent === 'mono') { el.dataset.tint = accent; el.style.removeProperty('--hue'); }
  else { el.dataset.tint = 'hue'; el.style.setProperty('--hue', HUES[accent] ?? HUES.purple); }
  return el;
}

// Changed in place (elsewhere, say): the new rises in where the old was
export const freshen = (el) => el?.animate([{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.22, 1, .36, 1)' });

// Something in a row of them that comes and goes (a button, a tag): it grows from nothing, what's beside it making
// room, or shrinks away and is gone
export function appear(el, show) {
  if (show === !el.hidden) return Promise.resolve();
  el.getAnimations().forEach((a) => a.cancel());
  el.hidden = false;
  const cs = getComputedStyle(el), w = el.getBoundingClientRect().width;
  const sides = ['paddingLeft', 'paddingRight', 'marginLeft', 'marginRight', 'borderLeftWidth', 'borderRightWidth'];
  const full = { width: `${w}px`, opacity: 1, transform: 'none', ...Object.fromEntries(sides.map((k) => [k, cs[k]])) };
  const none = { width: '0px', opacity: 0, transform: 'scale(.85)', ...Object.fromEntries(sides.map((k) => [k, '0px'])) };
  Object.assign(el.style, { overflow: 'hidden', whiteSpace: 'nowrap' });
  const a = el.animate(show ? [none, full] : [full, none], show ? { duration: 300, easing: 'cubic-bezier(.22, 1, .36, 1)' } : { duration: 200, easing: 'ease-in' });
  const end = () => { Object.assign(el.style, { overflow: '', whiteSpace: '' }); if (!show && !a.cancelled) el.hidden = true; };
  a.oncancel = () => { a.cancelled = true; };
  return a.finished.then(end, end);
}

// The device, read from the browser's own description of itself: "Chrome on Windows"
export function deviceName(agent) {
  const browser = /Edg\//.test(agent) ? 'Edge' : /Whale\//.test(agent) ? 'Whale' : /OPR\//.test(agent) ? 'Opera' : /SamsungBrowser/.test(agent) ? 'Samsung Internet'
    : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : '';
  const os = /Windows/.test(agent) ? 'Windows' : /iPhone|iPad/.test(agent) ? 'iOS' : /Android/.test(agent) ? 'Android'
    : /Mac OS X|Macintosh/.test(agent) ? 'macOS' : /CrOS/.test(agent) ? 'ChromeOS' : /Linux/.test(agent) ? 'Linux' : '';
  return browser && os ? t('deviceOn', { browser, os }) : browser || os || t('unknownDevice');
}

// A record of the security record: what happened, said in words; a failure marked
export const eventLabel = (e) => t(`ev_${e.kind}`);
// (its detail, said in words where it's a known one: an unknown account, by 2FA, how many codes are left…)
export function eventDetail(e) {
  const [k, v] = (e.detail || '').split(':');
  const known = { unknown: 'evdUnknown', suspended: 'evdSuspended', '2fa': 'evd2fa', invite: 'evdInvite', admin: 'evdAdmin', user: 'evdUser', on: 'evdOn', off: 'evdOff', left: 'evdLeft', days: 'evdDays', n: 'evdHeld' };
  // (a sign-in tried with a username that's no account: which one)
  if (e.tried && !e.username) return t('evTried', { name: e.tried });
  return known[k] ? t(known[k], { n: v }) : (e.kind === 'settings_changed' || e.kind === 'db_moved' || e.kind === 'session_ended' || e.kind === 'server_updated' || e.kind === 'app_off' || e.kind === 'app_on' || e.kind.startsWith('backup_') ? e.detail : '');
}
export const eventBad = (e) => (e.result ? e.result !== 'ok' : ['login_fail', 'login_locked', 'login_refused', 'twofa_fail', 'password_wrong', 'rate_limited'].includes(e.kind));

// The record read as a story: the days apart (Today, Yesterday, then dates), each happening at its time of day; the
// same thing again and again (the same kind, account, address and browser, within ten minutes of the next) as one,
// with how many and over what time
const dayKey = (s) => { const d = new Date(s * 1000); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
export function dayLabel(s) {
  const k = dayKey(s), now = Date.now() / 1000;
  if (k === dayKey(now)) return t('dayToday');
  if (k === dayKey(now - 86400)) return t('dayYesterday');
  return new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(s * 1000));
}
export const clock = (s) => new Intl.DateTimeFormat(lang, { timeStyle: 'short' }).format(new Date(s * 1000));
export function groupEvents(list) {
  const out = [];
  for (const e of list) {
    const g = out[out.length - 1], same = g && g.kind === e.kind && g.user_id === e.user_id && g.tried === e.tried && g.ip === e.ip && g.agent === e.agent
      && g.detail === e.detail && g.actor === e.actor && dayKey(g.first) === dayKey(e.at) && g.first - e.at <= 600;
    if (same) { g.count++; g.first = e.at; g.ids.push(e.id); } else out.push({ ...e, count: 1, first: e.at, ids: [e.id] });
  }
  return out;
}
// (when: its time, or the times it ran from and to, newest last)
export const eventTime = (g) => (g.count > 1 && clock(g.first) !== clock(g.at) ? `${clock(g.first)}–${clock(g.at)}` : clock(g.at));
// (what, in words: the happening, its detail, how many times, by whom)
export function eventWords(g, { by = true, tried = true } = {}) {
  const d = !tried && g.tried && !g.username ? '' : eventDetail(g); // (the username tried said beside already, as whose)
  return [h('span', { class: 'ev-label' }, eventLabel(g)), g.count > 1 ? h('span', { class: 'ev-count' }, `×${g.count}`) : null,
    d ? h('span', { class: 'muted small' }, ` · ${d}`) : null, by && g.actor ? h('span', { class: 'muted small' }, ` · ${t('byAdmin', { name: g.by?.name || g.actor })}`) : null];
}
// (a mark for one that went wrong: failed, or held off)
export const eventMark = (g) => (g.result === 'bad' || g.result === 'warn' ? h('span', { class: `ev-mark ${g.result}`, 'aria-hidden': 'true' }, '!') : null);
// (rows with a day's heading before each new day: the rows made by `row`)
export function withDays(groups, row) {
  const out = [];
  let day = null;
  for (const g of groups) {
    const k = dayKey(g.at);
    if (k !== day) { day = k; out.push(h('div', { class: 'ev-day', 'data-key': `day-${k}` }, dayLabel(g.at))); }
    out.push(row(g));
  }
  return out;
}

export const date = (s) => s ? new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(s * 1000)) : t('never');
export const bytes = (n) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : n < 1099511627776 ? `${(n / 1073741824).toFixed(2)} GB` : `${(n / 1099511627776).toFixed(2)} TB`;

// Every password field gets a button to show what's typed, or hide it again: all the page's fields at once (a
// password and its repeat go together). The eye shows how it is now: slashed while hidden, plain once shown.
const EYE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M4 4l16 16"/></svg>';
export function passwordToggles(root = document) {
  const fields = [...root.querySelectorAll('input[type=password]')];
  const buttons = fields.map((input) => {
    const wrap = h('span', { class: 'pw' });
    // (a field sized in its row, as on the admin page: its wrapper takes the size)
    if (input.style.cssText) { wrap.style.cssText = input.style.cssText; input.style.cssText = ''; }
    input.replaceWith(wrap);
    // (out of the Tab order: Tab goes from a password field on to the next field, its repeat)
    const b = h('button', { type: 'button', class: 'pw-eye', tabindex: '-1', 'aria-pressed': 'false', title: t('showPassword'), 'aria-label': t('showPassword') });
    b.innerHTML = EYE;
    wrap.append(input, b);
    return b;
  });
  let shown = false;
  for (const b of buttons) b.addEventListener('click', () => {
    shown = !shown;
    // (the text turns from dots to letters, or back, fading through and drawing together)
    for (const input of fields) {
      input.type = shown ? 'text' : 'password';
      if (input.value) input.animate([{ color: 'transparent', letterSpacing: shown ? '.12em' : '-.08em' }, { color: getComputedStyle(input).color, letterSpacing: 'normal' }],
        { duration: 240, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    }
    for (const x of buttons) {
      x.classList.toggle('shown', shown);
      x.setAttribute('aria-pressed', String(shown));
      x.title = x.ariaLabel = t(shown ? 'hidePassword' : 'showPassword');
      x.firstChild.animate([{ transform: 'scale(.8)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(.34, 1.56, .64, 1)' });
    }
  });
}
passwordToggles();

// Going elsewhere. To another of the server's pages: this one fades out first, then goes (the browser fades them as well: see
// pages.css). To another address (back to a hub, an app): the loading circle over it at once, and it goes at once, the hub's page
// showing the same first thing (not faded out first: that left an empty page for as long as the next one took). `replace`: in
// place of this page in the history.
export function go(url, replace = false) {
  const wrap = document.querySelector('.wrap');
  const nav = () => { if (replace) location.replace(url); else location.assign(url) };
  if (new URL(url, location.href).origin !== location.origin) { leaving(); return nav(); }
  if (!wrap) return nav();
  wrap.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-8px)' }], { duration: 200, easing: 'ease-in', fill: 'forwards' })
    .finished.then(nav, nav);
}
/** The loading circle over the whole page (going to another address; @corecat/ui's lib/leaving.ts, the same markup) */
export function leaving() {
  if (document.querySelector('.corecat-loading-leaving')) return;
  const el = document.createElement('div');
  el.className = 'corecat-loading-leaving';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-label', t('loading'));
  el.innerHTML = '<span class="corecat-loading-mark" aria-hidden="true"><svg viewBox="0 0 24 24" class="corecat-circle"><circle cx="12" cy="12" r="11"></circle><path d="M12 1a11 11 0 0 1 11 11"></path></svg><i class="corecat-loading-logo"></i></span>';
  document.body.append(el);
}
// (back here, the browser may show the page as it was left: faded)
// Back or forward to a page the browser kept as it was: it rises in again, as when it first came (not faded, as
// it was left)
addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  document.querySelector('.corecat-loading-leaving')?.remove();
  for (const a of document.querySelector('.wrap')?.getAnimations() || []) a.cancel();
  [...document.querySelectorAll('.wrap > *')].forEach((el, i) => el.animate(
    [{ opacity: 0, transform: 'translateY(10px) scale(.99)' }, { opacity: 1, transform: 'none' }],
    { duration: 420, delay: Math.min(i, 5) * 50, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' }));
});

// The page shows (rising in) only once what it shows is there: its data (each page's script calls this when it
// has it) and its fonts. The web fonts' stylesheet comes without holding the page up, so it's waited for first,
// then the fonts it brings: else they'd swap in mid-way, the text jumping. Not more than `cap` ms, though.
export async function reveal(cap = 600) {
  const link = document.querySelector('link[href*="fonts/fonts.css"]');
  // (only if it isn't there yet: its load came and went before this ran, most often, and waiting for it again held every page back
  // the whole `cap`, an empty page first)
  const sheet = link && !link.sheet ? new Promise((r) => { link.addEventListener('load', r, { once: true }); link.addEventListener('error', r, { once: true }); }) : null;
  await Promise.race([(async () => { await sheet; await document.fonts.ready; })(), new Promise((r) => setTimeout(r, cap))]);
  // (reloaded, but onto something else than it showed (the sign-in, now a notice: disconnected, say): it rises in
  // all the same, as coming to it)
  const showing = `${location.pathname}|${document.querySelector('.notice h1')?.textContent || ''}`;
  let was = null;
  try { was = sessionStorage.getItem('corecat:showing'); sessionStorage.setItem('corecat:showing', showing); } catch { /* storage unavailable */ }
  // (and a notice always: it rises in, reloaded or not)
  if (was !== showing || document.querySelector('.notice')) document.documentElement.classList.remove('reloaded');
  document.body.removeAttribute('data-checking');
}
if (document.body.hasAttribute('data-auto-reveal')) reveal(); // (a page with nothing to fetch)

// A round (i) beside a heading: under the pointer, what it explains shows; a click or a tap opens it too (for
// touch, which has no pointer to rest), again or anywhere else, or Esc, closes it
document.addEventListener('click', (e) => {
  const dot = e.target.closest?.('.info-dot');
  for (const d of document.querySelectorAll('.info-dot.open')) if (d !== dot) d.classList.remove('open');
  if (dot && !e.target.closest('.info-tip')) dot.classList.toggle('open');
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') for (const d of document.querySelectorAll('.info-dot.open')) d.classList.remove('open');
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('info-dot')) { e.preventDefault(); e.target.classList.toggle('open'); }
});

// ---------- the apps' feel ----------

// Scrolling with give at the ends and a slim scrollbar, as in the apps (scroll-feel.js, from @corecat/ui's)
import('/_server/scroll-feel.js').then(({ scrollFeel }) => scrollFeel(document.documentElement, { inner: true })).catch(() => {});

// A dialog in place of the browser's confirm(): resolves true (OK) or false. `input`: a phrase to type first
// (OK waits for it). It springs in and fades out.
export function modal({ title, text = '', ok, danger = false, input = null, password = false }) {
  return new Promise((done) => {
    // (`input`: a phrase to type out first; `password`: the password too, which it then resolves with, or null)
    const phrase = input ? h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: input }) : null;
    const pass = password ? h('input', { type: 'password', autocomplete: 'current-password', placeholder: t('currentPassword') }) : null;
    const go = h('button', { type: 'submit', class: `btn ${danger ? 'danger' : 'primary'}`, disabled: !!(input || password) }, ok);
    const form = h('form', { method: 'dialog' }, h('h2', {}, title), text ? h('p', {}, text) : null, phrase, pass,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: () => close(false) }, t('cancel')), go));
    const dlg = h('dialog', { class: 'modal' }, form);
    const ready = () => { go.disabled = (phrase && phrase.value.trim() !== input) || (pass && !pass.value); };
    // (a letter typed in small where the phrase has it capital comes out capital: "2fa" → "2FA")
    phrase?.addEventListener('input', () => {
      const v = phrase.value, at = phrase.selectionStart;
      const fixed = [...v].map((c, i) => (input[i] && c !== input[i] && c.toUpperCase() === input[i] ? input[i] : c)).join('');
      if (fixed !== v) { phrase.value = fixed; phrase.setSelectionRange(at, at); }
    });
    for (const f of [phrase, pass]) f?.addEventListener('input', ready);
    form.addEventListener('submit', (e) => { e.preventDefault(); if (!go.disabled) close(true); });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(false); });
    let closing = false;
    function close(yes) {
      if (closing) return;
      closing = true;
      dlg.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.97)' }], { duration: 140, easing: 'ease-in' })
        .finished.then(() => { dlg.remove(); done(password ? (yes ? pass.value : null) : yes); });
    }
    document.body.append(dlg);
    dlg.showModal();
    dlg.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.34, 1.4, .64, 1)' });
    (phrase || pass || go).focus();
  });
}

// A number that changes by a step rolls, as corecat's RollingNumber (an odometer's way): a bigger one comes up from
// below, pushing the last one up and out; a smaller one down from above. Still when the system asks for less motion. (Typed numbers don't roll.)
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ROLL = { duration: 260, easing: 'cubic-bezier(.22, 1, .36, 1)' };
const isNum = (v) => v !== '' && v != null && Number.isFinite(+v);
function rollIn(box, from, to, way, cls = '') {
  const old = h('span', { class: cls.split(' ')[0] || '' }, String(from)), now = h('span', { class: cls.split(' ')[1] || '' }, String(to));
  box.replaceChildren(old, now);
  const off = way >= 0 ? '-100%' : '100%', on = way >= 0 ? '100%' : '-100%';
  old.animate([{ transform: 'none', opacity: 1 }, { transform: `translateY(${off})`, opacity: 0 }], { ...ROLL, fill: 'forwards' });
  return now.animate([{ transform: `translateY(${on})`, opacity: 0 }, { transform: 'none', opacity: 1 }], ROLL).finished.catch(() => {});
}
// A number shown as text (a count, the pages' total): set, rolling from the one it was
export function rollText(el, to) {
  const from = el.dataset.n ?? el.textContent;
  to = String(to);
  if (from === to) return;
  el.dataset.n = to;
  if (still() || !el.isConnected || !isNum(from) || !isNum(to)) { el.textContent = to; return; }
  el.classList.add('roll');
  el.setAttribute('aria-label', to);
  rollIn(el, from, to, Math.sign(+to - +from)).then(() => { if (el.dataset.n === to) { el.classList.remove('roll'); el.removeAttribute('aria-label'); el.textContent = to; } });
}
// A field whose value was just stepped (from `from`): its text rolls in, over the field's own (hidden meanwhile). Its
// parent holds it (position: relative). `shown`: the text for a value (the stepper's "Off" for 0)
export function rollInput(input, from, shown = (v) => [v, '']) {
  const to = input.value;
  if (from === to || still() || !isNum(from) || !isNum(to)) return;
  let over = input._roll;
  if (!over) over = input._roll = h('span', { class: 'roll-over', 'aria-hidden': 'true' });
  const cs = getComputedStyle(input);
  Object.assign(over.style, { left: `${input.offsetLeft}px`, top: `${input.offsetTop}px`, width: `${input.offsetWidth}px`, height: `${input.offsetHeight}px`,
    padding: cs.padding, font: cs.font, justifyItems: { center: 'center', right: 'end', end: 'end' }[cs.textAlign] || 'start' });
  input.after(over);
  input.parentElement.classList.add('rolling');
  const [a, ac] = shown(from), [b, bc] = shown(to);
  const turn = (input._turn = (input._turn || 0) + 1);
  rollIn(over, a, b, Math.sign(+to - +from), `${ac} ${bc}`);
  setTimeout(() => { if (input._turn === turn) { input.parentElement.classList.remove('rolling'); over.remove(); } }, 400);
}
// A record's page field (‹ the page / pages ›): shows `page`, rolling when it stepped (by ‹ ›, or ↑↓ in it); a number
// being typed in it is left alone
export function pageField(input, page, pages) {
  const was = input.value;
  if (document.activeElement !== input || was === input.dataset.page) {
    input.value = page;
    rollInput(input, was);
  }
  input.dataset.page = String(page);
  input.setAttribute('aria-valuenow', page);
  input.setAttribute('aria-valuemin', 1);
  input.setAttribute('aria-valuemax', pages);
}
const chevron = (d) => `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

// A number field, as corecat's NumberInput (look "arrows"): typed, or stepped by its up and down arrows (held: on and
// on) or the keys (↑↓, Page Up and Down: by 10); stepped, it rolls (see rollInput), typed it doesn't. Changes are
// announced as a 'change' (once a burst of steps settles; typed: on leaving the field, kept within its min and max).
// `zero`: what 0 means, said in its place (as the apps' "Off").
// (`delay`: how long after the last step it's saved; `pending()`: a step not saved yet)
export function stepper(input, { zero = null, delay = 400 } = {}) {
  const wrap = h('div', { class: 'stepper' });
  input.replaceWith(wrap);
  // (a text field, as NumberInput's: the browser's own number field steps by itself, without the roll)
  input.type = 'text';
  input.inputMode = 'numeric';
  input.setAttribute('role', 'spinbutton');
  input.autocomplete = 'off';
  // (named by the label it's in, as before)
  const zeroLabel = zero ? h('span', { class: 'step-zero' }, zero) : null;
  const lo = () => (input.min !== '' ? +input.min : -Infinity), hi = () => (input.max !== '' ? +input.max : Infinity);
  const fit = (v) => Math.max(lo(), Math.min(hi(), Math.round(v)));
  let timer = null, good = input.value;
  const changed = () => { clearTimeout(timer); timer = setTimeout(() => { timer = null; input.dispatchEvent(new Event('change', { bubbles: true })); }, delay); };
  const sync = () => {
    const v = +input.value, known = isNum(input.value);
    if (known) good = input.value;
    down.disabled = known && v <= lo();
    up.disabled = known && v >= hi();
    if (known) input.setAttribute('aria-valuenow', v); else input.removeAttribute('aria-valuenow');
    if (Number.isFinite(lo())) input.setAttribute('aria-valuemin', lo());
    if (Number.isFinite(hi())) input.setAttribute('aria-valuemax', hi());
    if (zero) wrap.classList.toggle('zero', known && v === 0);
  };
  const shown = (v) => (zero && +v === 0 && document.activeElement !== input ? [zero, 'muted'] : [v, '']);
  const step = (k) => {
    const before = input.value;
    const next = String(fit((isNum(before) ? +before : Math.max(0, lo())) + k));
    if (next === before) return false;
    input.value = next;
    sync();
    rollInput(input, before, shown);
    changed();
    return true;
  };
  let hold = null;
  const stop = () => clearTimeout(hold);
  const button = (k, path) => {
    const b = h('button', { type: 'button', class: 'step-btn', tabindex: '-1', 'aria-hidden': 'true' });
    b.innerHTML = chevron(path);
    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      stop();
      if (!step(k)) return;
      const again = (wait) => { hold = setTimeout(() => { if (step(k)) again(60); }, wait); };
      again(400);
      window.addEventListener('pointerup', stop, { once: true });
      window.addEventListener('pointercancel', stop, { once: true });
    });
    return b;
  };
  const up = button(1, 'M6 15l6-6 6 6'), down = button(-1, 'M6 9l6 6 6-6');
  input.addEventListener('keydown', (e) => {
    const k = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (k) { e.preventDefault(); step(k); }
  });
  // (typed: digits only; left (or Enter): within its min and max, or back to the last good one when it isn't a number)
  input.addEventListener('input', () => {
    const clean = input.value.replace(lo() >= 0 ? /[^\d]/g : /[^\d-]/g, '');
    if (clean !== input.value) input.value = clean;
    sync();
  });
  input.addEventListener('change', (e) => {
    if (timer) return; // (ours, a burst of steps settling: already within)
    const fixed = isNum(input.value) ? String(fit(+input.value)) : good;
    if (fixed !== input.value) { input.value = fixed; sync(); }
  }, true);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === input) input.blur(); });
  wrap.append(input, ...(zeroLabel ? [zeroLabel] : []), h('span', { class: 'step-arrows' }, up, down));
  sync();
  return { sync, pending: () => timer != null };
}

// Open or close a part of the page in place: its height glides, it fades in or out (what's below glides with it)
export function fold(el, open) {
  if (open === !el.hidden) return Promise.resolve();
  el.getAnimations().forEach((a) => a.cancel());
  el.hidden = false;
  const h = el.offsetHeight;
  el.style.overflow = 'hidden';
  const frames = [{ height: '0px', opacity: 0, marginTop: '0px' }, { height: `${h}px`, opacity: 1 }];
  const a = el.animate(open ? frames : frames.reverse(), { duration: open ? 300 : 220, easing: open ? 'cubic-bezier(.22, 1, .36, 1)' : 'cubic-bezier(.4, 0, .2, 1)' });
  return a.finished.then(() => { el.style.overflow = ''; if (!open) el.hidden = true; }, () => { el.style.overflow = ''; });
}

// Rows that come, go and move glide (FLIP): `change` rebuilds `list`'s children; the ones there before move from
// where they were, new ones grow in; the box they're in grows or shrinks to fit, rather than jumping
export async function flip(list, change) {
  const keyed = (el) => el.dataset.key;
  const before = new Map([...list.children].map((el) => [keyed(el), el.getBoundingClientRect()]));
  const card = list.closest('.card'), from = card?.offsetHeight;
  await change();
  if (!before.size) return; // (the first rows, as the page loads: they come with it, not one by one after)
  const to = card?.offsetHeight;
  if (card && Math.abs(from - to) > .5) {
    card.style.overflow = 'clip';
    card.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 300, easing: 'cubic-bezier(.22, 1, .36, 1)' })
      .finished.finally(() => { card.style.overflow = ''; }).catch(() => {});
  }
  for (const el of list.children) {
    const was = before.get(keyed(el));
    if (!was) { el.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.22, 1, .36, 1)' }); continue; }
    const now = el.getBoundingClientRect(), dy = was.top - now.top;
    if (Math.abs(dy) > .5) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  }
}

// Another page of a list (`dir`: 1 on, -1 back): each row's place turns over in place, within it: what was there
// goes up (going back, down) and out as the new comes in from below (above). Rows more than before come the same way
// in their places; rows fewer go the same way out of theirs, as the list closes up.
export function turnRows(list, rows, dir) {
  const olds = [...list.children].map((el) => ({ el, top: el.offsetTop, height: el.offsetHeight }));
  const fromH = list.offsetHeight;
  list.replaceChildren(...rows);
  const timing = { duration: 340, easing: 'cubic-bezier(.22, 1, .36, 1)' };
  // (the list as tall as it'll be, measured before anything moves: it glides there at the same pace, the box around it
  // with it, rows more or fewer, taller or shorter)
  const toH = list.offsetHeight;
  if (Math.abs(fromH - toH) > .5) {
    list.style.overflow = 'clip';
    list.animate([{ height: `${fromH}px` }, { height: `${toH}px` }], timing).finished.finally(() => { list.style.overflow = ''; }).catch(() => {});
  }
  const out = (g, by) => g.animate([{ transform: 'none', opacity: 1 }, { transform: `translateY(${-dir * by}px)`, opacity: 0 }], { ...timing, fill: 'forwards' })
    .finished.then(() => g.remove(), () => g.remove());
  const ghost = (o, style) => { Object.assign(o.el.style, { position: 'absolute', left: '0', right: '0', margin: '0', pointerEvents: 'none', ...style }); return o.el; };
  rows.forEach((row, i) => {
    const o = olds[i], to = row.offsetHeight, from = o ? o.height : to, by = Math.max(from, to), kids = [...row.children];
    row.style.position = 'relative';
    row.style.overflow = 'clip';
    // (taller or shorter now, a line more say: the row grows or shrinks to it at the same pace, its line under it
    // gliding down or up with it: still the same row, turning over)
    const anims = [];
    if (o && Math.abs(from - to) > .5) anims.push(row.animate([{ height: `${from}px` }, { height: `${to}px` }], timing).finished);
    if (o) { const g = ghost(o, { top: '0', height: `${from}px`, borderBottomColor: 'transparent' }); row.append(g); out(g, by); }
    for (const k of kids.length ? kids : [row]) anims.push(k.animate([{ transform: `translateY(${dir * by}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], timing).finished);
    Promise.allSettled(anims).then(() => { row.style.position = ''; row.style.overflow = ''; });
  });
  for (const o of olds.slice(rows.length)) {
    const g = ghost(o, { top: `${o.top}px`, height: `${o.height}px`, overflow: 'clip' });
    list.append(g);
    [...g.children].forEach((k) => k.animate([{ transform: 'none', opacity: 1 }, { transform: `translateY(${-dir * o.height}px)`, opacity: 0 }], { ...timing, fill: 'forwards' }));
    g.animate([{ opacity: 1 }, { opacity: 1 }], timing).finished.then(() => g.remove(), () => g.remove());
  }
}

// A random password, easy to read out (no 0/O, 1/l/I)
export function randomPassword(n = 14) {
  const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return [...crypto.getRandomValues(new Uint32Array(n))].map((x) => abc[x % abc.length]).join('');
}

// Live: the server says at once when what the page shows has changed (see /api/core/live; one stream shared by all
// of the server's pages open: live.js). `on`: { kind: fn }, each run a moment later (what this page did itself has
// come back by then), one at a time, again after if more came meanwhile, and not while something on the page is
// still moving. (Re)connected: all of them, for what was missed. Signed out meanwhile (here or elsewhere): `gone`.
export function live(on, gone = () => location.replace('/login')) {
  let left = false;
  const leave = () => { if (left) return; left = true; stream.stop(); gone(); };
  const runner = (fn) => {
    let timer = null, busy = false, again = false;
    const go = async () => {
      if (busy) { again = true; return; }
      if (document.getAnimations().some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)) { timer = setTimeout(go, 300); return; }
      busy = true;
      try { await fn(); } catch (e) { if (e?.status === 401) { leave(); return; } /* (else: next time) */ }
      busy = false;
      if (again) { again = false; soon(); }
    };
    const soon = () => { clearTimeout(timer); timer = setTimeout(go, 250); };
    return soon;
  };
  const fns = Object.fromEntries(Object.entries(on).map(([k, fn]) => [k, runner(fn)]));
  const stream = liveStream((kind) => {
    if (kind === 'gone') return leave();
    // (not just as the page opens, having just asked for everything itself)
    if (kind === 'open') { if (performance.now() > 3000) Object.values(fns).forEach((f) => f()); return; }
    fns[kind]?.();
  });
  // (not held in the back/forward cache: again on coming back, catching up)
  addEventListener('pagehide', (e) => { if (e.persisted) stream.stop(); });
  addEventListener('pageshow', (e) => { if (e.persisted) { stream.start(); Object.values(fns).forEach((f) => f()); } });
}
