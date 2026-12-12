"""Tailscale on the server's computer, for the admin page: whether it's there and signed in, this computer's name
and addresses on the tailnet, and serving this server at its HTTPS address (tailscale serve), on and off. Through
the tailscale command (Windows' from WSL too). None of it with CORECAT_NO_TAILSCALE (tests).
The HTTPS port it's served at is the config's tailscale_port: 10000 unless set (443: the address with no port)."""
import json
import os
import shutil
import subprocess
from pathlib import Path

WINDOWS_CLI = [r'C:\Program Files\Tailscale\tailscale.exe', '/mnt/c/Program Files/Tailscale/tailscale.exe']


def cli() -> str | None:
    if os.environ.get('CORECAT_NO_TAILSCALE'):
        return None
    for name in ('tailscale', 'tailscale.exe'):
        if found := shutil.which(name):
            return found
    return next((p for p in WINDOWS_CLI if Path(p).exists()), None)


def _run(*args, timeout=8) -> subprocess.CompletedProcess:
    return subprocess.run([cli(), *args], capture_output=True, text=True, encoding='utf-8', timeout=timeout)


def https_url(host: str, https_port: int = 443) -> str:
    """https://<host>, with :<port> unless it's 443"""
    return f'https://{host}' if int(https_port) == 443 else f'https://{host}:{https_port}'


def status(port: int, https_port: int = 443, skip=()) -> dict:
    """{installed, state ('Running', 'NeedsLogin', 'Stopped', …), name, ips, url, serving (this port at the URL)}.
    The URL: where this server is served now (whichever HTTPS port that is; https_port first, if it's one; not those in `skip`, its
    own site's hub and apps, sent to the same port: see site.py), else where it would be (https_port)."""
    exe = cli()
    if not exe:
        return {'installed': False}
    out = {'installed': True, 'state': None, 'name': None, 'ips': [], 'url': None, 'serving': False, 'https': False}
    try:
        st = json.loads(_run('status', '--json').stdout or '{}')
        out['state'] = st.get('BackendState')
        me = st.get('Self') or {}
        dns = (me.get('DNSName') or '').rstrip('.')
        out['name'] = dns or me.get('HostName')
        out['ips'] = me.get('TailscaleIPs') or []
        # (HTTPS certificates allowed for the tailnet, in its admin console: then it lists the names they're for)
        out['https'] = bool(st.get('CertDomains'))
        if dns:
            out['url'] = https_url(dns, https_port)
            serve = json.loads(_run('serve', 'status', '--json').stdout or '{}')
            # (Web's keys are "<host>:<https port>"; the one whose proxy is this server's port is where it's served)
            found = []
            for at, handlers in (serve.get('Web') or {}).items():
                for h in (handlers.get('Handlers') or {}).values():
                    proxy = h.get('Proxy') or ''
                    if proxy.rstrip('/').endswith(f':{port}'):
                        host, _, p = at.rpartition(':')
                        url = https_url(host, p) if host and p.isdigit() else https_url(at)
                        if url not in skip and url not in found:
                            found.append(url)
            if found:
                out['serving'] = True
                out['url'] = next((u for u in found if u == https_url(dns, https_port)), found[0])
    except (OSError, subprocess.SubprocessError, ValueError):
        pass
    return out


def peers() -> list:
    """The tailnet's other computers online now: [{name, dns, ips}] (none without Tailscale, or signed out)."""
    if not cli():
        return []
    try:
        st = json.loads(_run('status', '--json').stdout or '{}')
    except (OSError, subprocess.SubprocessError, ValueError):
        return []
    if st.get('BackendState') != 'Running':
        return []
    out = []
    for p in (st.get('Peer') or {}).values():
        if p.get('Online'):
            out.append({'name': p.get('HostName') or '', 'dns': (p.get('DNSName') or '').rstrip('.'), 'ips': p.get('TailscaleIPs') or []})
    return out


ADMIN_DNS = 'https://login.tailscale.com/admin/dns'


class NeedsEnabling(Exception):
    """The tailnet doesn't allow it yet (HTTPS certificates, or serving, off in its admin console): where to turn it on."""
    def __init__(self, url):
        super().__init__(url)
        self.url = url


def served_at(port: int) -> list:
    """The HTTPS ports this server is served at now (tailscale serve), [] if none or no Tailscale"""
    try:
        serve = json.loads(_run('serve', 'status', '--json').stdout or '{}')
    except (OSError, subprocess.SubprocessError, ValueError):
        return []
    out = []
    for at, handlers in (serve.get('Web') or {}).items():
        p = at.rpartition(':')[2]
        if p.isdigit() and any((h.get('Proxy') or '').rstrip('/').endswith(f':{port}') for h in (handlers.get('Handlers') or {}).values()):
            out.append(int(p))
    return out


def serve(on: bool, port: int, https_port: int = 443):
    """Serve this server at the computer's HTTPS address on the tailnet, at https_port (in the background, kept), or stop.
    Not allowed by the tailnet yet: NeedsEnabling, with the page to allow it (tailscale itself would sit
    waiting for that, link printed)."""
    import re
    if on and not status(port, https_port).get('https'):
        raise NeedsEnabling(ADMIN_DNS)
    try:
        if on:
            r = _run('serve', '--bg', f'--https={https_port}', f'http://127.0.0.1:{port}', timeout=20)
        else:  # (off wherever it's served, which may be a port it was set to before; the computer's other apps left as they are)
            for p in served_at(port) or [https_port]:
                r = _run('serve', f'--https={p}', 'off', timeout=20)
                if r.returncode:
                    break
    except subprocess.TimeoutExpired as e:
        text = (e.stdout or b'').decode(errors='ignore') if isinstance(e.stdout, bytes) else (e.stdout or '')
        link = re.search(r'https://login\.tailscale\.com/\S+', text)
        raise NeedsEnabling(link.group(0) if link else ADMIN_DNS)
    text = (r.stderr or '') + (r.stdout or '')
    if link := re.search(r'https://login\.tailscale\.com/\S+', text):
        raise NeedsEnabling(link.group(0))
    if r.returncode:
        raise RuntimeError(text.strip().splitlines()[-1] if text.strip() else 'tailscale failed')
