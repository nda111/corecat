"""The server's command line, for the product to call as its own: its name and its defaults (hubcat-server, say:
    corecat.cli.main(name='hubcat', defaults={'port': 8123, 'tailscale_port': 10000, 'logo': ..., 'icon': ..., 'preview': ...})):

<name>-server [run] [--data-dir D] [--host H] [--port P] [--tailscale-port N] [--public-url URL] [--reload]
              [--site-hub URL --site-app APP=URL ... --hub-web DIR]   (its own site: see site.py)
<name>-server reset-password USERNAME [--data-dir D]   (asks for the new password; turns the account back on)
<name>-server make-admin USERNAME [--data-dir D]       (an admin again, and turned on: locked out of the admin page)
<name>-server reset-2fa USERNAME [--data-dir D]        (two-step sign-in off: the phone and the recovery codes gone)
<name>-server reset-server [--data-dir D]              (every account, invitation and setting gone: set it up again)
<name>-server migrate --from APP PATH [--from APP PATH] [--dry-run] [--data-dir D]
                                                       (1.x servers moved in, one app each: see migrate.py)"""
import argparse
import getpass
import os
import sys


def main(argv=None, name=None, defaults=None):
    """`name`: the product's (its data folder, its database, its pages' title); `defaults`: its settings before corecat's own
    (see config.load). Its release, for the admin page to tell of and update to: updates.configure, before this."""
    from . import config as C, private
    private.mine()  # (all it makes: its user's only)
    name = name or os.environ.get('CORECAT_NAME') or (defaults or {}).get('name') or C.NAME
    ap = argparse.ArgumentParser(prog=f'{name}-server', description=f'Your own {name} server.')
    ap.add_argument('command', nargs='?', default='run', choices=['run', 'reset-password', 'make-admin', 'reset-2fa', 'reset-server', 'migrate'])
    ap.add_argument('username', nargs='?')
    ap.add_argument('--data-dir')
    ap.add_argument('--host')
    ap.add_argument('--port', type=int)
    ap.add_argument('--setup-from', help='who may make the first account: addresses or networks, comma-separated (default: this computer)')
    ap.add_argument('--admin-from', help='who may use the admin page (default: anywhere)')
    ap.add_argument('--hello-from', help="who it says it's a server to, for finding it (default: anyone; '' no one)")
    ap.add_argument('--trusted-proxies', help='proxies whose X-Forwarded-For is believed (default: this computer)')
    ap.add_argument('--tailscale-port', type=int, help='the HTTPS port to serve it at on the tailnet, from the admin page (default: the product\'s, else 443)')
    ap.add_argument('--public-url', help="the address it's reached at, behind a proxy of one's own")
    ap.add_argument('--logo', help="the product's logo for the server's pages: an SVG of one colour")
    ap.add_argument('--icon', help="the product's tab icon for the server's pages: a PNG, 32 px")
    ap.add_argument('--preview', help="what a link to the server's pages shows in a chat app: a PNG, 1200 x 630")
    ap.add_argument('--site-hub', help="its own site: the hub's address there (https://hub.example.com, or a port of one host)")
    ap.add_argument('--site-app', action='append', metavar='APP=URL', help="its own site: an app's address there (tabcat=https://tabcat.example.com); again for each")
    ap.add_argument('--hub-web', help="its own site: the hub's pages, a folder (the product's build)")
    ap.add_argument('--from', dest='sources', nargs=2, action='append', metavar=('APP', 'PATH'),
                    help='migrate: a 1.x server to move in, its app and its database (or data folder): tabcat ~/.tabcat')
    ap.add_argument('--dry-run', action='store_true', help='migrate: say what would be moved, and change nothing')
    ap.add_argument('--reload', action='store_true', help="start again when the server's code changes (while working on it)")
    a = ap.parse_args(argv)
    cfg = C.load(a.data_dir, a.host, a.port, a.setup_from, a.admin_from, a.trusted_proxies, a.hello_from, a.tailscale_port, a.public_url, name=name,
                 logo=a.logo, icon=a.icon, preview=a.preview,
                 site_hub=a.site_hub, site_apps=a.site_app, hub_web=a.hub_web, defaults={k: v for k, v in (defaults or {}).items() if k != 'name'})
    # (started with no console, as pythonw is from Windows' Task Scheduler: nowhere to write, and the web server's logging
    # stops it before it starts; what it says goes to <name>-server.log in the data folder instead)
    if sys.stdout is None or sys.stderr is None:
        cfg.data_dir.mkdir(parents=True, exist_ok=True)
        log = open(cfg.data_dir / f'{name}-server.log', 'a', encoding='utf-8', buffering=1)
        sys.stdout, sys.stderr = sys.stdout or log, sys.stderr or log
    if a.command == 'migrate':
        from . import migrate
        from .plugin import App, discover
        apps = [x for x in discover() if isinstance(x, App)]
        try:
            report = migrate.run(cfg.db_path, [(app, path) for app, path in a.sources or []], apps, dry=a.dry_run)
        except migrate.MoveError as e:
            sys.exit(f'nothing moved: {e}')
        migrate.show(report, a.dry_run)
        if not a.dry_run:
            print(f'into {cfg.db_path}: start {name}-server')
        return

    if a.command != 'reset-server':  # (the database brought up to this version first: or, from a newer server, not opened)
        from .db import DB, NotOurs, TooNew
        # (a folder it can't write to, as a new one bind-mounted into Docker is (root's): said so, and what to do)
        for folder in (cfg.data_dir, cfg.db_path.parent):
            if folder.exists() and not os.access(folder, os.W_OK):
                uid = os.getuid() if hasattr(os, 'getuid') else None  # (not on Windows)
                sys.exit(f"{name}-server can't write to {folder}: give it to the user the server runs as"
                         + (f' (uid {uid}): chown -R {uid}:{uid} <that folder>' if uid is not None else '.'))
        try:
            DB(cfg.db_path).conn.close()
        except (TooNew, NotOurs) as e:
            sys.exit(str(e))

    if a.command in ('reset-password', 'make-admin', 'reset-2fa'):
        from . import auth
        from .db import DB
        db = DB(cfg.db_path)
        if not a.username or not db.one('select 1 from users where username = ?', a.username):
            sys.exit('no such user')
        if a.command == 'reset-password':
            pw = getpass.getpass('New password: ')
            if not auth.valid_password(pw) or pw != getpass.getpass('Again: '):
                sys.exit('passwords: 8 characters or more, the same twice')
            db.run('update users set password = ?, merged_passwords = null, disabled = 0 where username = ?', auth.hash_password(pw), a.username)
            db.run('delete from sessions where user_id = (select id from users where username = ?)', a.username)
            print('done')
        elif a.command == 'make-admin':
            db.run('update users set admin = 1, disabled = 0 where username = ?', a.username)
            print(f'{a.username} is an admin')
        else:
            db.run('update users set totp_secret = null, totp_pending = null, totp_step = null, recovery = null where username = ?', a.username)
            print(f'two-step sign-in is off for {a.username}')
        return

    if a.command == 'reset-server':
        if not cfg.db_path.exists():
            sys.exit(f'nothing to reset in {cfg.data_dir}')
        print(f'This deletes every account, its data, the invitations and the settings in {cfg.db_path}.')
        print('Stop the server first. config.toml stays.')
        if input('Type "reset" to go on: ').strip() != 'reset':
            sys.exit('nothing changed')
        for suffix in ('', '-wal', '-shm'):
            cfg.db_path.with_name(cfg.db_path.name + suffix).unlink(missing_ok=True)
        print('done: start the server and open it to make the first account again')
        return

    from . import site
    try:  # (its own site, if said: checked before it starts, and said where)
        own = site.read(cfg)
    except site.SiteError as e:
        sys.exit(f'{name}-server: its own site: {e}')
    print(f'{name}-server: data in {cfg.data_dir}, on http://{cfg.host}:{cfg.port}')
    if own.on:
        print(f'  its own site: the hub at {own.hub}' + ''.join(f', {n} at {o}' for n, o in own.apps.items())
              + ('' if own.hub_web else " (no hub pages given: --hub-web)"))
    # (Ctrl+C: open connections, which browsers keep, get 3 seconds to finish, not forever)
    common = dict(host=cfg.host, port=cfg.port, proxy_headers=True, forwarded_allow_ips=list(cfg.trusted_proxies), log_level='warning', timeout_graceful_shutdown=3,
                  limit_concurrency=200, timeout_keep_alive=5)  # (so many connections at once; idle ones closed soon)
    import uvicorn
    if a.reload:  # (working on the server: it starts again when its code changes)
        os.environ.update(CORECAT_NAME=name, CORECAT_DATA=str(cfg.data_dir), CORECAT_HOST=cfg.host, CORECAT_PORT=str(cfg.port),
                          CORECAT_SETUP_FROM=','.join(cfg.setup_from), CORECAT_ADMIN_FROM=','.join(cfg.admin_from), CORECAT_HELLO_FROM=','.join(cfg.hello_from),
                          CORECAT_TRUSTED_PROXIES=','.join(cfg.trusted_proxies), CORECAT_TAILSCALE_PORT=str(cfg.tailscale_port), CORECAT_PUBLIC_URL=cfg.public_url,
                          CORECAT_LOGO=cfg.logo, CORECAT_ICON=cfg.icon, CORECAT_PREVIEW=cfg.preview,
                          CORECAT_SITE_HUB=cfg.site_hub, CORECAT_SITE_APPS=','.join(cfg.site_apps), CORECAT_HUB_WEB=cfg.hub_web)
        uvicorn.run('corecat.server:from_env', factory=True, reload=True, reload_dirs=[os.path.dirname(__file__)], **common)
        return
    from . import mdns
    from .server import create_app
    stop = mdns.announce(cfg.host, cfg.port, name)  # (<name>.local, for finding it on the network: see mdns.py)
    try:
        uvicorn.run(create_app(cfg), **common)
    finally:
        if stop:
            stop()


if __name__ == '__main__':
    main()
