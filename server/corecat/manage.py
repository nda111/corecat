"""The product's command for looking after its server, on the server's own computer (hubcat's `hubcat`; 1.5.0). The product calls it
as it calls cli.main, its release said first (updates.configure), with the names its installer gives the service:

    corecat.manage.main(name='hubcat', defaults={...}, services={'systemd': 'hubcat-server', 'launchd': 'com.ghyeok.hubcat-server',
                                                              'windows': 'hubcat server'})

In a terminal, with nothing after it: a menu (arrow keys, Enter; Esc or q to go back), under what's there now (whether the server
runs, its versions, how it's installed, each app). Else one thing, for scripts, a pipe, or `docker exec` without -t:

    <name> status [--json]                 the same, once (JSON: for scripts)
    <name> apps [on|off APP]               the apps; one turned off for a while, or on again (nothing of it deleted)
    <name> update [--check]                a newer release of the server: said, or installed and the server started again
    <name> start | stop | restart | logs   the server, as its installer runs it (systemd, launchd, Windows' Task Scheduler)
    <name> reset-password | make-admin | reset-2fa USERNAME     the repairs, as <name>-server has them

Who may: whoever can run it on the server's computer as the user the server runs as, as for the repairs: it reads and writes the
data folder's database itself (an app turned off: the running server sees it within a second), and asks the server only on
127.0.0.1 whether it's up. Nothing here is reached from elsewhere. The words: English, or Korean where the system's language is."""
import argparse
import json
import locale
import os
import shutil
import sqlite3
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from . import __version__, updates

WORDS = {
    'en': {
        'title': '{name} server', 'running': 'running at {url}', 'stopped': 'not running', 'data': 'data folder: {dir}',
        'versions': '{name} {version} · corecat {corecat}', 'install': 'installed: {kind}',
        'kind_uv-tool': 'with the installer (uv tool)', 'kind_pip': 'with pip', 'kind_docker': 'in Docker', 'kind_checkout': 'from a working copy',
        'apps': 'Apps', 'app_on': 'on', 'app_off': 'turned off by an admin', 'app_cant': "can't run: {why}", 'no_apps': 'no apps',
        'menu_apps': 'Turn an app off or on', 'menu_update': 'Updates', 'menu_server': 'Start, stop, restart, logs',
        'menu_repair': 'Repairs (a password, an admin, two-step sign-in)', 'menu_quit': 'Quit',
        'turned_off': '{app} is turned off. Its data is kept; turn it on again to have it as it was.', 'turned_on': '{app} is on again.',
        'no_such_app': 'No app {app} here.', 'cant_turn': "{app} can't run on this server ({why}): there's nothing to turn.",
        'up_to_date': '{name} {version} is the newest.', 'newer': '{name} {tag} is out (this is {version}).',
        'no_release': "Couldn't look up {name}'s releases (offline, or none said).",
        'updating': 'Installing {tag}…', 'updated': 'Installed {tag}.', 'update_how_docker': 'In Docker: pull the new image and start the container again.',
        'update_how_reinstall': 'Run the installer again: {how}', 'update_how_checkout': 'A working copy: update it with git, then start it again.',
        'ask_update': 'Install {tag} and start the server again?', 'yes': 'Yes', 'no': 'No',
        'app_release_same': '{app} {version}: the newest', 'app_release_next': '{app} {tag} is out: it comes with the next {name} release',
        'app_release_person': '{app} {tag} is out: it waits for a person (a new major, or a newer corecat)', 'app_release_unknown': '{app} {version}: not looked up',
        'server_start': 'Start', 'server_stop': 'Stop', 'server_restart': 'Restart', 'server_logs': 'The last lines of its log',
        'no_service': "This server isn't run as a service here: start it with `{name}-server`, stop it with Ctrl+C.",
        'docker_service': "In Docker, starting and stopping is the container's: docker start / stop / restart, docker logs.",
        'done': 'Done.', 'failed': 'That failed: {why}', 'username': 'Username: ', 'back': 'Back',
        'repair_reset-password': 'Reset a password', 'repair_make-admin': 'Make someone an admin again', 'repair_reset-2fa': 'Turn two-step sign-in off',
        'pick_app': 'Which app?', 'keys': '↑↓ to move, Enter to choose, Esc to go back', 'any_key': 'Any key to go back',
    },
    'ko': {
        'title': '{name} 서버', 'running': '실행 중: {url}', 'stopped': '실행 중이 아님', 'data': '데이터 폴더: {dir}',
        'versions': '{name} {version} · corecat {corecat}', 'install': '설치: {kind}',
        'kind_uv-tool': '설치 프로그램(uv tool)', 'kind_pip': 'pip', 'kind_docker': 'Docker', 'kind_checkout': '작업 사본',
        'apps': '앱', 'app_on': '켜짐', 'app_off': '관리자가 끔', 'app_cant': '실행할 수 없음: {why}', 'no_apps': '앱 없음',
        'menu_apps': '앱 끄기·켜기', 'menu_update': '업데이트', 'menu_server': '시작·중지·재시작·로그',
        'menu_repair': '복구 (비밀번호, 관리자, 2단계 로그인)', 'menu_quit': '끝내기',
        'turned_off': '{app}을(를) 껐습니다. 데이터는 그대로 있어서, 다시 켜면 원래대로입니다.', 'turned_on': '{app}을(를) 다시 켰습니다.',
        'no_such_app': '{app} 앱이 없습니다.', 'cant_turn': '{app}은(는) 이 서버에서 실행할 수 없어서({why}) 끄고 켤 것이 없습니다.',
        'up_to_date': '{name} {version}이(가) 최신입니다.', 'newer': '{name} {tag}이(가) 나왔습니다 (지금은 {version}).',
        'no_release': '{name}의 릴리스를 확인하지 못했습니다 (오프라인이거나 정해지지 않음).',
        'updating': '{tag} 설치 중…', 'updated': '{tag}을(를) 설치했습니다.', 'update_how_docker': 'Docker: 새 이미지를 받아 컨테이너를 다시 시작하세요.',
        'update_how_reinstall': '설치 프로그램을 다시 실행하세요: {how}', 'update_how_checkout': '작업 사본: git으로 받은 뒤 다시 시작하세요.',
        'ask_update': '{tag}을(를) 설치하고 서버를 다시 시작할까요?', 'yes': '예', 'no': '아니요',
        'app_release_same': '{app} {version}: 최신', 'app_release_next': '{app} {tag} 나옴: 다음 {name} 릴리스에 함께 옵니다',
        'app_release_person': '{app} {tag} 나옴: 사람이 확인해야 합니다 (새 메이저, 또는 더 새 corecat)', 'app_release_unknown': '{app} {version}: 확인 안 함',
        'server_start': '시작', 'server_stop': '중지', 'server_restart': '재시작', 'server_logs': '로그 마지막 줄들',
        'no_service': '이 서버는 여기서 서비스로 돌지 않습니다: `{name}-server`로 시작하고 Ctrl+C로 멈추세요.',
        'docker_service': 'Docker에서는 시작·중지가 컨테이너의 일입니다: docker start / stop / restart, docker logs.',
        'done': '완료.', 'failed': '실패: {why}', 'username': '사용자 이름: ', 'back': '뒤로',
        'repair_reset-password': '비밀번호 초기화', 'repair_make-admin': '관리자로 되돌리기', 'repair_reset-2fa': '2단계 로그인 끄기',
        'pick_app': '어느 앱?', 'keys': '↑↓ 이동, Enter 선택, Esc 뒤로', 'any_key': '아무 키나 누르면 돌아갑니다',
    },
}


def system_lang() -> str:
    for v in (os.environ.get('LC_ALL'), os.environ.get('LC_MESSAGES'), os.environ.get('LANG'), (locale.getlocale()[0] or '')):
        if v:
            return 'ko' if v.lower().startswith(('ko', 'korean')) else 'en'
    return 'en'


class Manager:
    """What the command does, apart from how it's asked (a menu, or arguments)"""

    def __init__(self, name: str, cfg, services: dict, lang: str, apps=None):
        self.name, self.cfg, self.services, self.lang = name, cfg, services or {}, lang
        self.found = apps  # (the apps, as the server is given them (tests); None: those installed)

    def w(self, key: str, **v) -> str:
        return (WORDS[self.lang].get(key) or WORDS['en'][key]).format(name=self.name, **v)

    # ---------- the database, read and written here ----------
    def _db(self):
        if not self.cfg.db_path.exists():
            return None
        conn = sqlite3.connect(self.cfg.db_path, timeout=10)
        conn.row_factory = sqlite3.Row
        return conn

    def admin_off(self) -> set:
        conn = self._db()
        if conn is None:
            return set()
        try:
            row = conn.execute("select value from settings where key = 'apps_off'").fetchone()
            return {n for n in json.loads(row['value'] or '[]') if isinstance(n, str)} if row else set()
        except Exception:
            return set()
        finally:
            conn.close()

    # ---------- what's there ----------
    def apps(self) -> list:
        """Each app installed: its version, and on, turned off by an admin, or can't run (why)"""
        from .plugin import Plugins
        p, off = Plugins(self.found), self.admin_off()
        out = [{'name': a.name, 'version': a.version, 'repo': a.repo, 'state': 'off' if a.name in off else 'on'} for a in p.apps.values()]
        return out + [{'name': n, 'version': None, 'repo': None, 'state': 'cant', 'why': why} for n, why in p.off.items()]

    def server(self) -> dict:
        """Whether the server answers, on this computer"""
        url = f'http://127.0.0.1:{self.cfg.port}'
        try:
            with urllib.request.urlopen(f'{url}/api/core/server', timeout=1.5) as r:
                said = json.loads(r.read())
            return {'running': True, 'url': url, 'product': said.get('product'), 'corecat': said.get('version')}
        except Exception:
            return {'running': False, 'url': url}

    def status(self) -> dict:
        return {'name': self.name, 'version': updates.VERSION, 'corecat': __version__, 'install': updates.install_kind(),
                'data_dir': str(self.cfg.data_dir), 'server': self.server(), 'apps': self.apps()}

    def status_text(self, s: dict | None = None) -> str:
        s = s or self.status()
        sv = s['server']
        lines = [self.w('title'), '  ' + (self.w('running', url=sv['url']) if sv['running'] else self.w('stopped')),
                 '  ' + self.w('versions', version=s['version'], corecat=s['corecat']),
                 '  ' + self.w('install', kind=self.w(f"kind_{s['install']}")), '  ' + self.w('data', dir=s['data_dir']), '', self.w('apps')]
        for a in s['apps'] or []:
            state = self.w('app_on') if a['state'] == 'on' else self.w('app_off') if a['state'] == 'off' else self.w('app_cant', why=a.get('why', ''))
            lines.append(f"  {a['name']:<10} {a['version'] or '':<12} {state}")
        if not s['apps']:
            lines.append('  ' + self.w('no_apps'))
        return '\n'.join(lines)

    # ---------- turning an app off or on ----------
    def turn(self, app: str, on: bool) -> str:
        found = {a['name']: a for a in self.apps()}
        if app not in found:
            raise LookupError(self.w('no_such_app', app=app))
        if found[app]['state'] == 'cant':
            raise LookupError(self.w('cant_turn', app=app, why=found[app].get('why', '')))
        conn = self._db()
        if conn is None:
            raise LookupError(self.w('failed', why=f'no database at {self.cfg.db_path}'))
        try:
            with conn:
                row = conn.execute("select value from settings where key = 'apps_off'").fetchone()
                names = {n for n in json.loads(row['value'] or '[]') if isinstance(n, str)} if row else set()
                if (app in names) == on:  # (on, and it's off now; or off, and it's on now)
                    (names.discard if on else names.add)(app)
                    conn.execute("insert into settings (key, value) values ('apps_off', ?) on conflict(key) do update set value = excluded.value",
                                 (json.dumps(sorted(names)),))
                    # (in the security record, as the admin page's turning is: by this command, on the server's computer)
                    conn.execute('insert into events (at, user_id, username, kind, ip, agent, actor, detail, tried) values (?, null, null, ?, ?, ?, ?, ?, null)',
                                 (time.time(), 'app_on' if on else 'app_off', '127.0.0.1', f'{self.name} (the command, on the server computer)', f'{self.name} command', app))
        finally:
            conn.close()
        return self.w('turned_on' if on else 'turned_off', app=app)

    # ---------- updates ----------
    def check(self) -> tuple:
        """The newest release of the product (its tag, or None), and whether it's newer"""
        tag = updates.latest_release(max_age=0)
        return tag, updates.newer(tag)

    def update_text(self) -> str:
        tag, newer = self.check()
        if not tag:
            return self.w('no_release')
        return self.w('newer', tag=updates.shown(tag), version=updates.VERSION) if newer else self.w('up_to_date', version=updates.VERSION)

    def how_to_update(self) -> str:
        kind = updates.install_kind()
        if kind == 'docker':
            return self.w('update_how_docker')
        if kind == 'checkout':
            return self.w('update_how_checkout')
        return self.w('update_how_reinstall', how=updates.REINSTALL or f'{self.name} installer')

    def update(self) -> str:
        tag, newer = self.check()
        if not tag or not newer:
            return self.update_text()
        if not updates.updatable():
            return self.how_to_update()
        print(self.w('updating', tag=updates.shown(tag)), flush=True)
        updates.upgrade(tag)
        out = self.w('updated', tag=updates.shown(tag))
        if self.server()['running']:
            out += '\n' + self.service('restart')
        return out

    def app_releases(self) -> list:
        """Each app's newest release on GitHub, against what runs: for the product, information (an app comes with its next release)"""
        out = []
        for a in self.apps():
            if a['state'] == 'cant' or not a['repo']:
                out.append(self.w('app_release_unknown', app=a['name'], version=a['version'] or ''))
                continue
            try:
                tag = updates.newest_tag(updates._get(f"https://api.github.com/repos/{a['repo']}/releases?per_page=20"), 'v')
            except Exception:
                tag = None
            if not tag:
                out.append(self.w('app_release_unknown', app=a['name'], version=a['version']))
                continue
            mine, theirs = updates._parts(a['version']), updates._parts(tag)
            if theirs <= mine:
                out.append(self.w('app_release_same', app=a['name'], version=a['version']))
            else:
                key = 'app_release_person' if theirs[:1] != mine[:1] else 'app_release_next'
                out.append(self.w(key, app=a['name'], tag=updates.shown(tag)))
        return out

    # ---------- the server, as it's run here ----------
    def service_kind(self) -> str | None:
        if updates.install_kind() == 'docker':
            return 'docker'
        if sys.platform == 'win32':
            return 'windows' if self.services.get('windows') else None
        if sys.platform == 'darwin':
            return 'launchd' if self.services.get('launchd') else None
        return 'systemd' if self.services.get('systemd') and shutil.which('systemctl') else None

    def service_command(self, verb: str) -> list | None:
        """The command that does it (start, stop, restart, logs), as the installer set the service up; None: no service here"""
        kind = self.service_kind()
        if kind == 'systemd':
            unit = self.services['systemd']
            return ['journalctl', '--user', '-u', unit, '-n', '60', '--no-pager'] if verb == 'logs' else ['systemctl', '--user', verb, unit]
        if kind == 'launchd':
            label = f"gui/{os.getuid()}/{self.services['launchd']}"
            return {'start': ['launchctl', 'kickstart', label], 'restart': ['launchctl', 'kickstart', '-k', label],
                    'stop': ['launchctl', 'kill', 'SIGTERM', label]}.get(verb)
        if kind == 'windows':
            task = self.services['windows']
            return {'start': ['schtasks', '/Run', '/TN', task], 'stop': ['schtasks', '/End', '/TN', task]}.get(verb)
        return None

    def log_file(self) -> Path:
        return Path(self.services.get('log') or self.cfg.data_dir / f'{self.name}-server.log')

    def service(self, verb: str) -> str:
        kind = self.service_kind()
        if kind == 'docker':
            return self.w('docker_service')
        if verb == 'restart' and kind == 'windows':
            self.service('stop')
            time.sleep(1)
            return self.service('start')
        cmd = self.service_command(verb)
        if cmd is None and verb == 'logs':
            f = self.log_file()
            return '\n'.join(f.read_text(encoding='utf-8', errors='replace').splitlines()[-60:]) if f.exists() else self.w('no_service')
        if cmd is None:
            return self.w('no_service')
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode:
            said = (r.stderr or r.stdout).strip().splitlines()
            return self.w('failed', why=said[-1] if said else f'exit {r.returncode}')
        return r.stdout.strip() if verb == 'logs' else self.w('done')

    def repair(self, what: str, username: str):
        from . import cli
        cli.main([what, username, '--data-dir', str(self.cfg.data_dir)], name=self.name)


# ---------- a menu in the terminal ----------
def _keys():
    """Arrow keys and Enter, read one at a time: 'up', 'down', 'enter', 'back', or a character"""
    if os.name == 'nt':
        import msvcrt
        while True:
            c = msvcrt.getwch()
            if c in ('\x00', '\xe0'):
                yield {'H': 'up', 'P': 'down'}.get(msvcrt.getwch(), '')
            elif c == '\r':
                yield 'enter'
            elif c in ('\x1b', 'q', '\x03'):
                yield 'back'
            else:
                yield c
    import select
    import termios
    import tty
    fd = sys.stdin.fileno()
    was = termios.tcgetattr(fd)
    # (read from the terminal itself, not Python's buffer: an arrow comes as ESC [ A at once, and what's after ESC has to be seen
    # to tell it from Esc alone)
    read = lambda n=1: os.read(fd, n).decode('utf-8', 'replace')
    try:
        tty.setcbreak(fd)
        while True:
            c = read()
            if c == '\x1b':
                # (one sequence exactly: what's typed after it stays for the next)
                more = read() if select.select([fd], [], [], 0.05)[0] else ''
                if more in ('[', 'O'):
                    more += read()
                yield {'[A': 'up', '[B': 'down', 'OA': 'up', 'OB': 'down'}.get(more, 'back' if not more else '')
            elif c in ('\n', '\r'):
                yield 'enter'
            elif c in ('q', '\x03', '\x04', ''):
                yield 'back'
            else:
                yield c
    finally:
        termios.tcsetattr(fd, termios.TCSADRAIN, was)


def _vt_on():
    """Windows' console (PowerShell 5.1's too) told to read the escapes that move the cursor"""
    if os.name != 'nt':
        return
    try:
        import ctypes
        k = ctypes.windll.kernel32
        h = k.GetStdHandle(-11)
        mode = ctypes.c_uint32()
        if k.GetConsoleMode(h, ctypes.byref(mode)):
            k.SetConsoleMode(h, mode.value | 0x0004)
    except Exception:
        pass


def choose(title: str, options: list, hint: str = '') -> int | None:
    """One of `options`, by the arrow keys (by its number where keys can't be read): its index, None for back"""
    if not sys.stdin.isatty() or not sys.stdout.isatty():
        return None
    _vt_on()
    at, drawn = 0, 0
    try:
        keys = _keys()
        while True:
            if drawn:
                sys.stdout.write(f'\x1b[{drawn}A\x1b[J')
            lines = [title] + [('› ' if i == at else '  ') + o for i, o in enumerate(options)] + ([f'\x1b[2m{hint}\x1b[0m'] if hint else [])
            sys.stdout.write('\n'.join(lines) + '\n')
            sys.stdout.flush()
            drawn = len(lines)
            k = next(keys)
            if k == 'up':
                at = (at - 1) % len(options)
            elif k == 'down':
                at = (at + 1) % len(options)
            elif k == 'enter':
                return at
            elif k == 'back':
                return None
            elif k.isdigit() and 0 < int(k) <= len(options):
                return int(k) - 1
    except (ImportError, OSError):
        # (no way to read keys one at a time: by number)
        for i, o in enumerate(options, 1):
            print(f'  {i}. {o}')
        got = input('> ').strip()
        return int(got) - 1 if got.isdigit() and 0 < int(got) <= len(options) else None


def press_any(text: str):
    """Waits for a key, read as the menu reads them (not a line: Esc, q, an arrow, Enter all go back)"""
    if not sys.stdin.isatty():
        return
    print(f'\n\x1b[2m{text}\x1b[0m', flush=True)
    try:
        next(_keys())
    except (ImportError, OSError):
        input()


def menu(m: Manager):
    """The menu, until Quit, Esc or q at its top. A choice that shows something waits for a key after it; one let go of (Esc, q),
    or that showed nothing, goes straight back"""
    while True:
        print('\x1b[2J\x1b[H' if sys.stdout.isatty() else '', end='')
        print(m.status_text() + '\n')
        items = ['menu_apps', 'menu_update', 'menu_server', 'menu_repair', 'menu_quit']
        i = choose('', [m.w(k) for k in items], m.w('keys'))
        if i is None or items[i] == 'menu_quit':
            return
        shown = False
        try:
            if items[i] == 'menu_apps':
                apps = [a for a in m.apps() if a['state'] != 'cant']
                j = choose(m.w('pick_app'), [f"{a['name']} ({m.w('app_on') if a['state'] == 'on' else m.w('app_off')})" for a in apps], m.w('keys'))
                if j is not None:
                    print(m.turn(apps[j]['name'], apps[j]['state'] == 'off'))
                    shown = True
            elif items[i] == 'menu_update':
                print(m.update_text())
                for line in m.app_releases():
                    print('  ' + line)
                shown = True
                tag, newer = m.check()
                if newer:
                    if updates.updatable():
                        if choose(m.w('ask_update', tag=updates.shown(tag)), [m.w('yes'), m.w('no')]) == 0:
                            print(m.update())
                    else:
                        print(m.how_to_update())
            elif items[i] == 'menu_server':
                verbs = ['start', 'stop', 'restart', 'logs']
                j = choose('', [m.w(f'server_{v}') for v in verbs], m.w('keys'))
                if j is not None:
                    print(m.service(verbs[j]))
                    shown = True
            elif items[i] == 'menu_repair':
                what = ['reset-password', 'make-admin', 'reset-2fa']
                j = choose('', [m.w(f'repair_{k}') for k in what], m.w('keys'))
                if j is not None:
                    user = input(m.w('username')).strip()
                    if user:
                        m.repair(what[j], user)
                        shown = True
        except (LookupError, RuntimeError, OSError) as e:
            print(str(e))
            shown = True
        except SystemExit as e:
            if e.code not in (None, 0):
                print(e.code)
                shown = True
        except EOFError:
            # (the prompt ended (Ctrl+D): nothing done, back to the menu)
            print()
        if shown:
            press_any(m.w('any_key'))


def main(argv=None, name=None, defaults=None, services=None, apps=None):
    """`name`, `defaults`: as cli.main's. `services`: what the product's installer calls its service ({'systemd': unit, 'launchd':
    label, 'windows': task name, 'log': a log file}). Its release (updates.configure): said before this, as for cli.main."""
    from . import config as C, private
    private.mine()
    name = name or os.environ.get('CORECAT_NAME') or (defaults or {}).get('name') or C.NAME
    ap = argparse.ArgumentParser(prog=name, description=f'Look after your {name} server, on its own computer.')
    ap.add_argument('command', nargs='?', choices=['status', 'apps', 'update', 'start', 'stop', 'restart', 'logs', 'reset-password', 'make-admin', 'reset-2fa'])
    ap.add_argument('rest', nargs='*')
    ap.add_argument('--json', action='store_true', help='status: as JSON')
    ap.add_argument('--check', action='store_true', help='update: only say whether there is one')
    ap.add_argument('--data-dir')
    ap.add_argument('--lang', choices=['en', 'ko'])
    a = ap.parse_args(argv)
    cfg = C.load(a.data_dir, name=name, defaults={k: v for k, v in (defaults or {}).items() if k != 'name'})
    m = Manager(name, cfg, services or {}, a.lang or system_lang(), apps)
    cmd = a.command
    if cmd is None:
        if sys.stdin.isatty() and sys.stdout.isatty():
            # (Ctrl+C anywhere in it: out, the terminal as it was (the key reader puts it back as it ends), no traceback; 130, as a
            # shell says for an interrupt)
            try:
                return menu(m)
            except KeyboardInterrupt:
                print()
                sys.exit(130)
        cmd = 'status'
    try:
        if cmd == 'status':
            s = m.status()
            print(json.dumps(s, ensure_ascii=False, indent=2) if a.json else m.status_text(s))
        elif cmd == 'apps':
            if not a.rest:
                for x in m.apps():
                    print(f"{x['name']}\t{x['version'] or ''}\t{x['state']}" + (f"\t{x['why']}" if x.get('why') else ''))
            elif len(a.rest) == 2 and a.rest[0] in ('on', 'off'):
                print(m.turn(a.rest[1], a.rest[0] == 'on'))
            else:
                ap.error('apps [on|off APP]')
        elif cmd == 'update':
            print(m.update_text() if a.check else m.update())
            if a.check:
                for line in m.app_releases():
                    print('  ' + line)
        elif cmd in ('start', 'stop', 'restart', 'logs'):
            print(m.service(cmd))
        else:
            if len(a.rest) != 1:
                ap.error(f'{cmd} USERNAME')
            m.repair(cmd, a.rest[0])
    except LookupError as e:
        sys.exit(str(e))
    except RuntimeError as e:
        sys.exit(m.w('failed', why=e))
