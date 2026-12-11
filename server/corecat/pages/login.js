// Sign in, or (when the server lets anyone, or this link has an invitation in it) make an account
import { $, api, fold, go, h, morph, say, t, toast, reveal, tint } from './pages.js';

const GLIDE = 'cubic-bezier(.22, 1, .36, 1)';
// (less motion asked for, in the system's settings: changes come at once, nothing glides or fades)
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const calmly = (el, frames, opts) => (calm.matches ? null : el.animate(frames, opts));

// (the page shows in its fonts, if they come soon: nothing shifts after; the box comes up)
await main();
await reveal();
($('#username').value && !$('#username').closest('label').hidden ? $('#password') : $('#username')).focus(); // (once shown: a hidden field can't take focus; a remembered username: the password next)

async function main() {
  const params = new URLSearchParams(location.search);
  // (where to go after: a page of this server only, read as the browser reads it (so "/\\evil.com" and the like,
  // which browsers take for another site, don't pass), and kept to its path)
  const next = (() => {
    try { const u = new URL(params.get('next') || '/', location.origin); return u.origin === location.origin ? u.pathname + u.search + u.hash : '/'; }
    catch { return '/'; }
  })();
  // (signed in to connect a hub: that's the account to connect, so its connecting page asks straight away, no list first)
  const after = next.startsWith('/connect?') ? `${next}&signed=1` : next;
  const info = await api('server');
  // signing up: when anyone may, or by invitation (its code from the link, or typed); closed: never, links too
  const invite = info.signup === 'invite' ? params.get('invite') || '' : '';
  const canSignUp = info.signup === 'open' || info.signup === 'invite';
  // (from a hub's connecting page: Create an account, straight to making one)
  let signingUp = !!invite || (canSignUp && !!params.get('signup'));
  // the username remembered from last time (this browser, this server): filled in, the password next
  const REMEMBER = 'corecat:rememberId';
  const store = { get: () => { try { return localStorage.getItem(REMEMBER); } catch { return null; } },
    set: (v) => { try { if (v) localStorage.setItem(REMEMBER, v); else localStorage.removeItem(REMEMBER); } catch { /* storage unavailable */ } } };
  const remembered = store.get();
  if (remembered && !signingUp) { $('#username').value = remembered; $('#remember-id').checked = true; }
  $('#keep-row').hidden = !info.keep; // (the server keeps no one signed in: nothing to offer)
  // (adding another account, from the dashboard's Account: Back beside Sign in, to it; not signing up from here.
  // Only with an account signed in here already: the address alone, signed out, is the plain sign-in page)
  const signedInHere = (await api('accounts/here').catch(() => null))?.accounts?.length > 0;
  const adding = !!params.get('add') && signedInHere;
  $('#back-btn').hidden = !adding;
  $('#back-btn').addEventListener('click', () => go(params.get('next') ? next : '/')); // (back where it was come from: a hub's connecting page, say)
  $('#invite').value = invite;

  function mode() {
    $('#title').textContent = t(signingUp ? 'signUpTitle' : 'signInTitle');
    $('#go').textContent = t(signingUp ? 'signUp' : 'signIn');
    // (the other way, beside it: sign up from signing in, or back)
    $('#other').hidden = !canSignUp || (adding && !params.get('signup'));
    $('#other').textContent = t(signingUp ? 'signIn' : 'signUp');
    $('#again-row').hidden = !signingUp;
    $('#name-row').hidden = !signingUp;
    $('#invite-row').hidden = !signingUp || info.signup !== 'invite';
    $('#password').autocomplete = signingUp ? 'new-password' : 'current-password';
    $('#check-name').hidden = !signingUp;
    $('#forgot').hidden = signingUp;
    $('#login-opts').hidden = signingUp;
    checked('', false);
    // (the message line keeps the room the hints take: a message in their place doesn't change the box's size)
    $('#msg').style.minHeight = '';
    say($('#msg'), signingUp ? `${t('username')}: ${t('userHint')} · ${t('password')}: ${t('pwHint')}` : '');
    if (signingUp) $('#msg').style.minHeight = `${$('#msg').offsetHeight}px`;
  }

  // Signing up: is the username free? The button asks, then turns into a circle with the answer (green, a tick:
  // free; red, a cross: taken, or not a username: its tooltip says which). Clicked, the circle asks again;
  // typing turns it back into the button.
  const check = $('#check-name');
  let answer = '';
  function checked(state, animate = true, why = '') {
    const draw = () => {
      check.classList.remove('done', 'ok', 'bad', 'busy');
      check.style.width = '';
      if (state) { check.classList.add('done', state); check.style.width = `${check.offsetHeight}px`; }
    };
    if (animate && !check.hidden && state !== answer) morph(check, draw);
    else if (state && state === answer) { // (the same answer again: the mark draws again)
      check.classList.remove(state);
      void check.offsetWidth;
      check.classList.add(state);
    } else draw();
    answer = state;
    check.title = why;
    check.setAttribute('aria-label', why || t('checkUsername'));
  }
  check.addEventListener('click', async () => {
    const name = $('#username').value.trim();
    check.classList.add('busy');
    if (answer) check.animate([{ transform: 'scale(.86)' }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.34, 1.56, .64, 1)' });
    const r = await api(`username?name=${encodeURIComponent(name)}`).catch((e) => ({ error: e.message }));
    check.classList.remove('busy');
    if (r.error) return checked('bad', true, `${r.error} · ${t('checkAgain')}`);
    const why = t(!r.valid ? 'usernameBad' : r.free ? 'usernameFree' : 'errTaken');
    checked(r.free ? 'ok' : 'bad', true, `${why} · ${t('checkAgain')}`);
  });
  $('#username').addEventListener('input', () => { if (answer) checked(''); });
  mode();
  // (sent here from the dashboard, its sign-in ended: run out (as after a laptop's sleep), or signed out elsewhere)
  if (params.has('expired')) say($('#msg'), t('expired'), 'error');

  // From signing in to signing up, or back: the box's top stays where it is (see pin) and only its bottom grows or
  // shrinks, as the rows that come fold open and the ones that go fold shut (the box follows them: nothing of its
  // own to animate). Switched again midway: each row turns back from where it is.
  $('#other').addEventListener('click', () => { switchTo(!signingUp); $('#username').focus(); });
  const ROWS = ['#name-row', '#again-row', '#invite-row', '#login-opts', '#forgot', '#msg'].map((s) => $(s));
  const BOX = ['height', 'minHeight', 'marginTop', 'marginBottom', 'paddingTop', 'paddingBottom', 'opacity'];
  const LINE = BOX.filter((k) => k !== 'opacity');
  const SIDE = ['width', 'marginLeft', 'paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth', 'opacity']; // (the Check button, beside the username)
  const shut = (keys) => Object.fromEntries(keys.map((k) => [k, k === 'opacity' ? 0 : k === 'marginLeft' ? '-8px' : '0px'])); // (-8px: the row's gap goes with it)
  const measure = (el, keys) => { const cs = getComputedStyle(el); return Object.fromEntries(keys.map((k) => [k, cs[k]])); };
  let folding = [];
  function switchTo(up) {
    // (the message line is never hidden: its words fade on their own (say, and below), so it only grows or shrinks)
    const parts = [...ROWS.map((el) => [el, el.id === 'msg' ? LINE : BOX]), [check, SIDE]];
    const msg = $('#msg'), said = msg.textContent;
    const before = new Map(parts.map(([el, keys]) => [el, el.hidden ? null : measure(el, keys)])); // (as they are now: midway too)
    for (const f of folding) f.stop();
    folding = [];
    pin();
    const words = [$('#title'), $('#go'), $('#other')];
    const were = words.map(shownText);
    signingUp = up;
    mode();
    words.forEach((el, i) => crossfade(el, were[i]));
    if (calm.matches) return;
    const card = $('#form'), tall = () => card.getBoundingClientRect().height;
    const runs = [];
    for (const [el, keys] of parts) {
      const was = before.get(el), shown = !el.hidden;
      if (!was && !shown) continue;
      // (the message line keeps its room: min-height let go while it glides, so it can go below it)
      const loose = keys !== SIDE ? { minHeight: '0px' } : {};
      const from = { ...(was || shut(keys)), ...loose }, to = { ...(shown ? measure(el, keys) : shut(keys)), ...loose };
      if (was && shown && keys.every((k) => from[k] === to[k])) continue;
      el.hidden = false; // (going: shown until folded shut)
      el.style.overflow = 'clip';
      runs.push({ el, keys, from, to, shown, closed: [!was, !shown] });
    }
    // A row folded shut (none tall, no margins) still parts the margins around it, which collapse into one when it's
    // not there: what it adds so, taken off its top margin, so the box neither jumps as it starts nor as it ends.
    const play = () => runs.map((r) => r.el.animate([r.from, r.to], { duration: 300, easing: GLIDE }));
    let anims = play();
    for (const [end, at] of [[0, 0], [1, 299.9]]) {
      for (const a of anims) { a.pause(); a.currentTime = at; }
      for (const r of runs) {
        if (r.keys === SIDE || !r.closed[end]) continue;
        const h = tall();
        r.el.hidden = true;
        const extra = h - tall();
        r.el.hidden = false;
        if (Math.abs(extra) > .05) (end ? r.to : r.from).marginTop = `${-extra}px`;
      }
    }
    for (const a of anims) a.cancel();
    anims = play();
    // (the hints going: they fade out as the line shrinks, then they're gone)
    if (said && !msg.textContent) {
      msg.textContent = said;
      const fade = msg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-out', fill: 'forwards' });
      const gone = () => { if (msg.textContent === said) msg.textContent = ''; fade.cancel(); };
      fade.finished.then(gone, () => {});
      folding.push({ stop: () => { fade.cancel(); if (msg.textContent === said && !signingUp) msg.textContent = ''; } });
    }
    runs.forEach((r, i) => {
      const done = () => { r.el.style.overflow = ''; r.el.hidden = !r.shown; };
      folding.push({ stop: () => { anims[i].cancel(); done(); } });
      anims[i].finished.then(done, () => {});
    });
  }

  // A title or a button's words, changed: the old ones fade out as the new ones fade in, in the same place (both
  // stacked in one grid cell, as wide as the wider) until the old are gone.
  function shownText(el) { return el.querySelector(':scope > .xfade > span')?.textContent ?? el.textContent; }
  function crossfade(el, old) {
    const now = el.textContent;
    if (calm.matches || !old || old === now) return;
    const stack = h('span', { class: 'xfade' }, h('span', {}, now), h('span', { 'aria-hidden': 'true' }, old));
    el.replaceChildren(stack);
    const ease = { duration: 260, easing: 'ease-out' };
    stack.firstChild.animate([{ opacity: 0 }, { opacity: 1 }], ease);
    stack.lastChild.animate([{ opacity: 1 }, { opacity: 0 }], { ...ease, fill: 'forwards' })
      .finished.then(() => { if (stack.parentNode === el) el.textContent = now; }, () => {});
  }

  // The page lays the box out in the middle, top to bottom; once it changes size here (signing up, two-step sign-in),
  // it's laid out from the top instead, where it is now, so the box's top edge stays put and only its bottom moves.
  // (The window resized: in the middle again.)
  let pinned = false;
  function pin() {
    if (pinned) return;
    const wrap = $('.wrap'), brand = $('.brand'), was = brand.getBoundingClientRect().top;
    wrap.style.justifyContent = 'flex-start';
    wrap.style.paddingTop = `${brand.offsetTop - wrap.offsetTop}px`;
    // (offsetTop is in whole pixels: the rest made up, to the fraction; still rising in, it moves as much both times)
    wrap.style.paddingTop = `${brand.offsetTop - wrap.offsetTop + was - brand.getBoundingClientRect().top}px`;
    pinned = true;
  }
  addEventListener('resize', () => {
    if (!pinned) return;
    const wrap = $('.wrap');
    wrap.style.justifyContent = wrap.style.paddingTop = '';
    pinned = false;
  });

  // As many accounts signed in here as there may be: which one to sign out of first (else the oldest would go
  // without a word). Until one's picked, the form waits.
  const fields = () => $('#form').querySelectorAll('input, #go, #other, #check-name, .pw-eye');
  const here = await api('accounts/here').catch(() => null);
  if (here && here.accounts.length >= here.max) {
    for (const el of fields()) el.disabled = true;
    $('#choose-text').textContent = t('chooseText', { n: here.max });
    const photo = (a) => tint(h('span', { class: 'avatar' }, a.avatar ? h('img', { src: a.avatar, alt: '' }) : [...a.username][0].toUpperCase()), a.color);
    $('#choose-list').replaceChildren(...here.accounts.map((a) => h('button', { type: 'button', class: 'choose-row', onclick: async (e) => {
      const row = e.currentTarget;
      for (const b of $('#choose-list').children) b.disabled = true;
      try { await api('accounts/logout', { method: 'POST', body: { id: a.id } }); } catch (err) { toast(err.message); for (const b of $('#choose-list').children) b.disabled = false; return; }
      row.classList.add('out');
      toast(t('signedOutOf', { name: a.username }));
      await fold($('#choose'), false);
      for (const el of fields()) el.disabled = false;
      $('#username').focus();
    } }, photo(a), h('span', { class: 'choose-name' }, a.name || a.username), h('span', { class: 'choose-out' }, t('chooseSignOut')))));
    $('#choose').hidden = false;
  }

  // Sending: the fields and buttons go still (fading) until the answer; nothing to read meanwhile
  const still = (on) => { for (const el of $('#form').querySelectorAll('input, button')) el.disabled = on; };
  // Two-step sign-in on for the account: the password right, the box turns to asking for the code (the app's,
  // or a recovery code); Start again goes back to the password
  let ticket = null, recovery = false;
  function codeStep(on) {
    pin();
    const card = $('#form'), from = card.offsetHeight;
    for (const el of [$('#username').closest('label'), $('#password').closest('label'), $('#forgot'), $('#login-opts')]) el.hidden = on;
    $('#other').hidden = on || !canSignUp || adding;
    $('#code-step').hidden = !on;
    $('#title').textContent = t(on ? 'codeTitle' : 'signInTitle');
    $('#go').textContent = t(on ? 'codeGo' : 'signIn');
    say($('#msg'), '');
    if (!on) { ticket = null; setRecovery(false); }
    const to = card.offsetHeight;
    if (!calm.matches) {
      card.style.overflow = 'clip';
      card.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 340, easing: GLIDE }).finished.then(() => { card.style.overflow = ''; }, () => {});
    }
    for (const el of [$('#title'), on ? $('#code-step') : $('#username').closest('label')]) calmly(el, [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: GLIDE });
    (on ? $('#code') : $('#password')).focus();
  }
  function setRecovery(on) {
    recovery = on;
    $('#code').value = '';
    $('#code').inputMode = on ? 'text' : 'numeric';
    $('#code').placeholder = on ? 'xxxx-xxxx-xxxx' : '123456';
    $('#code-text').textContent = t(on ? 'recoveryText' : 'codeText');
    $('#code-label').textContent = t(on ? 'recoveryLabel' : 'codeLabel');
    $('#use-recovery').textContent = t(on ? 'useApp' : 'useRecovery');
    calmly($('#code-text'), [{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
  }
  $('#use-recovery').addEventListener('click', () => { setRecovery(!recovery); $('#code').focus(); });
  $('#code-back').addEventListener('click', () => { $('#password').value = ''; codeStep(false); });
  $('#code').addEventListener('input', () => say($('#msg'), ''));

  $('#form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = $('#username').value.trim(), password = $('#password').value;
    if (signingUp && password !== $('#again').value) return say($('#msg'), t('mismatch'), 'error');
    still(true);
    try {
      if (signingUp) {
        // made: not signed in yet. Signing in follows here, the new username in place, the password to type
        await api('signup', { method: 'POST', body: { username, password, name: $('#name').value, invite: $('#invite').value.trim() } });
        still(false);
        for (const id of ['#password', '#again', '#invite', '#name']) $(id).value = '';
        switchTo(false);
        say($('#msg'), t('accountMade'), 'ok');
        $('#password').focus();
        return;
      }
      if (ticket) { // (the second step)
        await api('login/code', { method: 'POST', body: { ticket, code: $('#code').value } });
        return go(after, true);
      }
      store.set($('#remember-id').checked ? username : null);
      const r = await api('login', { method: 'POST', body: { username, password, keep: info.keep && $('#keep').checked } });
      if (r?.need === 'code') { still(false); ticket = r.ticket; return codeStep(true); }
      go(after, true);
    } catch (err) {
      still(false);
      say($('#msg'), err.message, 'error');
    }
  });
}
