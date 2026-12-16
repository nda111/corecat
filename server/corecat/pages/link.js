// What a link to files opens (storage: routes/files.py), for anyone with the link: /link#<token>. A password first if it has one;
// then the file (its name, size, a download), or the folder (what's in it, its folders opened in place, back by the path above).
// A download goes by a signed address asked for here (the password checked once, never in an address); locked files aren't shown.
import { $, h, t, say, reveal, date, bytes } from './pages.js';

const token = decodeURIComponent(location.hash.slice(1));
let password = '';
let path = []; // (ids from the link's folder down to the one shown, and their names)

async function ask(method, sub, body, query = '') {
  const r = await fetch(`/api/core/links/${encodeURIComponent(token)}${sub}${query}`, {
    method, credentials: 'omit', cache: 'no-store',
    headers: { ...(password && { 'X-Link-Password': password }), ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }).catch(() => ({ ok: false, status: 0, json: async () => null }));
  const data = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(r.status === 0 ? t('errOffline') : data?.detail || String(r.status)), { status: r.status });
  return data;
}

// (the look of the app the link is from, its name, colour and logo: a link to a dbcat file looks as dbcat does, not as the server's
// own pages)
async function dressed() {
  const r = await fetch(`/api/core/links/${encodeURIComponent(token)}/about`, { credentials: 'omit', cache: 'no-store' }).catch(() => null);
  const a = r?.ok ? await r.json().catch(() => null) : null;
  if (!a?.app) return;
  const root = document.documentElement;
  if (a.color) {
    root.style.setProperty('--accent', `light-dark(${a.color[0]}, ${a.color[1]})`);
    root.style.setProperty('--on-accent', 'light-dark(#ffffff, #000000)');
  }
  const logo = $('.brand .logo');
  if (a.logo) {
    root.removeAttribute('data-nologo');
    logo.style.webkitMaskImage = logo.style.maskImage = `url(${a.logo})`;
  } else logo.hidden = true;
  $('#brand-name').textContent = a.app;
  document.title = a.app;
  if (a.repo) { $('#foot-source').href = `https://github.com/${a.repo}`; }
  const icon = document.querySelector('link[rel=icon]');
  if (icon && a.logo) icon.href = a.logo;
}

const show = (id) => { for (const x of ['ask', 'shown', 'gone']) $(`#${x}`).hidden = x !== id; };

async function open() {
  let n;
  try {
    n = await ask('GET', '', undefined, path.length ? `?path=${path.map((p) => p.id).join('/')}` : '');
  } catch (e) {
    if (e.status === 401 || e.status === 429) {
      show('ask');
      if (password) say($('#pw-msg'), t(e.status === 429 ? 'linkPwWait' : 'linkPwWrong'), 'error');
      $('#pw').focus();
    } else if (e.status === 404) show('gone');
    else { show('shown'); say($('#msg'), e.message, 'error'); }
    return;
  }
  show('shown');
  $('#title').textContent = n.name;
  document.title = `${n.name} · ${document.title.split(' · ').pop()}`;
  const crumbs = $('#crumbs');
  crumbs.replaceChildren();
  crumbs.hidden = !path.length;
  if (path.length) {
    const steps = [{ name: t('linkTop'), at: 0 }, ...path.slice(0, -1).map((p, i) => ({ name: p.name, at: i + 1 }))];
    steps.forEach((s, i) => {
      if (i) crumbs.append(' / ');
      crumbs.append(h('button', { type: 'button', class: 'link-btn', onclick: () => { path = path.slice(0, s.at); open(); } }, s.name));
    });
  }
  const file = n.kind === 'file';
  $('#shown').classList.toggle('wide', !file); // (a folder's list wide; one file, a card of its own size)
  $('#about').textContent = file ? `${bytes(n.size)} · ${date(n.changed)}` : '';
  $('#file-row').hidden = !file;
  $('#list').hidden = file || !n.nodes?.length;
  $('#empty').hidden = file || !!n.nodes?.length;
  if (file) { $('#get').onclick = () => download(path.map((p) => p.id)); return; }
  $('#list').replaceChildren(...n.nodes.map((x) => h('li', { class: 'link-item' },
    x.kind === 'folder'
      ? h('button', { type: 'button', class: 'link-btn link-name', onclick: () => { path = [...path, { id: x.id, name: x.name }]; open(); } }, `${x.name}/`)
      : h('span', { class: 'link-name' }, x.name),
    h('span', { class: 'muted small' }, x.kind === 'file' ? bytes(x.size) : ''),
    x.kind === 'file' ? h('button', { type: 'button', class: 'btn', onclick: () => download([...path.map((p) => p.id), x.id]) }, t('linkDownload')) : null,
  )));
}

async function download(ids) {
  try {
    const r = await ask('POST', '/url', { path: ids });
    location.assign(`${r.path}?download=1`);
  } catch (e) { say($('#msg'), e.status === 404 ? t('linkFileGone') : e.message, 'error'); }
}

$('#ask').addEventListener('submit', (e) => { e.preventDefault(); password = $('#pw').value; say($('#pw-msg'), ''); open(); });
addEventListener('hashchange', () => location.reload());
if (!token) show('gone');
else { await dressed(); await open(); }
reveal();
