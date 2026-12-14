"""What the server needs before it starts: its name, where its data lives, where it listens. Read from config.toml in
the data folder (all optional), then the command line and the environment (CORECAT_DATA, CORECAT_HOST, CORECAT_PORT,
...) over it. Everything else is set on the admin page.

`name` is the product's (hubcat, which puts corecat together with the apps): its data folder, its database file, how
it says itself (mDNS, the authenticator app, the pages' titles). The product gives its own defaults (its name, its port, its
Tailscale port, its logo...) to load(defaults=...) or cli.main(name=..., defaults=...): they come before corecat's own, which belong
to no product, and after what's said in config.toml, the environment and the command line."""
import os
import tomllib
from dataclasses import dataclass
from pathlib import Path

NAME = 'corecat'  # (a product's own name is its own: hubcat says 'hubcat')


def default_data_dir(name: str = NAME) -> Path:
    if os.name == 'nt':
        return Path(os.environ.get('LOCALAPPDATA', Path.home() / 'AppData' / 'Local')) / f'{name}-server'
    return Path(os.environ.get('XDG_DATA_HOME', Path.home() / '.local' / 'share')) / f'{name}-server'


@dataclass
class Config:
    data_dir: Path
    name: str = NAME
    host: str = '127.0.0.1'
    port: int = 8000
    # who may make the first account (the admin), and who may use the admin page: lists of addresses or
    # networks (CIDR). By default the first account only from this computer, the admin page from anywhere.
    setup_from: tuple = ('127.0.0.1/32', '::1/128')
    admin_from: tuple = ('0.0.0.0/0', '::/0')
    # who it says it's a server to (/api/core/hello, and the tailnet's list of them: /api/core/explore/tailnet): anyone
    # by default; a campus's networks, say, to keep it to them; empty: no one
    hello_from: tuple = ('0.0.0.0/0', '::/0')
    # proxies in front of it whose X-Forwarded-For is believed (Caddy, nginx, Tailscale's serve on this
    # computer); from anyone else, the header counts for nothing
    trusted_proxies: tuple = ('127.0.0.1', '::1')
    # Tailscale: the HTTPS port the admin page serves it at on the tailnet: 443, the address with no port (a product beside other
    # apps on the computer says another: hubcat's 10000)
    tailscale_port: int = 443
    # the address it's reached at from outside, behind a proxy of one's own (Caddy, nginx); unset, its Tailscale
    # HTTPS address if served there
    public_url: str = ''
    # the hubs whose pages may use it (CORS, and where a connection may return to: see routes/connect.py); the admin
    # page adds more (the setting hub_origins)
    hub_origins: tuple = ('https://hubcat.ghyeok.com',)
    # the apps' Chrome extensions that may connect themselves (their own token, for their app only: see routes/connect.py), as
    # "<extension id>=<app>": the ones in the Chrome Web Store; the admin page adds more (one built to be tried, say)
    extensions: tuple = ('ojkddimicblompbmfelkfocpgmeflaib=tabcat', 'hfokoomgbkgbhioifhmcdgnkblnaidhl=tabcat', 'bpbdkmakflggdmadmhpgodbfncgbfacb=pdfcat')
    # the product's logo (an SVG of one colour: the pages fill its shape with their accent) and its tab icon (a PNG, 32 px): the
    # product's own (hubcat's CSW Studio logo), not corecat's; unset, the pages show the name alone and the browser's own icon
    logo: str = ''
    icon: str = ''
    # what a link to its pages shows in a chat app (KakaoTalk, Slack): a PNG, 1200 x 630 (made by corecat's ui/icons/make.py
    # --preview: on white, the logo and the name); unset, the name alone
    preview: str = ''
    # its own site (off unless said): the hub and the apps opened at addresses of the server's, not only at *.ghyeok.com, for
    # those who'd use their own domain. The hub's address, each app's ("tabcat=https://tabcat.example.com"), all of one site
    # (scheme + registrable domain: subdomains of one, or ports of one host), none the server's own; and the hub's pages (a
    # folder: the product's build of its hub). Each app's pages come with its plugin (App(web=...)). See site.py.
    site_hub: str = ''
    site_apps: tuple = ()
    hub_web: str = ''

    # the database file: in the data folder, unless moved (the admin page can, on the server's own computer:
    # it's kept in config.toml as `database`)
    database: str = ''
    # the storage's blocks (corecat 1.6): <data folder>/store/blocks, unless moved (the admin page can, on the server's own computer:
    # kept in config.toml as `store`)
    store: str = ''

    @property
    def store_path(self) -> Path:
        return Path(self.store).expanduser() if self.store else self.data_dir / 'store' / 'blocks'

    @property
    def db_path(self) -> Path:
        return Path(self.database).expanduser() if self.database else self.data_dir / f'{self.name}.db'


def _list(v):
    return tuple(x.strip() for x in (v.split(',') if isinstance(v, str) else v) if str(x).strip())


def load(data_dir=None, host=None, port=None, setup_from=None, admin_from=None, trusted_proxies=None, hello_from=None,
         tailscale_port=None, public_url=None, name=None, hub_origins=None, logo=None, icon=None, preview=None, extensions=None,
         site_hub=None, site_apps=None, hub_web=None, defaults=None) -> Config:
    """The config: each setting from the arguments, else the environment (CORECAT_*), else config.toml, else the product's
    `defaults` ({'port': 8123, 'tailscale_port': 10000, 'logo': ..., ...}), else corecat's own."""
    d = {f: getattr(Config, f) for f in Config.__dataclass_fields__ if f not in ('data_dir',)}
    unknown = set(defaults or {}) - set(d)
    if unknown:
        raise ValueError(f'no such settings: {", ".join(sorted(unknown))}')
    d |= defaults or {}
    name = name or os.environ.get('CORECAT_NAME') or d['name']
    data = Path(data_dir or os.environ.get('CORECAT_DATA') or default_data_dir(name)).expanduser().resolve()
    file = {}
    if (data / 'config.toml').exists():
        with open(data / 'config.toml', 'rb') as f:
            file = tomllib.load(f)
    # (config.toml may say the site as a table of its own: [site] hub = "...", apps = { tabcat = "..." }, web = "...")
    table = file.get('site') if isinstance(file.get('site'), dict) else {}
    if table:
        file = {**file, **{k: v for k, v in {'site_hub': table.get('hub'), 'hub_web': table.get('web'),
                                               'site_apps': [f'{n}={o}' for n, o in (table.get('apps') or {}).items()] or None}.items() if v is not None}}
    pick = lambda arg, env, key, default: arg if arg is not None else os.environ.get(env) or file.get(key, d.get(key, default))
    return Config(
        data_dir=data,
        name=name,
        host=pick(host, 'CORECAT_HOST', 'host', '127.0.0.1'),
        port=int(pick(port, 'CORECAT_PORT', 'port', Config.port)),
        setup_from=_list(pick(setup_from, 'CORECAT_SETUP_FROM', 'setup_from', Config.setup_from)),
        admin_from=_list(pick(admin_from, 'CORECAT_ADMIN_FROM', 'admin_from', Config.admin_from)),
        hello_from=_list(pick(hello_from, 'CORECAT_HELLO_FROM', 'hello_from', Config.hello_from)),
        trusted_proxies=_list(pick(trusted_proxies, 'CORECAT_TRUSTED_PROXIES', 'trusted_proxies', Config.trusted_proxies)),
        tailscale_port=int(pick(tailscale_port, 'CORECAT_TAILSCALE_PORT', 'tailscale_port', Config.tailscale_port)),
        public_url=str(pick(public_url, 'CORECAT_PUBLIC_URL', 'public_url', '')).rstrip('/'),
        hub_origins=tuple(o.rstrip('/') for o in _list(pick(hub_origins, 'CORECAT_HUB_ORIGINS', 'hub_origins', Config.hub_origins))),
        extensions=_list(pick(extensions, 'CORECAT_EXTENSIONS', 'extensions', Config.extensions)),
        logo=str(pick(logo, 'CORECAT_LOGO', 'logo', '')),
        icon=str(pick(icon, 'CORECAT_ICON', 'icon', '')),
        preview=str(pick(preview, 'CORECAT_PREVIEW', 'preview', '')),
        site_hub=str(pick(site_hub, 'CORECAT_SITE_HUB', 'site_hub', '')).rstrip('/'),
        site_apps=tuple(x.rstrip('/') for x in _list(pick(site_apps, 'CORECAT_SITE_APPS', 'site_apps', ()))),
        hub_web=str(pick(hub_web, 'CORECAT_HUB_WEB', 'hub_web', '')),
        database=str(os.environ.get('CORECAT_DATABASE') or file.get('database', d['database'])),
        store=str(os.environ.get('CORECAT_STORE') or file.get('store', d['store'])),
    )


def save_setting(data_dir: Path, key: str, value: str):
    """Set one string setting in the data folder's config.toml, the rest of it as it was."""
    import json
    path = data_dir / 'config.toml'
    lines = path.read_text(encoding='utf-8').splitlines() if path.exists() else []
    line = f'{key} = {json.dumps(value)}'  # (a JSON string is a TOML basic string: backslashes and all)
    for i, l in enumerate(lines):
        if l.split('=')[0].strip() == key:
            lines[i] = line
            break
    else:
        lines.append(line)
    path.write_text('\n'.join(lines) + '\n', encoding='utf-8')
