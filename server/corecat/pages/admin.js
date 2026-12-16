// The admin page: users, sign-up and invitations, security, the server and its apps
import { pageField, rollInput, rollText, turnRows, appear, freshen, live, tint, $, api, bytes, date, deviceName, eventBad, eventDetail, eventLabel, eventMark, eventTime, eventWords, groupEvents, withDays, flip, fold, h, modal, randomPassword, reveal as showPage, say, stepper, t, toast } from './pages.js';

const me = await api('me');
const newPasswords = new Map(); // (a user's new password, shown in place of its button until the page loads again)
const SPRING = 'cubic-bezier(.34, 1.4, .64, 1)', GLIDE = 'cubic-bezier(.22, 1, .36, 1)';

// Something leaves: it fades and slides aside, then the list is drawn again (the rest glide up: see flip)
const leave = (el) => el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(14px)' }],
  { duration: 200, easing: 'ease-in', fill: 'forwards' }).finished;

// ---------- users ----------
// Each row is drawn anew when anything changes; what changed in it (the role, suspended, a new password) moves
// from how it was, kept here by user
const was = new Map();
let adminCount = 0;
let shownUsers = '';
// (the names' column: as wide as its widest row on one line, last seen just after it, the room left over after that; short of
// room, it gives way, and a long name or username goes on under itself: nothing cut)
function fitNames() {
  let full = 0;
  $('#users').classList.add('measuring');
  for (const line of $('#users').querySelectorAll('.user-line')) {
    const margins = (el) => { const cs = getComputedStyle(el); return parseFloat(cs.marginLeft) + parseFloat(cs.marginRight); };
    const gap = parseFloat(getComputedStyle(line.querySelector('.who')).columnGap) || 0;
    full = Math.max(full, [...line.querySelectorAll('.who > *, :scope > .tag:not(.ghost)')].reduce((a, el) => a + el.getBoundingClientRect().width + margins(el) + (el.matches('.tag') ? 10 : gap), 0));
  }
  $('#users').classList.remove('measuring');
  // (the cell's own sides too: its width counts them)
  const td = $('#users td.user'), cs = td && getComputedStyle(td), pad = cs ? parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) : 0;
  $('#users').style.setProperty('--names', `${Math.min(180, Math.ceil(full + pad) + 4)}px`);
  $('#users').style.setProperty('--names-full', `${Math.ceil(full + pad) + 4}px`);
}
addEventListener('resize', () => fitNames());
async function users() {
  // (you first, then the other admins, then everyone else, each as they were made)
  const rank = (u) => (u.id === me.id ? 0 : u.admin ? 1 : 2);
  const list = (await api('admin/users')).users.sort((a, b) => rank(a) - rank(b));
  adminCount = list.filter((u) => u.admin).length;
  // (the same as shown: nothing redrawn. Told twice of one change, a redraw would cut short what's moving)
  const seen = JSON.stringify([list, [...newPasswords]]);
  if (seen === shownUsers) return;
  shownUsers = seen;
  // (gone since, another admin's doing say: they fade aside first, the rest gliding up after)
  const ids = new Set(list.flatMap((u) => [String(u.id), `pw${u.id}`]));
  await Promise.all([...$('#users').children].filter((tr) => !ids.has(tr.dataset.key)).map((tr) => leave(tr)));
  // (each row's cells as they read before: what reads otherwise now comes in, see below; and where each part of
  // them stood, from the row's top, and as left as it was: a name longer or shorter moves what's after it, which
  // slides there rather than jumping)
  const read = (tr) => [...tr.cells].map((td) => td.textContent + '|' + td.querySelectorAll('button, .tag').length + '|' + [...td.querySelectorAll('img, [data-tint]')].map((x) => x.src || x.style.cssText + x.dataset.tint).join());
  const spot = (tr) => { const top = tr.getBoundingClientRect().top;
    return new Map([...tr.querySelectorAll('[data-f]')].map((el) => { const r = el.getBoundingClientRect(); return [el.dataset.f, { el, left: r.left, top: r.top - top }]; })); };
  // (the column heads too: a column wider or narrower, the heads after it slide with it)
  const heads = [...$('#users').closest('table').tHead.querySelectorAll('th > span')], headsAt = heads.map((el) => el.getBoundingClientRect().left);
  const olds = [...$('#users').children];
  const before = new Map(olds.map((tr) => [tr.dataset.key, read(tr)]));
  const spots = new Map(olds.map((tr) => [tr.dataset.key, spot(tr)]));
  await flip($('#users'), () => { $('#users').replaceChildren(...list.flatMap((u) => [row(u), newPasswords.has(u.id) ? pwRow(u) : null].filter(Boolean))); fitNames(); });
  heads.forEach((el, i) => {
    const dx = headsAt[i] - el.getBoundingClientRect().left;
    if (Math.abs(dx) > .5) el.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 300, easing: GLIDE });
  });
  for (const tr of $('#users').children) {
    const old = before.get(tr.dataset.key), now = read(tr), was = spots.get(tr.dataset.key);
    if (!old) continue;
    const top = tr.getBoundingClientRect().top;
    for (const el of tr.querySelectorAll('[data-f]')) {
      const w = was.get(el.dataset.f);
      if (!w) { if (el.matches('.tag')) el.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: SPRING }); continue; } // (a chip new: it pops in)
      const dx = w.left - el.getBoundingClientRect().left;
      if (Math.abs(dx) > .5) el.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 300, easing: GLIDE });
      // (the name itself changed, or when last seen: the old fades out where it was as the new fades in; the username
      // beside it only slides)
      if (['name', 'seen'].includes(el.dataset.f) && w.el.textContent !== el.textContent) { ghost(w, el, top); el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, easing: 'ease-in-out' }); }
    }
    for (const [f, w] of was) if (!tr.querySelector(`[data-f="${f}"]`) && w.el.matches('.tag:not(.ghost)')) ghost(w, tr.cells[1], top); // (a chip gone: it fades where it was)
    // (a button come or gone, a new photo: not the name, the chips, last seen, done above, nor the role, suspending, a
    // new password, done below)
    now.forEach((x, i) => {
      if (x === old[i] || [1, 2, 3, 4].includes(i) || tr.matches('.pw-row')) return;
      if (i === 0) tr.cells[0].firstChild?.animate([{ opacity: 0, transform: 'scale(.7)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: SPRING }); // (a new photo, or colour: it springs in)
      else [...tr.cells[i].children].forEach(freshen);
    });
  }
  for (const u of list) {
    const tr = $(`#users tr[data-key="${u.id}"]`), before = was.get(u.id);
    const now = { admin: u.admin, disabled: u.disabled, pw: newPasswords.has(u.id) };
    was.set(u.id, now);
    if (!before || !tr) continue;
    if (before.admin !== now.admin) slidePill(tr.parts.pill, now.admin);
    const pr = $(`#users tr[data-key="pw${u.id}"]`);
    if (before.pw !== now.pw && now.pw && pr) reveal(pr.querySelector('.pw-box'));
  }
}
// What was there, fading where it stood, over the row now (in the cell given, from the row's top as it was)
function ghost(w, el, top) {
  const td = el.closest('td'), r = td.getBoundingClientRect(), g = w.el.cloneNode(true);
  g.removeAttribute('data-f');
  Object.assign(g.style, { position: 'absolute', margin: '0', pointerEvents: 'none', whiteSpace: 'nowrap', left: `${w.left - r.left}px`, top: `${w.top - (r.top - top)}px` });
  td.append(g);
  g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 280, easing: 'ease-in-out', fill: 'forwards' }).finished.then(() => g.remove(), () => g.remove());
}
// the role's filled half slides to the other side
function slidePill(pill, admin) {
  pill.animate([{ transform: admin ? 'translateX(100%)' : 'none' }, { transform: admin ? 'none' : 'translateX(100%)' }], { duration: 320, easing: GLIDE });
}
// a new password's line folds open under its row
function reveal(el) {
  if (!el) return;
  const full = el.offsetHeight;
  el.animate([{ height: '0px', opacity: 0 }, { height: `${full}px`, opacity: 1 }], { duration: 300, easing: GLIDE });
}

// A row's "⋯": what's done to an account now and then (suspend, a new password, 2FA off, delete) in a menu under it,
// not a row of buttons (which took the room the names need). It pops from the button; a click elsewhere, Escape or
// a choice closes it; the arrows move through it.
const rowMenu = h('div', { id: 'row-menu', class: 'row-menu', popover: 'auto', role: 'menu' });
document.body.append(rowMenu);
let menuFor = null, shutFrom = null, shutAt = 0;
function openRowMenu(btn, items) {
  if (menuFor === btn && rowMenu.matches(':popover-open')) { rowMenu.hidePopover(); return; }
  // (its button pressed again while it's open: the press outside shuts it first (the browser does), and the click
  // that follows mustn't open it again)
  if (shutFrom === btn && performance.now() - shutAt < 500) { shutFrom = null; return; }
  rowMenu.replaceChildren(...items.filter(Boolean).map((it) => (it === '-' ? h('hr') :
    h('button', { type: 'button', role: 'menuitem', class: it.danger ? 'danger' : '', onclick: () => { rowMenu.hidePopover(); it.fn(); } }, it.label))));
  menuFor = btn;
  rowMenu.showPopover();
  const r = btn.getBoundingClientRect(), w = rowMenu.offsetWidth, hgt = rowMenu.offsetHeight;
  const below = r.bottom + 4 + hgt <= innerHeight - 8;
  Object.assign(rowMenu.style, { left: `${Math.max(8, Math.min(innerWidth - w - 8, r.right - w))}px`, top: `${below ? r.bottom + 4 : r.top - 4 - hgt}px`, transformOrigin: below ? 'top right' : 'bottom right' });
  rowMenu.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: SPRING });
  btn.setAttribute('aria-expanded', 'true');
  rowMenu.querySelector('button')?.focus({ focusVisible: false });
}
rowMenu.addEventListener('beforetoggle', (e) => {
  if (e.newState !== 'closed') return;
  // (at once, not later as 'toggle' is: before the click that pressed it shut)
  menuFor?.setAttribute('aria-expanded', 'false'); shutFrom = menuFor; shutAt = performance.now(); menuFor = null;
  // (going, however it goes (a click outside, Escape, a choice, its button): a copy of it shrinks away where it was,
  // as it popped in, backwards)
  const r = rowMenu.getBoundingClientRect(), ghost = rowMenu.cloneNode(true);
  ghost.removeAttribute('id'); ghost.removeAttribute('popover');
  Object.assign(ghost.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, margin: '0', zIndex: '1000', pointerEvents: 'none', transformOrigin: rowMenu.style.transformOrigin });
  document.body.append(ghost);
  ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.94)' }], { duration: 130, easing: 'ease-in', fill: 'forwards' })
    .finished.then(() => ghost.remove(), () => ghost.remove());
});
rowMenu.addEventListener('keydown', (e) => {
  const items = [...rowMenu.querySelectorAll('button')], i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus(); }
});
const DOTS = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';

// A new password, under its row: the password (click, or Copy: copied), until put away with its ×
function pwRow(u) {
  const pw = newPasswords.get(u.id);
  const copy = async () => { await navigator.clipboard?.writeText(pw); code.animate([{ transform: 'scale(.94)' }, { transform: 'none' }], { duration: 260, easing: SPRING }); toast(t('copiedPassword')); };
  const code = h('button', { type: 'button', class: 'newpw', title: t('copyPw'), onclick: copy }, pw);
  const tr = h('tr', { class: 'pw-row', 'data-key': `pw${u.id}` }, h('td', { class: 'pic' }),
    h('td', { colspan: '4' }, h('div', { class: 'pw-box' }, h('span', { class: 'muted small' }, t('pwIs', { name: u.username })), code,
      h('button', { type: 'button', class: 'pw-done', title: t('pwDone'), 'aria-label': t('pwDone'), onclick: async () => {
        const box = tr.querySelector('.pw-box');
        await box.animate([{ height: `${box.offsetHeight}px`, opacity: 1 }, { height: '0px', opacity: 0 }], { duration: 220, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {});
        newPasswords.delete(u.id); tr.remove(); shownUsers = ''; users();
      } }, '×'))));
  return tr;
}

function row(u) {
  const self = u.id === me.id;
  const fail = (e) => say($('#users-msg'), e.message, 'error');
  const edit = (patch) => api(`admin/users/${u.id}`, { method: 'PATCH', body: patch }).then(() => { say($('#users-msg'), ''); return users(); }, fail);
  // (the role: Admin | Member, its filled half sliding over; yourself to a member, asked first (the username typed
  // out), then this page isn't yours any more, so your account's; the only admin: refused at once, not asked first)
  const role = (admin, label) => h('button', { type: 'button', class: u.admin === admin ? 'on' : '', 'aria-pressed': String(u.admin === admin),
    onclick: async () => {
      if (u.admin === admin) return;
      if (!(self && !admin)) return edit({ admin });
      if (adminCount <= 1) return fail(new Error(t('errLastAdmin')));
      if (!(await modal({ title: t('selfDemoteTitle'), text: t('selfDemoteText', { name: u.username }), input: u.username, ok: t('selfDemoteOk'), danger: true }))) return;
      try { await api(`admin/users/${u.id}`, { method: 'PATCH', body: { admin: false } }); location.assign('/account'); }
      catch (e) { fail(e); }
    } }, t(label));
  const pill = h('span', { class: `seg-pill${u.admin ? '' : ' second'}`, 'aria-hidden': 'true' });
  // (suspended: a chip by the name, there only then: the 2FA chip in its place otherwise, sliding over as it comes)
  const chipEl = u.disabled ? h('span', { class: 'tag off', 'data-f': 'off' }, t('off')) : null;
  // (a new password: a random one, set at once, shown under the row (see pwRow))
  const reset = async () => {
    if (!(await modal({ title: t('resetTitle', { name: u.username }), text: t('resetText'), ok: t('resetOk') }))) return;
    const fresh = randomPassword();
    const ok = await api(`admin/users/${u.id}`, { method: 'PATCH', body: { password: fresh } }).then(() => true, (e) => { fail(e); return false; });
    if (!ok) return;
    newPasswords.set(u.id, fresh);
    users();
  };
  // (what's done to someone else's account: not your own, which is your account page's)
  const more = self ? null : h('button', { type: 'button', class: 'btn small more', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': t('moreActions'), title: t('moreActions'), 'data-f': 'more', onclick: (e) => openRowMenu(e.currentTarget, [
    { label: t(u.disabled ? 'turnOn' : 'turnOff'), fn: () => edit({ disabled: !u.disabled }) },
    { label: t('resetPassword'), fn: reset },
    // (turning someone's 2FA off, locked out of it: a plain warning first)
    u.twofa && { label: t('twofaResetOk'), fn: async () => {
      if (!(await modal({ title: t('twofaReset', { name: u.name || u.username }), text: t('twofaResetText'), ok: t('twofaResetOk'), danger: true }))) return;
      edit({ twofa: false });
    } },
    '-',
    { label: t('remove'), danger: true, fn: async () => {
      if (!(await modal({ title: t('confirmDeleteTitle', { name: u.username }), text: t('confirmDelete', { name: u.username }), ok: t('remove'), danger: true }))) return;
      await api(`admin/users/${u.id}`, { method: 'DELETE' }).then(async () => { await leave(tr); was.delete(u.id); return users(); }, fail);
    } },
  ]) });
  if (more) more.innerHTML = DOTS;
  const tr = h('tr', { 'data-key': u.id },
    // (the profile photo, or the name's first letter in the account's own colour)
    h('td', { class: 'pic' }, tint(h('span', { class: 'avatar', 'aria-hidden': 'true' }, u.avatar ? h('img', { src: u.avatar, alt: '' }) : [...u.username][0].toUpperCase()), u.color)),
    // (the name to go by, if any, then the username, smaller: on one line where there's
    // room, else going on under themselves: nothing cut)
    h('td', { class: 'user' }, h('div', { class: 'user-line' }, h('span', { class: 'who', title: u.name ? `${u.name} ${u.username}` : u.username }, h('b', { 'data-f': 'name' }, u.name || u.username), u.name ? h('span', { class: 'muted small', 'data-f': 'uname' }, ` ${u.username}`) : null,
      self ? h('span', { class: 'muted small', 'data-f': 'you' }, ` (${t('you')})`) : null), chipEl,
      // (two-step sign-in on: a blue chip by the name)
      u.twofa ? h('span', { class: 'tag twofa', 'data-f': 'twofa' }, t('twofaTag')) : null)),
    h('td', { class: 'seen muted small', 'data-label': t('lastSeen') }, h('span', { 'data-f': 'seen' }, date(u.last_seen))),
    h('td', { class: 'act' }, h('span', { class: 'seg', role: 'group', 'data-f': 'role' }, pill, role(true, 'admin'), role(false, 'member'))),
    h('td', { class: 'act' }, more));
  tr.parts = { pill };
  return tr;
}
$('#add-form').addEventListener('input', () => say($('#add-msg'), '')); // (typed again: the error goes)
$('#add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('admin/users', { method: 'POST', body: { username: $('#add-name').value.trim(), name: $('#add-display').value, password: $('#add-pw').value, admin: $('#add-admin').checked } });
    e.target.reset();
    say($('#add-msg'), '');
    await users();
  } catch (err) { say($('#add-msg'), err.message, 'error'); } // (under the fields it's about)
});

// ---------- settings: sign-up, security ----------
const NUMBERS = { session_days: '#session-days', login_tries: '#login-tries', login_lock_minutes: '#login-lock', log_days: '#log-days', backup_hours: '#backup-hours', backup_keep: '#backup-keep' };
const MSG_OF = { backup_hours: '#backup-msg', backup_keep: '#backup-msg' }; // (said under its own fields; the rest under Security's)
// (saved a while after the last step, not at each; a value saving or still to be saved is never overwritten by the
// server's answer to an earlier one: see saveNumber)
const STEP_DELAY = 900;
const steppers = {
  session_days: stepper($('#session-days'), { zero: t('sessionOff'), delay: STEP_DELAY }),
  login_tries: stepper($('#login-tries'), { delay: STEP_DELAY }),
  login_lock_minutes: stepper($('#login-lock'), { delay: STEP_DELAY }),
  log_days: stepper($('#log-days'), { delay: STEP_DELAY }),
  backup_hours: stepper($('#backup-hours'), { zero: t('backupOff'), delay: STEP_DELAY }),
  backup_keep: stepper($('#backup-keep'), { delay: STEP_DELAY }),
};
const saving = new Set(); // (the numbers on their way to the server)
// (changed elsewhere, by another admin: the new choice springs in, a number rises in; not one being typed in)
let settingsShown = false;
async function settings() {
  const s = await api('admin/settings');
  const shown = settingsShown;
  settingsShown = true;
  for (const r of document.querySelectorAll('input[name=signup]')) {
    const on = r.value === s.signup;
    if (r.checked === on) continue;
    r.checked = on;
    if (shown && on) {
      r.animate([{ transform: 'scale(.6)' }, { transform: 'none' }], { duration: 340, easing: SPRING });
      freshen(r.nextElementSibling);
    }
  }
  for (const [k, sel] of Object.entries(NUMBERS)) {
    const input = $(sel);
    if (input.value === String(s[k]) || document.activeElement === input || saving.has(k) || steppers[k].pending()) continue;
    const was = input.value;
    input.value = s[k];
    steppers[k].sync();
    if (shown) rollInput(input, was, (v) => (+v === 0 && input.parentElement.querySelector('.step-zero') ? [input.parentElement.querySelector('.step-zero').textContent, 'muted'] : [v, '']));
  }
}
// (saved: said a while where it's kept room for, then it fades)
const fades = new Map();
async function save(patch, msg) {
  clearTimeout(fades.get(msg));
  // (said at once, with the click: should the server refuse, the error takes its place)
  say(msg, t('saved'), 'ok');
  fades.set(msg, setTimeout(() => msg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300 }).finished.then(() => say(msg, '')), 2500));
  try { await api('admin/settings', { method: 'PUT', body: patch }); }
  catch (err) { clearTimeout(fades.get(msg)); say(msg, err.message, 'error'); await settings(); }
}
$('#signup').addEventListener('change', (e) => save({ signup: e.target.value }, $('#settings-msg')));
// A number: saved as it is now; saved, if it changed again meanwhile, the latest saved too (until they're the same)
async function saveNumber(k) {
  const input = $(NUMBERS[k]);
  if (saving.has(k)) return; // (the one on its way, done: sends the latest after it)
  saving.add(k);
  try {
    for (let sent = null; input.value !== sent && !steppers[k].pending();) {
      sent = input.value;
      await save({ [k]: +sent }, $(MSG_OF[k] || '#security-msg'));
    }
  } finally { saving.delete(k); }
}
for (const k of Object.keys(NUMBERS)) $(NUMBERS[k]).addEventListener('change', () => saveNumber(k));
$('#logout-all').addEventListener('click', async () => {
  if (!(await modal({ title: t('logoutAllTitle'), text: t('logoutAllText'), ok: t('logoutAllOk'), danger: true }))) return;
  try { await api('admin/logout-all', { method: 'POST' }); toast(t('loggedOutAll')); await info(); }
  catch (err) { say($('#security-msg'), err.message, 'error'); }
});

// ---------- invitations ----------
stepper($('#invite-days'));
const inviteLink = (code) => `${location.origin}/login?invite=${encodeURIComponent(code)}`;
async function invites() {
  const list = (await api('admin/invites')).invites;
  await flip($('#invites'), () => {
    if (!list.length) return $('#invites').replaceChildren(h('tr', { 'data-key': 'none' }, h('td', { class: 'muted small' }, t('noInvites'))));
    $('#invites').replaceChildren(...list.map((i) => {
      const tr = h('tr', { 'data-key': i.code },
        h('td', {}, h('code', {}, i.code)),
        h('td', { class: 'muted small' }, i.used_by ? t('usedBy', { name: i.used_by }) : i.expires_at ? t('expires', { date: date(i.expires_at) }) : t('noExpiry')),
        h('td', {}, h('div', { class: 'row' },
          i.used_by ? null : h('button', { type: 'button', class: 'btn small', onclick: async () => { await navigator.clipboard?.writeText(inviteLink(i.code)); toast(t('copiedLink')); } }, t('copy')),
          h('button', { type: 'button', class: 'btn small danger', onclick: () => api(`admin/invites/${encodeURIComponent(i.code)}`, { method: 'DELETE' }).then(() => leave(tr)).then(invites) }, t('remove')))));
      return tr;
    }));
  });
}
$('#invite-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = $('#invite-days').value ? +$('#invite-days').value : null;
  await api('admin/invites', { method: 'POST', body: { days: d } });
  await invites();
});

// ---------- hubs: whose pages may use the server (the configured one, and those added here), and each account's tokens ----------
async function hubs() {
  const [s, { tokens }] = await Promise.all([api('admin/settings'), api('admin/tokens')]);
  await flip($('#hub-origins'), () => $('#hub-origins').replaceChildren(
    ...s.config_hubs.map((o) => h('tr', { 'data-key': o }, h('td', {}, h('code', {}, o)), h('td', { class: 'muted small' }, t('hubFixed')), h('td', {}))),
    ...s.hub_origins.map((o) => h('tr', { 'data-key': o }, h('td', {}, h('code', {}, o)), h('td', { class: 'muted small' }, t('hubAdded')),
      h('td', {}, h('button', { type: 'button', class: 'btn small danger', onclick: () => saveHubs(s.hub_origins.filter((x) => x !== o)) }, t('remove')))))));
  await flip($('#hub-tokens'), () => {
    if (!tokens.length) return $('#hub-tokens').replaceChildren(h('tr', { 'data-key': 'none' }, h('td', { class: 'muted small' }, t('hubNoTokens'))));
    $('#hub-tokens').replaceChildren(...tokens.map((x) => {
      const host = (() => { try { return new URL(x.client).host } catch { return x.client || '?' } })();
      const tr = h('tr', { 'data-key': x.id },
        h('td', {}, x.user.username),
        h('td', { class: 'muted small' }, [host, x.apps ? x.apps.join(', ') : t('hubAllApps'), t('lastSeenAt', { date: date(x.last_seen) })].join(' · ')),
        h('td', {}, h('button', { type: 'button', class: 'btn small danger', onclick: () => api(`admin/tokens/${x.id}`, { method: 'DELETE' }).then(() => leave(tr)).then(hubs) }, t('hubEnd'))));
      return tr;
    }));
  });
}
async function saveHubs(list) {
  try { await api('admin/settings', { method: 'PUT', body: { hub_origins: list } }); say($('#hub-msg'), ''); }
  catch (err) { say($('#hub-msg'), err.message, 'error'); }
  await hubs();
}
$('#hub-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const o = $('#hub-origin').value.trim().replace(/\/+$/, '');
  if (!o) return;
  const s = await api('admin/settings');
  await saveHubs([...s.hub_origins, o]);
  if (!$('#hub-msg').textContent) $('#hub-origin').value = '';
});

// ---------- backups ----------
const KIND = { auto: 'backupAuto', manual: 'backupManual', before: 'backupBefore' };
async function showBackups(got = null) {
  const { backups: list, folder } = got || await api('admin/backups');
  $('#backup-folder').textContent = t('backupFolder', { folder });
  await flip($('#backups'), () => {
    if (!list.length) return $('#backups').replaceChildren(h('tr', { 'data-key': 'none' }, h('td', { class: 'muted small' }, t('backupsNone'))));
    $('#backups').replaceChildren(...list.map((b) => h('tr', { 'data-key': b.name },
      h('td', {}, date(b.at)),
      h('td', { class: 'muted small' }, `${t(KIND[b.kind])} · ${bytes(b.bytes)}`,
        // (an automatic backup due since found nothing new: skipped, not missed; said by the one it's the same as)
        b.unchanged ? h('div', { class: 'backup-same' }, t('backupUnchanged', { when: date(b.unchanged) })) : null),
      h('td', {}, h('div', { class: 'row' },
        h('a', { class: 'btn small', href: `/api/core/admin/backups/${encodeURIComponent(b.name)}`, download: b.name }, t('backupDownload')),
        h('button', { type: 'button', class: 'btn small', onclick: () => restoreBackup(b) }, t('backupRestore')),
        h('button', { type: 'button', class: 'btn small danger', onclick: () => deleteBackup(b) }, t('remove')))))));
  });
}
async function restoreBackup(b) {
  if (!(await modal({ title: t('backupRestoreTitle'), text: t('backupRestoreText', { when: date(b.at) }), ok: t('backupRestore'), danger: true }))) return;
  try {
    const r = await api(`admin/backups/${encodeURIComponent(b.name)}/restore`, { method: 'POST' });
    toast(t('backupRestored', { name: r.before }));
    await showBackups(r);
    await Promise.all([users(), settings(), invites(), hubs(), info()]).catch(() => {}); // (all of it as it was then)
  } catch (err) { say($('#backup-msg'), err.message, 'error'); }
}
async function deleteBackup(b) {
  if (!(await modal({ title: t('backupDeleteTitle'), text: date(b.at), ok: t('remove'), danger: true }))) return;
  try { await showBackups(await api(`admin/backups/${encodeURIComponent(b.name)}`, { method: 'DELETE' })); }
  catch (err) { say($('#backup-msg'), err.message, 'error'); }
}
$('#backup-now').addEventListener('click', async () => {
  const btn = $('#backup-now');
  btn.disabled = true;
  try { await showBackups(await api('admin/backups', { method: 'POST' })); toast(t('backupMade')); }
  catch (err) { say($('#backup-msg'), err.message, 'error'); }
  finally { btn.disabled = false; }
});

// ---------- storage ----------
// (the apps' files, see corecat/storage: the defaults in GB here, bytes on the server; an account's own quota: the server's
// default, a number of GB, or no limit)
const GB = 1024 ** 3;
const STORE_NUMBERS = { store_floor: ['#store-floor', GB], store_trash_days: ['#store-trash', 1], store_versions_keep: ['#store-keep', 1], store_versions_days: ['#store-days', 1] };
// (the numbers as the other settings': steppers, saved a while after the last step)
const storeSteppers = Object.fromEntries([['store_quota', '#store-quota'], ...Object.entries(STORE_NUMBERS).map(([k, [sel]]) => [k, sel])]
  .map(([k, sel]) => [k, stepper($(sel), { delay: STEP_DELAY })]));
let storeShown = null, storeWatch = 0;
async function storage() {
  const s = await api('admin/storage');
  storeShown = s;
  const b = s.blocks;
  // (used, then what's promised to the accounts (their quotas added up), then what the disk has left; promised more than there is: said)
  const over = s.there && s.promised > (b.bytes || 0) + s.free;
  $('#store-sum').replaceChildren([t('storeSumUsed', { used: bytes(b.bytes || 0), n: (b.n || 0).toLocaleString() }),
    s.promised || !s.unlimited ? t('storeSumPromised', { promised: bytes(s.promised), n: s.accounts.length - s.unlimited }) : null,
    s.unlimited ? t('storeSumUnlimited', { n: s.unlimited }) : null,
    s.there ? t('storeSumFree', { free: bytes(s.free) }) : null].filter(Boolean).join(' · '),
    ...(s.there ? [] : [' ', h('span', { class: 'tag off' }, t('storeAway'))]),
    ...(s.waiting?.length ? [' ', h('span', { class: 'tag off' }, t('storeWaiting', { apps: s.waiting.join(', ') }))] : []),
    ...(over ? [' ', h('span', { class: 'tag', id: 'store-over', title: t('storeOverText') }, t('storeOver'))] : []),
    ...(b.bad ? [' ', h('span', { class: 'tag off' }, t('storeBad', { n: b.bad }))] : []),
    ...(s.backup && b.unbacked ? [' ', h('span', { class: 'tag' }, t('storeUnbacked', { n: b.unbacked }))] : []));
  const typing = (el) => document.activeElement === el || Object.values(storeSteppers).some((x) => x.pending());
  const q = s.settings.store_quota;
  if (!typing($('#store-quota'))) $('#store-quota').value = q < 0 ? '' : Math.round(q / GB);
  $('#store-quota').disabled = q < 0;
  for (const x of Object.values(storeSteppers)) x.sync();
  $('#store-unlimited').checked = q < 0;
  for (const [k, [sel, unit]] of Object.entries(STORE_NUMBERS)) if (!typing($(sel))) $(sel).value = Math.round(s.settings[k] / unit);
  if (!typing($('#store-backup'))) $('#store-backup').value = s.backup;
  $('#store-path').textContent = s.path;
  $('#store-move-open').hidden = !s.here || s.move.running;
  const m = s.move;
  if (m.running) say($('#store-move-msg'), t('storeMoving', { done: m.done.toLocaleString(), total: m.total.toLocaleString(), to: m.to }));
  else if (m.error) say($('#store-move-msg'), t('storeMoveFailed', { why: m.error }), 'error');
  else if (m.finished) say($('#store-move-msg'), t('storeMoved', { to: m.to }) + (m.damaged ? ` ${t('storeMovedDamaged', { n: m.damaged })}` : ''), 'ok');
  clearTimeout(storeWatch);
  if (m.running) storeWatch = setTimeout(() => storage().catch(() => {}), 1000); // (how far it's got, each second, till it's done)
  const j = s.jobs;
  $('#store-last').textContent = j ? t('storeLast', { when: date(j.at) }) + (j.scrub?.bad_total ? ` · ${t('storeBad', { n: j.scrub.bad_total })}` : '') : '';
  const defaultGb = s.settings.store_quota >= 0 ? Math.round(s.settings.store_quota / GB) : 5;
  await flip($('#store-accounts'), () => $('#store-accounts').replaceChildren(...s.accounts.map((a) => storeRow(a, defaultGb))));
}
// An account's row, kept from one look to the next (its number box mid-typing, its animations): its use, and its own quota, picked
// from corecat's menu (the server's default, so many GB, or none); "GB" opens a number box at its left, starting at the server's default
const storeRows = new Map();
const QUOTA_MODES = () => [['default', t('storeDefault')], ['gb', t('storeCustom')], ['none', t('storeUnlimited')]];
const modeLabel = (m) => QUOTA_MODES().find(([v]) => v === m)[1];
function storeRow(a, defaultGb) {
  let r = storeRows.get(a.id);
  const own = a.own_quota, mode = own == null ? 'default' : own < 0 ? 'none' : 'gb';
  if (!r) {
    const gb = h('input', { type: 'text', class: 'store-gb', min: '0', 'aria-label': t('storeQuotaOf', { name: a.username }) });
    const gbWrap = h('span', { class: 'store-gb-wrap', hidden: mode !== 'gb' }, gb);
    const step = stepper(gb, { delay: STEP_DELAY });
    const label = h('span', { class: 'lbl' }, modeLabel(mode));
    const pick = h('button', { type: 'button', class: 'btn small store-pick-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': t('storeQuotaOf', { name: a.username }) },
      label, h('span', { class: 'chev', 'aria-hidden': 'true' }, '▾'));
    const use = h('td', { class: 'muted small' });
    r = { a, mode, gb, gbWrap, step, label, pick, use, defaultGb, tr: h('tr', { 'data-key': `store${a.id}` }, h('td', {}, a.username), use, h('td', {}, h('div', { class: 'row store-pick' }, gbWrap, pick))) };
    if (mode === 'gb') { gb.value = String(Math.round(own / GB)); step.sync(); }
    const put = (quota) => api(`admin/users/${r.a.id}/quota`, { method: 'PUT', body: { quota } }).then(() => storage(), (err) => { clearTimeout(storeFade); say($('#store-msg'), err.message, 'error'); });
    const choose = (m) => {
      if (m === r.mode) return;
      r.mode = m;
      rollText(r.label, modeLabel(m));
      if (m === 'gb') {
        gb.value = String(r.defaultGb); // (from the server's default)
        step.sync();
        appear(gbWrap, true).then(() => { gb.focus(); gb.select(); });
        put(Math.round(+gb.value * GB));
      } else {
        appear(gbWrap, false);
        put(m === 'none' ? -1 : null);
      }
    };
    pick.addEventListener('click', () => openRowMenu(pick, QUOTA_MODES().map(([v, l]) => ({ label: (v === r.mode ? '✓ ' : '') + l, fn: () => choose(v) }))));
    gb.addEventListener('change', () => { if (gb.value !== '' && +gb.value >= 0) put(Math.round(+gb.value * GB)); });
    storeRows.set(a.id, r);
  }
  r.a = a; r.defaultGb = defaultGb;
  // (as the server has it now, unless being changed here)
  if (!r.step.pending() && document.activeElement !== r.gb) {
    if (mode !== r.mode) {
      r.mode = mode;
      rollText(r.label, modeLabel(mode));
      appear(r.gbWrap, mode === 'gb');
    }
    if (mode === 'gb' && r.gb.value !== String(Math.round(own / GB))) { r.gb.value = String(Math.round(own / GB)); r.step.sync(); }
  }
  r.use.textContent = `${bytes(a.used)} / ${a.quota < 0 ? t('storeUnlimited') : bytes(a.quota)}`;
  return r.tr;
}
let storeFade = 0;
// Moving the files: this computer's disks, each with its room and what to know of it (it can be pulled out; not there when the computer
// starts; too small; the server can't write there); one picked puts its folder in the box below, where another may be typed
let disk = null;
async function showDisks() {
  const { disks } = await api('admin/storage/disks');
  const need = storeShown?.blocks.bytes || 0;
  $('#store-disks').replaceChildren(...disks.map((d) => {
    const no = d.current ? 'diskHere' : !d.writable ? 'diskNoWrite' : d.free < need ? 'diskSmall' : null;
    const radio = h('input', { type: 'radio', name: 'store-disk', value: d.folder, disabled: !!no });
    radio.addEventListener('change', () => { disk = d; $('#store-move-path').value = d.folder; });
    return h('label', { class: `disk${no ? ' no' : ''}`, 'data-mount': d.mount }, radio,
      h('span', { class: 'disk-what' }, h('b', {}, d.mount),
        h('span', { class: 'muted small' }, t('diskRoom', { free: bytes(d.free), size: bytes(d.size) })),
        h('span', { class: 'disk-bar', 'aria-hidden': 'true' }, h('span', { style: `width:${Math.round(100 * (1 - d.free / d.size))}%` }))),
      no ? h('span', { class: 'tag' }, t(no)) : null,
      d.removable ? h('span', { class: 'tag off' }, t('diskRemovable')) : !d.at_start ? h('span', { class: 'tag off' }, t('diskNotAtStart')) : null);
  }));
}
$('#store-move-path').addEventListener('input', () => { if (disk && $('#store-move-path').value !== disk.folder) { disk = null; const r = $('input[name=store-disk]:checked'); if (r) r.checked = false; } });
$('#store-move-open').addEventListener('click', async () => {
  disk = null; $('#store-move-path').value = '';
  try { await showDisks(); } catch (err) { say($('#store-move-msg'), err.message, 'error'); }
  await fold($('#store-move'), true); $('#store-move-open').hidden = true;
});
$('#store-move-cancel').addEventListener('click', () => { $('#store-move').hidden = true; $('#store-move-open').hidden = false; say($('#store-move-msg'), ''); });
$('#store-move-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const path = $('#store-move-path').value.trim();
  const risk = disk && (disk.removable || !disk.at_start);
  if (!path || !(await modal({ title: t('storeMoveTitle'), text: t('storeMoveText', { to: path }) + (risk ? `\n\n${t('diskRisk')}` : ''), ok: t('storeMove'), danger: !!risk }))) return;
  try {
    await api('admin/storage/move', { method: 'POST', body: { path } });
    $('#store-move').hidden = true;
    await storage();
  } catch (err) { say($('#store-move-msg'), err.message, 'error'); }
});
async function saveStore(patch) {
  clearTimeout(storeFade); // (an earlier "saved" never clears what's said since)
  try { await api('admin/storage', { method: 'PUT', body: patch }); say($('#store-msg'), t('saved'), 'ok'); storeFade = setTimeout(() => say($('#store-msg'), ''), 2500); }
  catch (err) { say($('#store-msg'), err.message, 'error'); }
  await storage().catch(() => {});
}
$('#store-unlimited').addEventListener('change', (e) => saveStore({ store_quota: e.target.checked ? -1 : Math.round((+$('#store-quota').value || 5) * GB) }));
$('#store-quota').addEventListener('change', (e) => { if (e.target.value !== '' && +e.target.value >= 0) saveStore({ store_quota: Math.round(+e.target.value * GB) }); });
for (const [k, [sel, unit]] of Object.entries(STORE_NUMBERS)) $(sel).addEventListener('change', (e) => { if (e.target.value !== '') saveStore({ [k]: Math.round(+e.target.value * unit) }); });
$('#store-backup-form').addEventListener('submit', (e) => { e.preventDefault(); saveStore({ store_backup: $('#store-backup').value.trim() }); });
$('#store-jobs').addEventListener('click', async () => {
  const btn = $('#store-jobs');
  btn.disabled = true;
  try { await api('admin/storage/jobs', { method: 'POST' }); await storage(); toast(t('storeJobsDone')); }
  catch (err) { say($('#store-msg'), err.message, 'error'); }
  finally { btn.disabled = false; }
});

// ---------- the server ----------
const ANYWHERE = ['0.0.0.0/0', '::/0'];
const addresses = (list) => !list.length ? t('noOne') : list.every((x) => ANYWHERE.includes(x)) ? t('anywhere') : h('code', {}, list.join(', '));
async function info() {
  const i = await api('admin/info');
  const rows = [
    // (a newer release out: so marked; installed with pip or as a uv tool, and here, it updates and starts again from here; a uv
    // tool on Windows: the installer, run again)
    ['version', h('span', { class: 'db-where' }, i.version, ...(i.corecat && i.corecat !== i.version ? [h('span', { class: 'muted' }, ` · corecat ${i.corecat}`)] : []), ...(i.release?.newer ? [
      h('span', { class: 'tag accent' }, t('newVersion', { version: i.release.latest })),
      ...updateWay(i),
    ] : []))],
    ['database', bytes(i.db_bytes)],
    // (where the database is; changed only on the server's own computer)
    // (a backup: a copy of it, downloaded, from anywhere; moving it: on the server's computer only)
    ['dbLocation', h('span', { class: 'db-where' }, h('code', { id: 'db-where' }, i.db_path),
      i.here ? h('button', { type: 'button', class: 'btn small', id: 'db-change', onclick: openMove }, t('dbChange')) : null,
      h('a', { class: 'btn small', href: '/api/core/admin/backup', download: '', title: t('backup') }, t('backupShort')),
      i.here ? null : h('span', { class: 'muted small' }, t('dbOnlyHere')))],
    // (the apps on it: each with its version and a switch to turn it off for a while (or on again: 1.5.0); or, off because it can't
    // run, why (another corecat needed, its tables newer...))
    ['apps', i.apps?.length ? h('div', { class: 'app-grid' }, ...i.apps.map(appCard)) : t('noOne')],
  ].filter(Boolean);
  const dl = (el, rows) => el.replaceChildren(...rows.flatMap(([k, v]) => [h('dt', {}, t(k)), h('dd', {}, v)]));
  dl($('#info'), rows);
  dl($('#sessions'), [['activeSessions', t('sessionsCount', { n: i.sessions })]]);
  dl($('#startup'), [['setupFrom', addresses(i.setup_from)], ['adminFrom', addresses(i.admin_from)], ['helloFrom', addresses(i.hello_from)], ['trustedProxies', addresses(i.trusted_proxies)]]);
}
// ---------- an app turned off for a while, or on again ----------
// An app the server hosts, as a card (three to a row, see .app-grid): its logo in its colour (light, dark), its name and version, and
// its switch (off for a while, or on again: 1.5.0); or, off because it can't run, why
function appCard(a) {
  const icon = h('span', { class: 'app-icon', 'aria-hidden': 'true' }, a.logo ? null : a.name.slice(0, 1).toUpperCase());
  if (a.color) icon.style.setProperty('--app-color', `light-dark(${a.color[0]}, ${a.color[1]})`);
  if (a.logo) { icon.classList.add('has-logo'); icon.style.webkitMaskImage = icon.style.maskImage = `url(${a.logo})`; }
  return h('div', { class: `app-card${a.on ? '' : ' off'}`, 'data-app': a.name, title: a.why || undefined },
    icon,
    h('span', { class: 'app-what' },
      h('span', { class: 'app-name' }, a.name),
      h('span', { class: 'muted small' }, a.why ? t('appOff', { why: a.why }) : a.on ? a.version : `${a.version} · ${t('appAdminOff')}`)),
    a.why ? null : h('button', { type: 'button', class: 'btn small', 'data-turn': a.name, title: t(a.on ? 'appTurnOff' : 'appTurnOn', { name: a.name }),
      onclick: () => turnApp(a.name, !a.on) }, t(a.on ? 'appOffShort' : 'appOnShort')));
}
async function turnApp(name, on) {
  if (!on && !(await modal({ title: t('appTurnOff', { name }), text: t('appTurnOffSure', { name }), ok: t('appTurnOff', { name }), danger: true }))) return;
  try { await api(`admin/apps/${encodeURIComponent(name)}`, { method: 'PUT', body: { on } }); await info(); }
  catch (e) { toast(e.message || String(e)); }
}
// ---------- updating the server ----------
function updateWay(i) {
  const r = i.release, mine = r.install === 'pip' || r.install === 'uv-tool';
  if (mine && r.updatable) return [i.here ? h('button', { type: 'button', class: 'btn small', id: 'server-update', onclick: updateServer }, t('updateRestart')) : h('span', { class: 'muted small' }, t('dbOnlyHere'))];
  if (mine) return [h('span', { class: 'muted small' }, t('updateReinstall')), ...(r.reinstall ? [h('code', { id: 'server-reinstall' }, r.reinstall)] : [])];
  return [h('span', { class: 'muted small' }, t(r.install === 'docker' ? 'updateDocker' : 'updateCheckout'))];
}
async function updateServer() {
  if (!(await modal({ title: t('updateRestart'), text: t('updateRestartText'), ok: t('updateRestart') }))) return;
  const b = $('#server-update');
  b.disabled = true; b.classList.add('busy');
  try {
    const { version } = await api('admin/server/update', { method: 'POST' });
    toast(t('restarting', { version }));
    // (it starts again: once it answers with the new version, this page loads again)
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const v = await fetch('/api/core/server', { cache: 'no-store' }).then((r) => r.json(), () => null);
      // (the product's version, as the update's tag is; a server from before 1.4.0 says only corecat's)
      const now = v?.product ?? v?.version;
      if (now && `v${now}` === version) return location.reload();
    }
    location.reload();
  } catch (err) { toast(err.message); b.disabled = false; b.classList.remove('busy'); }
}

// ---------- the security record ----------
// Newest first, the days apart: when (the time of day), whose (their photo and name, the username beside it), what
// (in words, by whom; one that went wrong marked, in red), from where (the browser, the address); the same again and
// again as one (×n). One account's, or everyone's; all of it, or one kind (sign-ins, account changes, an admin's
// doings) or what went wrong only; a page of them at a time (‹ › or a page's number typed). Failures in the last day,
// by address, over it.
const PER_PAGE = 15;
let evPage = 1, evShow = '';
// (an account as the record shows it: its photo and its username, the ID it signs in with)
// (one gone since, known by its username alone: its letter, in the plain colour)
const person = (p) => [tint(h('span', { class: 'avatar', 'aria-hidden': 'true' }, p.avatar ? h('img', { src: p.avatar, alt: '' }) : [...p.username][0].toUpperCase()), p.color || 'purple'),
  h('span', { class: 'ev-name' }, p.username)];
function eventRow(g) {
  // (whose doing it was: the admin's, for an admin's doing (whom it was done to, beside what); else the account's
  // own; a sign-in tried with a username that's no one's: that name; an account gone since: its username)
  const doer = g.actor ? g.by || { username: g.actor } : g.who;
  const who = doer ? person(doer) : g.username ? person({ username: g.username })
    : g.tried ? [h('span', { class: 'muted' }, t('evTried', { name: g.tried }))] : [h('span', { class: 'muted no-account' }, t('evNoAccount'))];
  // (whom it was done to, when that's another account: an admin's doing)
  const target = g.actor && g.username && g.username !== g.actor ? person(g.who || { username: g.username }) : [];
  return h('div', { class: `event${eventBad(g) ? ' bad' : ''}`, 'data-key': g.ids.join('-') },
    h('span', { class: 'ev-when muted small' }, eventTime(g)),
    h('span', { class: 'ev-who' }, ...who),
    h('span', { class: 'ev-what' }, eventMark(g), ...eventWords(g, { tried: false, by: false })),
    h('span', { class: 'ev-who ev-target' }, ...target),
    h('span', { class: 'ev-device muted small' }, (g.agent && deviceName(g.agent)) || ''),
    h('span', { class: 'ev-ip muted small' }, g.ip || ''));
}
const evQuery = (more = {}) => {
  const q = new URLSearchParams(more);
  if ($('#ev-user').value) q.set('user', $('#ev-user').value);
  if (evShow) q.set('show', evShow);
  return q;
};
// `to`: another page (its rows slide in from the side it's on); none: this one again, as it now is
async function events(to = null) {
  const page = Math.max(1, to ?? evPage);
  const r = await api(`admin/events?${evQuery({ limit: String(PER_PAGE), offset: String((page - 1) * PER_PAGE) })}`);
  const pages = Math.max(1, Math.ceil(r.total / PER_PAGE));
  if (page > pages && r.total) return events(pages); // (fewer now: the last there is)
  const dir = Math.sign(page - evPage);
  evPage = page;
  const list = $('#events');
  const rows = r.events.length ? withDays(groupEvents(r.events), eventRow) : [h('p', { class: 'muted small', 'data-key': 'none' }, t('eventsNone'))];
  if (!dir) await flip(list, () => list.replaceChildren(...rows));
  else {
    // (another page: each row's place turns over, the old going up and out as the new comes in from below; going
    // back, the other way. The box glides to its height.)
    turnRows(list, rows, dir);
  }
  $('#ev-fails').replaceChildren(...(r.failures_24h.length ? [h('p', { class: 'small ev-fails' }, h('b', {}, t('fails24h')), ' ',
    ...r.failures_24h.map((f) => h('span', { class: 'tag off' }, t('failsAt', { ip: f.ip || '?', n: f.count }))))] : []));
  // (nothing kept for what's chosen: nothing to export; the button fades still, and back)
  if (!$('#ev-export').classList.contains('busy')) $('#ev-export').disabled = !r.total;
  $('#ev-cols').hidden = !r.events.length; // (the column heads: over rows only)
  // the pages: shown once there's more than one
  const input = $('#ev-page');
  input.max = pages;
  pageField(input, page, pages);
  if ($('#ev-pager').hidden) $('#ev-pages').textContent = $('#ev-pages').dataset.n = pages; else rollText($('#ev-pages'), pages);
  input.style.width = `${String(pages).length + 3.2}ch`;
  $('#ev-prev').disabled = page <= 1;
  $('#ev-next').disabled = page >= pages;
  const pager = $('#ev-pager');
  if (pager.hidden !== (pages <= 1)) appear(pager, pages > 1); // (beside the failures: it grows in sideways)
}
// (one kind or all: the chosen chip lit, the record from its first page)
$('#ev-show').setAttribute('aria-label', t('evShow'));
$('#ev-show').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-show]');
  if (!b || b.dataset.show === evShow) return;
  for (const x of $('#ev-show').children) x.classList.toggle('on', x === b);
  evShow = b.dataset.show;
  evPage = 1; events();
});
$('#ev-prev').addEventListener('click', () => events(evPage - 1));
$('#ev-next').addEventListener('click', () => events(evPage + 1));
// (a page's number: gone to on Enter, or leaving the field; past the last, the last)
const goPage = () => {
  const input = $('#ev-page'), n = Math.round(+input.value);
  if (!input.value || !Number.isFinite(n)) { input.value = evPage; return; }
  const to = Math.min(Math.max(1, n), +input.max || 1);
  input.value = to;
  if (to !== evPage) events(to);
};
$('#ev-page').addEventListener('change', goPage);
$('#ev-page').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); goPage(); e.target.select(); } });
$('#ev-page').addEventListener('focus', (e) => e.target.select());
$('#ev-page').addEventListener('keydown', (e) => { const k = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (k) { e.preventDefault(); const to = evPage + k; if (to >= 1 && to <= (+e.target.max || 1)) events(to); } });
$('#ev-user').addEventListener('change', (e) => {
  // (the chosen one fades in over the field, as the record below changes to it)
  e.target.animate([{ color: 'transparent' }, { color: getComputedStyle(e.target).color }], { duration: 220, easing: 'ease-out' });
  evPage = 1; events();
});
// Export: the record kept (for the account and the kind chosen, or everyone and all), as a CSV file in the page's
// language: a row a happening, never put together as on the page, each with its date and time (and the time zone):
// when, of what kind, how it went, by whom, what, whose (their username and name), from where; then its code, the
// same in any language (see the server's README). Excel reads it as UTF-8 (the byte-order mark); a cell starting like
// a formula is kept as text (it may hold what a stranger typed, as a username)
async function exportEvents() {
  const b = $('#ev-export');
  b.disabled = true; b.classList.add('busy');
  try {
    const all = [];
    for (let before = null; ;) {
      const q = evQuery({ limit: '200' });
      if (before) q.set('before', before);
      const { events: page } = await api(`admin/events?${q}`);
      all.push(...page);
      if (page.length < 200) break;
      before = page[page.length - 1].id;
    }
    const cell = (v) => {
      let x = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(x)) x = `'${x}`;
      return /[",\n\r]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x;
    };
    const head = ['csvWhen', 'csvCategory', 'csvResult', 'csvBy', 'csvWhat', 'csvAccount', 'csvName', 'csvDevice', 'csvIp', 'csvCode'].map((k) => t(k));
    const iso = (s) => {
      const d = new Date(s * 1000), p = (n) => String(n).padStart(2, '0'), off = -d.getTimezoneOffset();
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} ${off < 0 ? '-' : '+'}${p(Math.floor(Math.abs(off) / 60))}:${p(Math.abs(off) % 60)}`;
    };
    const what = (e) => [eventLabel(e), eventDetail(e)].filter(Boolean).join(' · ');
    const rows = all.map((e) => [iso(e.at), t(`evCat_${e.category}`), t(`evRes_${e.result}`), e.actor || '', what(e), e.username || e.tried || '', e.who?.name || e.name || '',
      (e.agent && deviceName(e.agent)) || '', e.ip, e.kind].map(cell).join(','));
    const blob = new Blob(['\ufeff' + [head.map(cell).join(','), ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const day = new Date().toISOString().slice(0, 10);
    const a = h('a', { href: URL.createObjectURL(blob), download: `security-${day}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast(t('eventsExported', { n: all.length }));
  } catch (err) { toast(err.message); }
  b.classList.remove('busy'); b.disabled = !$('#events .event');
}
$('#ev-export').addEventListener('click', exportEvents);

async function eventAccounts() {
  const list = (await api('admin/users')).users;
  const keep = $('#ev-user').value;
  // (the same as shown: left as it is; a name changed, an account added or gone: the list as it now is)
  const shown = [...$('#ev-user').options].slice(1).map((o) => `${o.value}|${o.textContent}`).join();
  if (shown && shown === list.map((u) => `${u.id}|${u.name ? `${u.name} (${u.username})` : u.username}`).join()) return;
  $('#ev-user').replaceChildren(h('option', { value: '' }, t('eventsAll')), ...list.map((u) => h('option', { value: u.id }, u.name ? `${u.name} (${u.username})` : u.username)));
  $('#ev-user').value = keep;
}

// ---------- Tailscale ----------
// On the server's computer: there or not, signed in or not; its name and addresses; serving this server at its
// HTTPS address (a switch, on that computer only)
$('#ts-info').replaceChildren(h('b', {}, t('tsInfoTitle')), h('ul', {}, ...['tsInfo1', 'tsInfo2', 'tsInfo3'].map((k) => h('li', {}, t(k)))));
async function tailscaleView(ts, fade = false) {
  ts ||= await api('admin/tailscale').catch(() => null);
  const box = $('#tailscale');
  // (Refresh: still, breathing, until the computer answers; then the box is drawn again, Refresh back)
  const again = () => h('button', { type: 'button', class: 'btn small', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; b.classList.add('busy'); await tailscaleView(null, true); } }, t('tsRefresh'));
  const linked = (key, url, label) => { const [before, after] = t(key, { link: '{link}' }).split('{link}'); return [before, h('a', { href: url, target: '_blank', rel: 'noopener' }, label), after]; };
  // what it shows, each part keyed: a change animates only the parts that come or go (see below)
  let parts;
  if (!ts?.installed) {
    parts = [h('div', { class: 'ts-state', 'data-k': 'none' }, h('p', { class: 'muted small' }, t('tsNone'), ' ', ...linked('tsDownload', 'https://tailscale.com/download', t('tsOfficial'))), again())];
  } else if (ts.state !== 'Running') {
    parts = [h('div', { class: 'ts-state', 'data-k': 'state' }, h('p', { class: 'muted small' }, t(ts.state === 'NeedsLogin' ? 'tsSignedOut' : 'tsStopped')), again())];
  } else {
    // (HTTPS off for the tailnet: no address to give, nothing to switch; only how to turn it on)
    const httpsOk = ts.https || ts.serving;
    const https = h('dd', { class: 'crossfade', 'data-k': 'https' });
    const showHttps = (serving, url, cross = false) => {
      const next = serving ? h('a', { href: url, target: '_blank', rel: 'noopener' }, h('code', {}, url)) : h('span', { class: 'muted' }, t('tsOff'));
      const old = https.firstElementChild;
      https.append(next);
      if (!cross || !old) { old?.remove(); return; }
      const ease = { duration: 240, easing: 'ease-in-out' };
      next.animate([{ opacity: 0 }, { opacity: 1 }], ease);
      old.animate([{ opacity: 1 }, { opacity: 0 }], { ...ease, fill: 'forwards' }).finished.then(() => old.remove());
    };
    showHttps(ts.serving, ts.url);
    const sw = h('input', { type: 'checkbox', class: 'switch', id: 'ts-serve', checked: ts.serving, disabled: !ts.here });
    sw.addEventListener('change', async () => {
      sw.classList.add('waiting');
      try {
        const next = await api('admin/tailscale/serve', { method: 'POST', body: { on: sw.checked } });
        sw.checked = next.serving;
        showHttps(next.serving, next.url || ts.url, true);
        toast(t(next.serving ? 'tsServing' : 'tsNotServing'));
      } catch (err) {
        sw.checked = !sw.checked;
        // (not allowed by the tailnet after all, its HTTPS off: the address and the switch go, how to turn it on comes)
        if (err.data?.enable?.includes('/admin/dns')) return tailscaleView({ ...ts, https: false, serving: false }, true);
        if (err.data?.enable) toast(t('tsEnableHow', { link: err.data.enable }));
        else toast(err.message);
      }
      sw.classList.remove('waiting');
    });
    parts = [
      h('dl', { 'data-k': 'dl' },
        h('dt', {}, t('tsDevice')), h('dd', {}, h('code', {}, ts.name || '—')),
        h('dt', {}, t('tsAddress')), h('dd', {}, h('code', {}, (ts.ips || []).join(', ') || '—')),
        ...(httpsOk ? [h('dt', { 'data-k': 'https-label' }, t('tsHttps')), https] : [])),
      ...(httpsOk ? [h('label', { class: 'check', 'data-k': 'switch' }, sw, h('span', {}, t('tsServe')))]
        : [h('div', { class: 'ts-state ts-note', 'data-k': 'note' }, h('p', { class: 'small' }, h('b', {}, t('tsHttpsOff')), ' ',
          ...linked('tsHttpsHow', 'https://login.tailscale.com/admin/dns', t('tsAdminDns'))), again())]),
      ...(ts.here ? [] : [h('p', { class: 'muted small', 'data-k': 'here' }, t('dbOnlyHere'))]),
    ];
  }
  // Only what comes or goes moves: the parts going fade out where they are, the box glides to its new height,
  // the parts coming fade in; the rest stays as it was (drawn again the same)
  const keys = (els) => new Set(els.flatMap((el) => [el, ...el.querySelectorAll('[data-k]')]).map((el) => el.dataset?.k).filter(Boolean));
  const before = keys([...box.children]), after = keys(parts);
  if (fade) await Promise.all([...box.querySelectorAll('[data-k]')].filter((el) => !after.has(el.dataset.k))
    .map((el) => el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-in', fill: 'forwards' }).finished));
  const from = box.offsetHeight;
  box.replaceChildren(...parts);
  if (!fade) return;
  if (Math.abs(box.offsetHeight - from) > .5) box.animate([{ height: `${from}px`, overflow: 'hidden' }, { height: `${box.offsetHeight}px`, overflow: 'hidden' }], { duration: 280, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  for (const el of box.querySelectorAll('[data-k]')) {
    if (!before.has(el.dataset.k)) el.animate([{ opacity: 0, transform: 'translateY(-3px)' }, { opacity: 1, transform: 'none' }], { duration: 240, delay: 80, easing: 'ease-out', fill: 'backwards' });
  }
}

// ---------- moving the database ----------
// "Change…": the operating system's Save dialog, on the server's computer (where this page is: see the server);
// chosen, the database moves there. No dialog there (a server with no screen): a field to type the path in.
async function openMove() {
  const button = $('#db-change');
  button.disabled = true;
  button.classList.add('busy');
  try {
    const { path } = await api('admin/database/pick', { method: 'POST', body: { title: t('dbLocation') } });
    if (path) await moveTo(path);
  } catch (err) {
    if (err.status !== 501) { toast(err.message); return; }
    $('#db-path').value = $('#db-where').textContent;
    say($('#db-msg'), '');
    fold($('#db-move'), true).then(() => { $('#db-path').focus(); $('#db-path').select(); });
  } finally {
    const b = $('#db-change'); // (drawn again if it moved)
    if (b) { b.disabled = false; b.classList.remove('busy'); }
  }
}
async function moveTo(path) {
  await api('admin/database', { method: 'POST', body: { path } });
  await info();
  // (the new place fades in where the old one was)
  $('#db-where').animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  toast(t('dbMoved'));
}
$('#db-cancel').addEventListener('click', () => fold($('#db-move'), false));
$('#db-path').addEventListener('input', () => say($('#db-msg'), ''));
$('#db-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const still = (on) => { for (const el of $('#db-form').querySelectorAll('input, button')) el.disabled = on; };
  still(true);
  try {
    await api('admin/database', { method: 'POST', body: { path: $('#db-path').value } }); // (checked first: errors stay by the field)
    await fold($('#db-move'), false);
    await info();
    $('#db-where').animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    toast(t('dbMoved'));
  } catch (err) { say($('#db-msg'), err.message, 'error'); }
  still(false);
});

// (shown once all of it's here: see reveal in pages.js)
try { await Promise.all([users(), settings(), invites(), hubs(), showBackups(), storage().catch(() => {}), info(), eventAccounts().then(() => events())]); } finally { await showPage(); }
// Kept up to date while it's looked at: every few seconds, and on coming back to it; not while a dialog's open
// or something's being typed (what changed moves as it does when done here)
// (live: told at once by the server, see live in pages.js; held off meanwhile: once that's over)
let refreshing = false, missed = null;
async function refresh() {
  if (document.hidden) return; // (on coming back: see below)
  if (refreshing || document.querySelector('dialog.modal') || document.activeElement?.matches('input:not([type=radio], [type=checkbox]), textarea')) {
    clearTimeout(missed); missed = setTimeout(refresh, 1000); return;
  }
  clearTimeout(missed);
  refreshing = true;
  // (the record: the page open, as it now is)
  try { await Promise.all([users(), settings(), invites(), hubs(), showBackups(), storage(), info(), eventAccounts().then(() => events())]); } catch { /* (the server away for a moment: next time) */ }
  refreshing = false;
}
setInterval(refresh, 60000); // (and now and then anyway)
// (this admin no longer one, or signed out, meanwhile: their own page, or signing in)
live({ admin: refresh, me: async () => { if (!(await api('me')).admin) location.replace('/account'); } });
addEventListener('focus', refresh);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
tailscaleView(); // (after: asking the computer takes a moment)
