"""The product's command (manage.py), against a running server on this computer: what's there, an app turned off and on
(the server seeing it with no restart), updates said, the service's commands as the installer names them, Korean words.

Run: uv run python tests/test_manage.py"""
import contextlib
import io
import json
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

sys.path.insert(0, 'tests')
from plugins import bibcat_like, tabcat_like  # noqa: E402
import uvicorn  # noqa: E402
from corecat import config as C, manage, updates  # noqa: E402
from corecat.server import create_app  # noqa: E402

failed = []
PORT = 8792


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


APPS = [tabcat_like.app, bibcat_like.app]
tabcat_like.app.repo = None
DATA = tempfile.mkdtemp()
cfg = C.load(DATA, port=PORT, name='hubcat')
srv = uvicorn.Server(uvicorn.Config(create_app(cfg, apps=APPS), host='127.0.0.1', port=PORT, log_level='warning'))
threading.Thread(target=srv.run, daemon=True).start()
for _ in range(50):
    if srv.started:
        break
    time.sleep(.1)


def run(*argv, lang='en'):
    """The command, its output and its exit"""
    out, code = io.StringIO(), 0
    with contextlib.redirect_stdout(out):
        try:
            manage.main([*argv, '--data-dir', DATA, '--lang', lang], name='hubcat', defaults={'port': PORT}, apps=APPS,
                        services={'systemd': 'hubcat-server', 'launchd': 'com.ghyeok.hubcat-server', 'windows': 'hubcat server'})
        except SystemExit as e:
            code = e.code
    return out.getvalue(), code


def status_of(path):
    try:
        return urllib.request.urlopen(f'http://127.0.0.1:{PORT}{path}', timeout=3).status
    except urllib.error.HTTPError as e:
        return e.code


# ---------- what's there ----------
updates.configure(version='9.9.9')
out, _ = run('status', '--json')
s = json.loads(out)
check(s['server']['running'] and s['version'] == '9.9.9' and s['server']['product'] == '9.9.9' and s['corecat'] == s['server']['corecat'],
      f"status: the server runs here, the product's version and corecat's ({s['server']})")
check({a['name']: a['state'] for a in s['apps']} == {'tabcat': 'on', 'bibcat': 'on'} and s['data_dir'] == str(cfg.data_dir), f"each app, on; the data folder ({s['apps']})")
out, _ = run('status')
check('hubcat server' in out and 'running at http://127.0.0.1' in out and 'bibcat' in out, f'status, for a person ({out.splitlines()[:2]})')
out, _ = run()  # (no terminal here: the status)
check('hubcat server' in out, 'nothing asked, and no terminal (a pipe, docker exec without -t): the status')

# ---------- an app turned off and on, the running server seeing it ----------
check(status_of('/api/bibcat/files') == 401, "(bibcat's API there: asks for a sign-in)")
out, code = run('apps', 'off', 'bibcat')
check(code == 0 and 'bibcat is turned off' in out, f'apps off bibcat: said so ({out.strip()} {code})')
time.sleep(1.2)
check(status_of('/api/bibcat/files') == 503 and status_of('/api/tabcat/tabs') in (401, 200), "the running server: bibcat's API turned off within a second, no restart; tabcat's as it was")
out, _ = run('apps')
check('bibcat\t' in out and '\toff' in out.split('bibcat\t')[1].splitlines()[0], f'apps: bibcat off ({out.strip()})')
import sqlite3  # noqa: E402
ev = sqlite3.connect(cfg.db_path).execute("select kind, actor, detail from events where kind in ('app_off', 'app_on') order by id").fetchall()
check(ev and ev[-1] == ('app_off', 'hubcat command', 'bibcat'), f'in the security record, as the command ({ev})')
out, _ = run('apps', 'on', 'bibcat')
time.sleep(1.2)
check('on again' in out and status_of('/api/bibcat/files') == 401, 'apps on bibcat: as it was')
out, code = run('apps', 'off', 'nothere')
check(code and 'No app nothere' in str(code), f'no such app: said, and a failure ({code})')

# ---------- updates ----------
updates.configure(version='9.9.9')
updates.REPO = None
updates._cache.update({'release': None, 'checked': 0})
out, _ = run('update', '--check')
check("Couldn't look up hubcat's releases" in out, f'no release known: said so ({out.strip().splitlines()[0]})')
updates._cache.update({'release': 'v10.0.0', 'checked': time.time()})
m = manage.Manager('hubcat', cfg, {}, 'en', APPS)
check(m.update_text() == 'hubcat v10.0.0 is out (this is 9.9.9).', f'a newer one: said ({m.update_text()})')

# ---------- the service, as the installer names it ----------
m = manage.Manager('hubcat', cfg, {'systemd': 'hubcat-server', 'launchd': 'com.ghyeok.hubcat-server', 'windows': 'hubcat server'}, 'en', APPS)
real = (sys.platform, manage.shutil.which)
try:
    sys.platform = 'linux'
    manage.shutil.which = lambda x: '/usr/bin/' + x
    check(m.service_command('restart') == ['systemctl', '--user', 'restart', 'hubcat-server'] and m.service_command('logs')[:4] == ['journalctl', '--user', '-u', 'hubcat-server'],
          'Linux: the systemd user unit')
    sys.platform = 'darwin'
    cmd = m.service_command('restart')
    check(cmd[:3] == ['launchctl', 'kickstart', '-k'] and cmd[3].endswith('/com.ghyeok.hubcat-server'), f'macOS: the launchd agent ({cmd})')
    sys.platform = 'win32'
    check(m.service_command('start') == ['schtasks', '/Run', '/TN', 'hubcat server'] and m.service_command('stop') == ['schtasks', '/End', '/TN', 'hubcat server'],
          "Windows: the scheduled task")
    sys.platform = 'linux'
    m.services = {}
    check(m.service('restart').startswith("This server isn't run as a service here"), 'no service named: said how to run it')
finally:
    sys.platform, manage.shutil.which = real

# ---------- Korean ----------
out, _ = run('status', lang='ko')
check('hubcat 서버' in out and '실행 중' in out and '켜짐' in out, f'in Korean, where the system is ({out.splitlines()[:2]})')

# ---------- the menu, in a terminal: arrow keys and Enter (a pseudo-terminal here) ----------
import os, pty, select, subprocess  # noqa: E401,E402
code = (f"import sys; sys.path.insert(0, 'tests'); from plugins import tabcat_like, bibcat_like; from corecat import manage; "
        f"manage.main(['--data-dir', {DATA!r}, '--lang', 'en'], name='hubcat', defaults={{'port': {PORT}}}, apps=[tabcat_like.app, bibcat_like.app])")
mfd, sfd = pty.openpty()
import fcntl, termios as _termios  # noqa: E401,E402
# (the terminal its own, as a shell gives one: Ctrl+C there is an interrupt)
p = subprocess.Popen([sys.executable, '-c', code], stdin=sfd, stdout=sfd, stderr=sfd, close_fds=True, start_new_session=True,
                     preexec_fn=lambda: fcntl.ioctl(0, _termios.TIOCSCTTY, 0))
os.close(sfd)
seen = b''
def until_seen(text, wait=10):
    global seen
    end = time.time() + wait
    while time.time() < end and text.encode() not in seen:
        if select.select([mfd], [], [], .2)[0]:
            try:
                seen += os.read(mfd, 4096)
            except OSError:
                break
    return text.encode() in seen
check(until_seen('Turn an app off or on') and until_seen('Esc to go back'), 'the menu: under the status, its choices')
time.sleep(.4)  # (as a person would: after it's shown)
os.write(mfd, b'\x1b[B'); time.sleep(.2); os.write(mfd, b'\x1b[A'); time.sleep(.2); os.write(mfd, b'\r')   # (down, up: the first again; Enter)
time.sleep(.0)
check(until_seen('Which app?'), 'the arrow keys move, Enter chooses: which app')
time.sleep(.4); os.write(mfd, b'\x1b[B'); time.sleep(.2); os.write(mfd, b'\r')   # (the second: bibcat)
check(until_seen('bibcat is turned off'), 'bibcat chosen: turned off')
check(until_seen('Any key to go back'), 'after what it did: any key to go back')
time.sleep(.3); seen = b''; os.write(mfd, b'q')   # (q: a key like any other there, not typed as text)
check(until_seen('turned off by an admin'), 'back at the menu: the status says so')
# (a submenu let go of with Esc: straight back, no "any key")
time.sleep(.4); os.write(mfd, b'\x1b[B\x1b[B'); time.sleep(.2); os.write(mfd, b'\r')   # (the third: the server)
check(until_seen('Restart'), 'the server submenu')
time.sleep(.4); seen = b''; os.write(mfd, b'\x1b'); time.sleep(.3)
check(until_seen('Turn an app off or on') and b'Any key' not in seen, 'Esc in a submenu: straight back to the menu')
# (Ctrl+C: out, quietly, 130)
time.sleep(.4); seen = b''; os.write(mfd, b'\x03')
p.wait(10)
until_seen('nothing', 1)
os.close(mfd)
check(p.returncode == 130 and b'Traceback' not in seen and b'KeyboardInterrupt' not in seen, f'Ctrl+C: out, no traceback, exit 130 ({p.returncode})')
run('apps', 'on', 'bibcat')

srv.should_exit = True
print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
