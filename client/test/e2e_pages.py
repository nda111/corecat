"""The server's own pages with long names: nothing cut, nothing past its card, the page never scrolling sideways, at 360, 600, 768 and
1280 px, English and Korean (names of 40 letters, a long device, an IPv6 address, long hubs and files). The admin page, the account
page, signing in at the limit of accounts, connecting a hub, a link. SHOTS=<folder>: pictures, light and dark.
Run from corecat/: npm run test:client."""
import hashlib, json, os, pathlib, sqlite3, subprocess, sys, tempfile, time, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright
CORECAT = pathlib.Path(__file__).resolve().parents[2]
SHOTS = pathlib.Path(os.environ['SHOTS']) if os.environ.get('SHOTS') else None
PORT = 8781; SRV = f'http://127.0.0.1:{PORT}'
CHROME = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
DATA = tempfile.mkdtemp()
HUB = 'https://a-rather-long-name-for-a-hub.somewhere-on-the-internet.example.com'
SERVE = f"""
import sys; sys.path.insert(0, 'tests')
from plugins import tabcat_like, bibcat_like
from corecat import App, config as C
from corecat.server import create_app
import uvicorn
uvicorn.run(create_app(C.load({DATA!r}, port={PORT}, hub_origins='{HUB}'), apps=[tabcat_like.app, bibcat_like.app,
    App(name='dbcat', version='1.0.0.dev12+a.long.local.version.name', drive=True)]), port={PORT}, log_level='warning')
"""
EN, KO = 'Maximiliana-Konstantinopolitanskaya-Wolf', '김수한무거북이와두루미삼천갑자동방삭치치카포사리사리센타워리워리세브리깡무두셀라구름'[:40]
AGENT = 'Mozilla/5.0 (Linux; Android 15) SamsungBrowser/28.0'
IP6 = '2001:0db8:85a3:08d3:1319:8a2e:0370:7344'
fails = []


def check(c, m):
    print(('PASS ' if c else 'FAIL ') + m, flush=True)
    if not c: fails.append(m)


# what's cut, past its card or the page's side: [what, its words]
LOOK = """() => {
  const out = [], seen = (e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getClientRects().length
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push('the page scrolls sideways: ' + document.documentElement.scrollWidth)
  for (const e of document.body.querySelectorAll('*')) {
    if (!seen(e) || e.closest('svg, .info-tip, .sf-thumb, .qr, [inert]')) continue
    const cs = getComputedStyle(e), name = e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className ? '.' + String(e.className).split(' ').join('.') : ''), words = (e.textContent || '').trim().slice(0, 30)
    if (words && !e.matches('select, input') && cs.overflowX !== 'visible' && e.scrollWidth > e.clientWidth + 1 && e.clientWidth) out.push(`cut: ${name} "${words}" ${e.scrollWidth}>${e.clientWidth}`)
    if (!e.children.length && words.length > 8 && !e.matches('option') && e.getBoundingClientRect().width < 36) out.push(`squeezed: ${name} "${words}"`)
    const card = e.closest('.card')
    if (card && e !== card && words) { const r = e.getBoundingClientRect(), c = card.getBoundingClientRect(); if (r.width && (r.right > c.right + 1 || r.left < c.left - 1)) out.push(`past its card: ${name} "${words}" in ${e.parentElement.className || e.parentElement.id} at ${Math.round(r.left)}-${Math.round(r.right)}`) }
  }
  return [...new Set(out)] }"""

srv = subprocess.Popen(['uv', 'run', 'python', '-c', SERVE], cwd=CORECAT / 'server', env={**os.environ, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1'})
try:
    for _ in range(100):
        try: urllib.request.urlopen(SRV + '/api/core/server'); break
        except Exception: time.sleep(.3)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=str(CHROME))
        first = b.new_context(user_agent=AGENT)
        rq = first.request
        rq.post(SRV + '/api/core/setup', data={'username': 'boss', 'password': 'correct horse'})
        rq.post(SRV + '/api/core/login', data={'username': 'boss', 'password': 'correct horse'})
        for n in ('ann', 'ben', 'cho', 'dan', 'eve', 'fay'): rq.post(SRV + '/api/core/admin/users', data={'username': n, 'password': 'annpass99'})
        rq.post(SRV + '/api/core/admin/backups'); rq.post(SRV + '/api/core/admin/invites', data={'days': 7})
        # (a file with a long name in a folder, behind a link)
        data = b'x' * 2000; h = hashlib.sha256(data).hexdigest()
        space = next(s for s in rq.get(SRV + '/api/dbcat/store/spaces').json()['spaces'] if s['space'] == 'files')['root']['id']
        folder = rq.post(SRV + '/api/dbcat/store/folders', data={'parent': space, 'name': f'{EN} {KO}'}).json()
        u = rq.post(SRV + '/api/dbcat/store/uploads', data={'parent': folder['id'], 'name': f'{EN}_{KO}.final.pdf', 'size': 2000, 'blocks': [[h, 2000]], 'sha256': h}).json()
        rq.put(SRV + f"/api/dbcat/store/uploads/{u['upload']}/blocks/{h}", data=data, headers={'Content-Type': 'application/octet-stream'})
        rq.post(SRV + f"/api/dbcat/store/uploads/{u['upload']}/done", data={})
        link = rq.post(SRV + f"/api/dbcat/store/{folder['id']}/links", data={}).json()
        # (names longer than the pages take now, as an older server or a move from one may have: put in the database)
        db = sqlite3.connect(next(pathlib.Path(DATA).glob('*.db')))
        db.execute('update users set name = ? where username = ?', (EN, 'boss'))
        db.execute('update users set name = ?, username = ? where username = ?', (KO, EN.lower(), 'ann'))
        db.execute('update users set name = ?, username = ?, disabled = 1, admin = 1 where username = ?', (EN, KO, 'ben'))
        for kind, detail in (('login', ''), ('login_fail', ''), ('password', '')):
            db.execute('insert into events (at, user_id, username, kind, ip, agent, actor, detail, tried) select ?, id, username, ?, ?, ?, ?, ?, null from users where name = ?', (time.time(), kind, IP6, AGENT, KO, detail, KO))
        db.execute("insert into events (at, kind, ip, agent, tried, detail) values (?, 'login_fail', ?, ?, ?, '')", (time.time(), IP6, AGENT, KO + EN))
        db.execute("update events set ip = ?", (IP6,))
        db.execute('update users set last_seen = ?', (time.mktime((2025, 12, 28, 22, 58, 0, 0, 0, -1)),))  # (a long date and time)
        db.commit(); db.close()
        ask = f'{SRV}/connect?{urllib.parse.urlencode({"return": HUB + "/done", "state": "s", "challenge": "c" * 43})}'
        kept = first.storage_state()
        for lang in ('en', 'ko'):
            for w in (360, 600, 768, 1280):
                ctx = b.new_context(viewport={'width': w, 'height': 900}, locale='ko-KR' if lang == 'ko' else 'en-US', storage_state=kept, user_agent=AGENT)
                pg = ctx.new_page()
                for what, url, ready in (('admin', '/admin', '#events .event'), ('account', '/account', '#my-events .event'), ('link', '/link#' + link['token'], '.link-item')):
                    pg.goto('about:blank'); pg.goto(SRV + url); pg.wait_for_selector(ready); time.sleep(.8)
                    got = pg.evaluate(LOOK)
                    check(not got, f'{what}, {w} px, {lang}: nothing cut' + (f' {got[:6]}' if got else ''))
                    if SHOTS and (lang == 'ko' or what == 'admin'):
                        for look in ('light', 'dark') if lang == 'ko' else ('light',):
                            pg.emulate_media(color_scheme=look); time.sleep(.2)
                            pg.screenshot(path=str(SHOTS / f'{what}-{w}-{lang}-{look}.png'), full_page=True)
                        pg.emulate_media(color_scheme='light')
                ctx.close()
        # (the pickers: connecting a hub, and signing in with as many accounts here as may be)
        for n in ('cho', 'dan', 'eve', 'fay'): rq.post(SRV + '/api/core/login', data={'username': n, 'password': 'annpass99', 'add': True})
        db = sqlite3.connect(next(pathlib.Path(DATA).glob('*.db')))
        for n, long in (('cho', KO), ('dan', EN), ('eve', 'W' * 40)): db.execute('update users set name = ? where username = ?', (long, n))
        db.commit(); db.close()
        kept = first.storage_state()
        for w in (360, 1280):
            ctx = b.new_context(viewport={'width': w, 'height': 900}, locale='ko-KR', storage_state=kept)
            pg = ctx.new_page()
            for what, url in (('connect', ask), ('login', SRV + '/login?add=1')):
                pg.goto(url); time.sleep(1.5)
                got = pg.evaluate(LOOK); words = pg.evaluate("document.querySelectorAll('.pick-name, .choose-name').length")
                check(not got and words > 0, f'{what}, {w} px: nothing cut ({words} accounts)' + (f' {got[:6]}' if got else ''))
                if SHOTS: pg.screenshot(path=str(SHOTS / f'{what}-{w}.png'), full_page=True)
            ctx.close()
finally:
    srv.terminate(); srv.wait()
print('all passed' if not fails else f'{len(fails)} failed')
sys.exit(1 if fails else 0)
