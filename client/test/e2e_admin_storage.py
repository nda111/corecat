"""The admin page's Storage, in Chromium: the server's figures, the defaults changed (a number, no limit), an account's own quota
(the server's default, so many GB, no limit), the files' copy folder (refused: not a full path, or inside the store), the upkeep run
from the page; English and Korean, light and dark (SHOTS=<folder>: pictures of it). Run from corecat/: npm run test:client."""
import json, os, pathlib, subprocess, sys, tempfile, time, urllib.request, hashlib
from playwright.sync_api import sync_playwright
CORECAT = pathlib.Path(__file__).resolve().parents[2]
SHOTS = pathlib.Path(os.environ['SHOTS']) if os.environ.get('SHOTS') else None
PORT = 8780; SRV = f'http://127.0.0.1:{PORT}'
CHROME = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
DATA = tempfile.mkdtemp()
SERVE = f"""
import sys; sys.path.insert(0, 'tests')
from plugins import tabcat_like, bibcat_like
from corecat import config as C
from corecat.server import create_app
import uvicorn
import pathlib
from corecat import App
web = pathlib.Path({DATA!r}) / 'dbcat-web' / 'icons'; web.mkdir(parents=True)
(web / 'logo.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="15" rx="3"/></svg>')
dbcat = App(name='dbcat', version='1.0.0', drive=True, web=str(web.parent))
pdfcat = App(name='pdfcat', version='2.0.6')
uvicorn.run(create_app(C.load({DATA!r}, port={PORT}), apps=[tabcat_like.app, bibcat_like.app, pdfcat, dbcat]), port={PORT}, log_level='warning')
"""
srv = subprocess.Popen(['uv', 'run', 'python', '-c', SERVE], cwd=CORECAT / 'server', env={**os.environ, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1'})
fails = []
def check(c, m):
    print(('PASS ' if c else 'FAIL ') + m, flush=True)
    if not c: fails.append(m)
try:
    for _ in range(100):
        try: urllib.request.urlopen(SRV + '/api/core/server'); break
        except Exception: time.sleep(.3)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=str(CHROME))
        ctx = b.new_context(viewport={'width': 1100, 'height': 900})
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: print('  [page error]', e))
        r = pg.request.post(SRV + '/api/core/setup', data={'username': 'boss', 'password': 'correct horse'})
        pg.request.post(SRV + '/api/core/login', data={'username': 'boss', 'password': 'correct horse'})
        pg.request.post(SRV + '/api/core/admin/users', data={'username': 'ann', 'password': 'annpass99'})
        data = os.urandom(3 * 1024 * 1024)
        h = hashlib.sha256(data).hexdigest()
        u = pg.request.post(SRV + '/api/bibcat/store/uploads', data={'name': 'paper.pdf', 'size': len(data), 'blocks': [[h, len(data)]], 'sha256': h}).json()
        pg.request.put(SRV + f"/api/bibcat/store/uploads/{u['upload']}/blocks/{h}", data=data, headers={'Content-Type': 'application/octet-stream'})
        u_node = pg.request.post(SRV + f"/api/bibcat/store/uploads/{u['upload']}/done", data={}).json()['id']
        pg.goto(SRV + '/admin')
        pg.wait_for_selector('#store-accounts tr')
        sec = pg.locator('section:has(#store-sum)')
        sec.scroll_into_view_if_needed(); time.sleep(.6)
        if SHOTS: sec.screenshot(path=str(SHOTS / 'admin-storage-light.png'))
        check('3.0 MB' in pg.text_content('#store-sum'), f"summary: {pg.text_content('#store-sum')}")
        check(pg.input_value('#store-quota') == '5' and pg.input_value('#store-trash') == '30', 'defaults shown (5 GB, 30 days)')
        ann = pg.locator('#store-accounts tr', has_text='ann')
        ann.locator('.store-pick-btn').click(); pg.locator('#row-menu button', has_text='No limit').click()
        pg.wait_for_function("() => [...document.querySelectorAll('#store-accounts tr')].some(r => r.textContent.includes('ann') && /No limit/.test(r.cells[1].textContent))")
        acc = {a['username']: a for a in pg.request.get(SRV + '/api/core/admin/storage').json()['accounts']}
        check(acc['ann']['quota'] == -1, f"ann's quota, picked from the menu: none ({acc['ann']['quota']})")
        time.sleep(.6)  # (the menu just shut: its button's next press within half a second is the one that shut it)
        ann.locator('.store-pick-btn').click(); pg.locator('#row-menu button', has_text='GB').click()
        pg.wait_for_selector('#store-accounts tr:has-text("ann") .store-gb-wrap:not([hidden])')
        box = ann.locator('.store-gb-wrap').bounding_box(); btn = ann.locator('.store-pick-btn').bounding_box()
        check(box['x'] < btn['x'] and ann.locator('input.store-gb').input_value() == '5', f"GB: a number box at its left, from the server's default ({ann.locator('input.store-gb').input_value()})")
        time.sleep(.6)
        acc = {a['username']: a for a in pg.request.get(SRV + '/api/core/admin/storage').json()['accounts']}
        check(acc['ann']['quota'] == 5 * 1024 ** 3, f"saved at once: 5 GB ({acc['ann']['quota']})")
        ann.locator('input.store-gb').fill('12'); ann.locator('input.store-gb').dispatch_event('change')
        time.sleep(1.5)
        acc = {a['username']: a for a in pg.request.get(SRV + '/api/core/admin/storage').json()['accounts']}
        check(acc['ann']['quota'] == 12 * 1024 ** 3, f"ann: 12 GB ({acc['ann']['quota']})")
        hs = ann.evaluate("r => [r.querySelector('.store-gb-wrap .stepper').getBoundingClientRect().height, r.querySelector('.store-pick-btn').getBoundingClientRect().height]")
        check(abs(hs[0] - hs[1]) < 1, f'the number box and the menu: one height ({hs})')
        gap = pg.evaluate("document.querySelector('.sub-title').getBoundingClientRect().top - document.querySelector('#store-backup-form').getBoundingClientRect().bottom")
        check(gap < 48, f'no wide room above Each account ({gap:.0f}px)')
        check(pg.evaluate("getComputedStyle(document.querySelector('.store-accounts-box')).maxHeight") == '340px', 'the accounts in a box of their own (scrolls, never grows without end)')
        pg.check('#store-unlimited'); time.sleep(.8)
        check(pg.request.get(SRV + '/api/core/admin/storage').json()['settings']['store_quota'] == -1 and pg.is_disabled('#store-quota'), 'the default: no limit')
        pg.uncheck('#store-unlimited'); time.sleep(.8)
        pg.fill('#store-trash', '7'); pg.dispatch_event('#store-trash', 'change'); time.sleep(1.5)
        st = pg.request.get(SRV + '/api/core/admin/storage').json()['settings']
        check(st['store_quota'] == 5 * 1024 ** 3 and st['store_trash_days'] == 7, f'back to 5 GB; trash 7 days ({st["store_quota"]}, {st["store_trash_days"]})')
        pg.fill('#store-backup', 'relative/path'); pg.click('#store-backup-form button'); time.sleep(.6)
        check('full path' in pg.text_content('#store-msg'), f"a backup folder not a full path: refused ({pg.text_content('#store-msg')})")
        pg.fill('#store-backup', pg.text_content('#store-path') + '/x'); pg.click('#store-backup-form button'); time.sleep(.6)
        check('storage itself' in pg.text_content('#store-msg'), f"inside the store: refused ({pg.text_content('#store-msg')})")
        pg.fill('#store-backup', DATA + '/store-copy'); pg.click('#store-backup-form button'); time.sleep(.6)
        pg.click('#store-jobs'); pg.wait_for_selector('#store-last:not(:empty)'); time.sleep(.5)
        check(pathlib.Path(DATA, 'store-copy').exists() and 'Last tidied' in pg.text_content('#store-last'), f"jobs run from the page; files copied ({pg.text_content('#store-last')})")
        if SHOTS: sec.screenshot(path=str(SHOTS / 'admin-storage-light2.png'))
        # (promised to the accounts, between used and free; more than the disk has: said)
        sm = pg.text_content('#store-sum')
        check('promised to 2 accounts' in sm and sm.index('used') < sm.index('promised') < sm.index('free'), f'used, promised, free, in that order ({sm})')
        boss_id = next(a['id'] for a in pg.request.get(SRV + '/api/core/admin/storage').json()['accounts'] if a['username'] == 'boss')
        pg.request.put(SRV + f'/api/core/admin/users/{boss_id}/quota', data={'quota': 900 * 1024 ** 4})
        pg.reload(); pg.wait_for_selector('#store-over')
        check('More than the disk' in pg.text_content('#store-over'), 'more promised than the disk has: said, not refused')
        pg.request.put(SRV + f'/api/core/admin/users/{boss_id}/quota', data={'quota': None})
        pg.reload(); pg.wait_for_selector('#store-accounts tr'); time.sleep(.8)
        # (the computer's disks, to keep the files on one)
        pg.click('#store-move-open'); pg.wait_for_selector('#store-disks .disk'); time.sleep(.4)
        ds = pg.request.get(SRV + '/api/core/admin/storage/disks').json()['disks']
        check(len(ds) >= 1 and sum(d['current'] for d in ds) == 1 and all(d['size'] >= d['free'] > 0 for d in ds), f"this computer's disks ({[d['mount'] for d in ds]})")
        check(pg.locator('.disk').count() == len(ds) and pg.locator('.disk.no input:disabled').count() >= 1, 'each to pick, the one the files are on not')
        if SHOTS: pg.locator('section:has(#store-sum)').screenshot(path=str(SHOTS / 'admin-disks.png'))
        pg.click('#store-move-cancel'); time.sleep(.4)
        # (the apps it hosts: three to a row, each with its logo in its colour)
        grid = pg.locator('.app-grid')
        grid.scroll_into_view_if_needed(); time.sleep(.3)
        cards = grid.locator('.app-card').evaluate_all('cs => cs.map(c => [c.dataset.app, Math.round(c.getBoundingClientRect().top)])')
        rows = sorted({t for _, t in cards})
        check(len(cards) == 4 and len(rows) == 2 and sum(1 for _, t in cards if t == rows[0]) == 3, f'the apps: three to a row, the fourth on the next ({cards})')
        top = pg.evaluate("(() => { const dd = document.querySelector('dd:has(> .app-grid)'), dt = dd.previousElementSibling, name = dd.querySelector('.app-name'); return [dt.getBoundingClientRect().top + parseFloat(getComputedStyle(dt).paddingTop), name.getBoundingClientRect().top] })()")
        check(abs(top[0] - top[1]) < 4, f'the Apps label: level with the first row of cards ({top})')
        gap = pg.evaluate("document.querySelector('#store-jobs').getBoundingClientRect().top - document.querySelector('.store-accounts-box').getBoundingClientRect().bottom")
        check(gap >= 14, f'room above Tidy and check now ({gap:.0f}px)')
        icon = grid.locator('[data-app=dbcat] .app-icon')
        check(icon.evaluate("e => e.getBoundingClientRect().width") > 20, "dbcat's icon: there, drawn (not hidden by the server pages' own .logo rule)")
        check('logo.svg' in icon.evaluate("e => getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage") and icon.evaluate("e => getComputedStyle(e).backgroundColor") == 'rgb(29, 95, 191)',
              "dbcat's card: its logo, in its blue")
        check(grid.locator('[data-app=pdfcat] .app-icon').evaluate("e => getComputedStyle(e).color") == 'rgb(211, 21, 16)', "pdfcat's (no logo here): its letter, in its red")
        time.sleep(1)
        if SHOTS: grid.screenshot(path=str(SHOTS / 'admin-apps.png'))
        # (moving the files: from the server's own computer (127.0.0.1 here); refused where they are; then to another folder)
        before = pg.text_content('#store-path')
        pg.click('#store-move-open'); pg.fill('#store-move-path', before + '/inner'); pg.click('#store-move-form button[type=submit]')
        pg.click('dialog.modal .btn.primary')
        pg.wait_for_selector('#store-move-msg:not(:empty)')
        check('around it' in pg.text_content('#store-move-msg'), f"into where they are: refused ({pg.text_content('#store-move-msg')})")
        to = DATA + '/moved-files'
        pg.fill('#store-move-path', to); pg.click('#store-move-form button[type=submit]')
        pg.click('dialog.modal .btn.primary')
        pg.wait_for_selector('#store-move-msg:has-text("Moved to")', timeout=20000)
        check(pg.text_content('#store-path') == to, f"moved: shown where they are now ({pg.text_content('#store-path')})")
        got = pg.request.get(SRV + f"/api/bibcat/store/{u_node}/content")
        check(got.status == 200 and got.body() == data, 'the file reads the same from there')
        check('store = ' in pathlib.Path(DATA, 'config.toml').read_text(), 'kept in config.toml (the next start finds it)')
        if SHOTS: sec.screenshot(path=str(SHOTS / 'admin-storage-moved.png'))
        ko = b.new_context(viewport={'width': 1100, 'height': 900}, locale='ko-KR', color_scheme='dark')
        k = ko.new_page()
        k.request.post(SRV + '/api/core/login', data={'username': 'boss', 'password': 'correct horse'})
        k.goto(SRV + '/admin'); k.wait_for_selector('#store-accounts tr')
        s2 = k.locator('section:has(#store-sum)'); s2.scroll_into_view_if_needed(); time.sleep(.6)
        if SHOTS: s2.screenshot(path=str(SHOTS / 'admin-storage-dark-ko.png'))
        # (on a phone: no wider than the screen, every row's menu on it, a label over its value)
        phone = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        ph = phone.new_page()
        ph.request.post(SRV + '/api/core/login', data={'username': 'boss', 'password': 'correct horse'})
        ph.goto(SRV + '/admin'); ph.wait_for_selector('#store-accounts tr'); time.sleep(.8)
        check(ph.evaluate('document.documentElement.scrollWidth') <= 390, f"on a phone: the page no wider than the screen ({ph.evaluate('document.documentElement.scrollWidth')})")
        rights = ph.evaluate("[...document.querySelectorAll('#users .more')].map(e => Math.round(e.getBoundingClientRect().right))")
        check(rights and max(rights) <= 390, f"...each account's menu on the screen ({rights})")
        segs = ph.evaluate("[...document.querySelectorAll('#users .seg')].map(e => Math.round(e.getBoundingClientRect().right))")
        check(len(segs) > 1 and max(segs) - min(segs) <= 1, f"...the roles lined up, one's own row (no menu) too ({segs})")
        dt, dd = ph.evaluate("(() => { const dt = document.querySelector('#info dt'), dd = dt.nextElementSibling; return [dt.getBoundingClientRect().bottom, dd.getBoundingClientRect().top] })()")
        check(dd >= dt - 1, '...a label over its value, not beside it')
        if SHOTS: ph.screenshot(path=str(SHOTS / 'admin-phone.png'), full_page=True)
        phone.close()
        b.close()
finally:
    srv.terminate()
print('all passed' if not fails else f'{len(fails)} failed')
sys.exit(1 if fails else 0)
