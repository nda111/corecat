"""What the server needs before it starts: its name, where its data lives, where it listens. Read from config.toml in
the data folder (all optional), then the command line and the environment (CORECAT_DATA, CORECAT_HOST, CORECAT_PORT,
...) over it. Everything else is set on the admin page.

`name` is the product's (hubcat, which puts corecat together with the apps): its data folder, its database file, how
it says itself (mDNS, the authenticator app, the pages' titles)."""
import os
import tomllib
from dataclasses import dataclass
from pathlib import Path

NAME = 'hubcat'


def default_data_dir(name: str = NAME) -> Path:
    if os.name == 'nt':
        return Path(os.environ.get('LOCALAPPDATA', Path.home() / 'AppData' / 'Local')) / f'{name}-server'
    return Path(os.environ.get('XDG_DATA_HOME', Path.home() / '.local' / 'share')) / f'{name}-server'


@dataclass
class Config:
    data_dir: Path
    name: str = NAME
    host: str = '127.0.0.1'
    port: int = 8080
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
    # Tailscale: the HTTPS port the admin page serves it at on the tailnet: 10000 (hubcat's, beside whatever else the
    # computer serves at 443, the address with no port); 443 for that address itself
    tailscale_port: int = 10000
    # the address it's reached at from outside, behind a proxy of one's own (Caddy, nginx); unset, its Tailscale
    # HTTPS address if served there
    public_url: str = ''
    # the hubs whose pages may use it (CORS, and where a connection may return to: see routes/connect.py); the admin
    # page adds more (the setting hub_origins)
    hub_origins: tuple = ('https://hubcat.ghyeok.com',)

    # the database file: in the data folder, unless moved (the admin page can, on the server's own computer:
    # it's kept in config.toml as `database`)
    database: str = ''

    @property
    def db_path(self) -> Path:
        return Path(self.database).expanduser() if self.database else self.data_dir / f'{self.name}.db'


def _list(v):
    return tuple(x.strip() for x in (v.split(',') if isinstance(v, str) else v) if str(x).strip())


def load(data_dir=None, host=None, port=None, setup_from=None, admin_from=None, trusted_proxies=None, hello_from=None,
         tailscale_port=None, public_url=None, name=None, hub_origins=None) -> Config:
    name = name or os.environ.get('CORECAT_NAME') or NAME
    data = Path(data_dir or os.environ.get('CORECAT_DATA') or default_data_dir(name)).expanduser().resolve()
    file = {}
    if (data / 'config.toml').exists():
        with open(data / 'config.toml', 'rb') as f:
            file = tomllib.load(f)
    pick = lambda arg, env, key, default: arg if arg is not None else os.environ.get(env) or file.get(key, default)
    return Config(
        data_dir=data,
        name=name,
        host=pick(host, 'CORECAT_HOST', 'host', '127.0.0.1'),
        port=int(pick(port, 'CORECAT_PORT', 'port', 8080)),
        setup_from=_list(pick(setup_from, 'CORECAT_SETUP_FROM', 'setup_from', Config.setup_from)),
        admin_from=_list(pick(admin_from, 'CORECAT_ADMIN_FROM', 'admin_from', Config.admin_from)),
        hello_from=_list(pick(hello_from, 'CORECAT_HELLO_FROM', 'hello_from', Config.hello_from)),
        trusted_proxies=_list(pick(trusted_proxies, 'CORECAT_TRUSTED_PROXIES', 'trusted_proxies', Config.trusted_proxies)),
        tailscale_port=int(pick(tailscale_port, 'CORECAT_TAILSCALE_PORT', 'tailscale_port', 10000)),
        public_url=str(pick(public_url, 'CORECAT_PUBLIC_URL', 'public_url', '')).rstrip('/'),
        hub_origins=tuple(o.rstrip('/') for o in _list(pick(hub_origins, 'CORECAT_HUB_ORIGINS', 'hub_origins', Config.hub_origins))),
        database=str(os.environ.get('CORECAT_DATABASE') or file.get('database', '')),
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
