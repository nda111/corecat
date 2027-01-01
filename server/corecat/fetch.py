"""Fetching from the web for an app's server side (1.13.0), safely: dbcat's upload from a URL, bibcat's fill from a DOI or arXiv.

    got = core.fetch('https://api.crossref.org/works/10.1000/x', headers={'Accept': 'application/vnd.citationstyles.csl+json'},
                     most=2_000_000, seconds=15, app='bibcat')
    got -> {'status': 200, 'type': 'application/json', 'bytes': b'...', 'url': <the last one, after redirects>, 'name': 'x',
            'headers': {'retry-after': '120', ...}}       (each name in lower case, its first value; no cookies)

A server sits beside the person's other machines, so what it fetches must never be one of them:
- http and https only, no user or password in the URL;
- every address the name resolves to is checked, and the connection made to that very address (TLS still checks the name), so a
  name can't resolve to a public address for the check and a private one for the fetch. If any of its addresses isn't public
  (loopback, private, link-local, carrier-grade NAT, multicast, reserved, an IPv4 one inside IPv6), it isn't fetched;
- each redirect is checked again, at most REDIRECTS of them;
- at most `most` bytes (FetchError 'too-big' past it, as it's read) and `seconds` in all;
- the User-Agent is corecat's own, with the app's name and nothing about the person; the caller may give only HEADERS.
A status that isn't 2xx is given back as it is, not raised (a 404 is an answer). FetchError(code, message): 'bad-url', 'not-allowed',
'too-big', 'too-many-redirects', 'timeout', 'failed'.

core.fetch is a plain attribute of core: a test may put its own in its place."""
import http.client
import ipaddress
import re
import socket
import ssl
import time
from urllib.parse import unquote, urljoin, urlsplit

from . import __version__

MOST = 50 * 1024 * 1024    # (bytes, at most, unless the caller asks for fewer: a caller may ask for up to MOST_ASKED)
MOST_ASKED = 512 * 1024 * 1024
SECONDS = 20
SECONDS_MOST = 120
REDIRECTS = 5
HEADERS = ('accept', 'accept-language', 'range', 'if-none-match', 'if-modified-since')
CHUNK = 64 * 1024
NAME_MOST = 255


class FetchError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code, self.message = code, message


def public(ip: str) -> bool:
    """Is this address one of the public internet's? (the check, here so a test can put its own in its place)"""
    a = ipaddress.ip_address(ip.split('%', 1)[0])
    if isinstance(a, ipaddress.IPv6Address):
        inner = a.ipv4_mapped or a.sixtofour or (a.teredo[1] if a.teredo else None)
        if inner is not None or a in ipaddress.ip_network('64:ff9b::/96'):
            return False
    return a.is_global and not a.is_multicast and not a.is_reserved and not a.is_private and not a.is_loopback and not a.is_link_local


def _name(disposition: str, url: str) -> str:
    """The file's name: Content-Disposition's (filename*= first), else the URL's last part"""
    name = ''
    m = re.search(r"filename\*\s*=\s*([^']*)'[^']*'([^;]+)", disposition or '', re.I)
    if m:
        try:
            name = unquote(m.group(2).strip().strip('"'), encoding=m.group(1) or 'utf-8')
        except LookupError:
            name = ''
    if not name:
        m = re.search(r'filename\s*=\s*"([^"]*)"|filename\s*=\s*([^;]+)', disposition or '', re.I)
        if m:
            name = (m.group(1) if m.group(1) is not None else m.group(2)).strip()
    if not name:
        name = unquote(urlsplit(url).path.rstrip('/').rsplit('/', 1)[-1])
    name = name.replace('\\', '/').rsplit('/', 1)[-1]
    name = ''.join(ch for ch in name if ch >= ' ' and ch != '\x7f').strip().strip('.')
    return name[:NAME_MOST]


def _headers(r) -> dict:
    """The answer's headers (1.13.0, bibcat's: Retry-After): each name in lower case, its first value; no cookies"""
    out = {}
    for k, v in r.getheaders()[:100]:
        k = k.lower()
        if k not in out and k not in ('set-cookie', 'set-cookie2'):
            out[k] = v[:2000]
    return out


def fetch(url: str, most: int = MOST, seconds: float = SECONDS, headers: dict | None = None, app: str = '') -> dict:
    if not isinstance(most, int) or isinstance(most, bool) or not 0 < most <= MOST_ASKED:
        raise ValueError(f'most: bytes, more than 0 and at most {MOST_ASKED}')
    if not isinstance(seconds, (int, float)) or not 0 < seconds <= SECONDS_MOST:
        raise ValueError(f'seconds: more than 0 and at most {SECONDS_MOST}')
    given = {}
    for k, v in (headers or {}).items():
        if not isinstance(k, str) or k.lower() not in HEADERS:
            raise ValueError(f'headers: only {", ".join(HEADERS)} (not {k!r})')
        if not isinstance(v, str) or any(ch in v for ch in '\r\n\0'):
            raise ValueError(f'headers: {k} is one line of text')
        given[k.lower()] = v
    agent = f'corecat/{__version__}' + (f' (+{re.sub(r"[^a-z0-9-]", "", app)[:40]})' if app else '')
    end = time.monotonic() + seconds
    left = lambda: max(0.05, end - time.monotonic())
    for hop in range(REDIRECTS + 1):
        u = urlsplit(url)
        if u.scheme not in ('http', 'https') or not u.hostname or u.username is not None or u.password is not None:
            raise FetchError('bad-url', 'Only an http or https address, with no name or password in it, can be fetched.')
        try:
            port = u.port or (443 if u.scheme == 'https' else 80)
        except ValueError:
            raise FetchError('bad-url', 'The address has a port that is not a number.') from None
        host = u.hostname
        try:
            found = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        except (socket.gaierror, UnicodeError):
            raise FetchError('failed', f'{host} could not be found.') from None
        ips = list(dict.fromkeys(f[4][0] for f in found))
        if not ips or not all(public(ip) for ip in ips):
            raise FetchError('not-allowed', f'{host} is not on the public internet, so the server does not fetch from it.')
        if time.monotonic() >= end:
            raise FetchError('timeout', f'It took more than {seconds} seconds.')
        sock = None
        try:
            ip = ips[0]
            sock = socket.create_connection((ip, port), timeout=left())
            if u.scheme == 'https':
                sock = ssl.create_default_context().wrap_socket(sock, server_hostname=host)
            conn = http.client.HTTPConnection(host, port, timeout=left())
            conn.sock = sock
            path = (u.path or '/') + (f'?{u.query}' if u.query else '')
            conn.putrequest('GET', path, skip_host=True, skip_accept_encoding=True)
            default = 443 if u.scheme == 'https' else 80
            conn.putheader('Host', (f'[{host}]' if ':' in host else host) + (f':{port}' if port != default else ''))
            conn.putheader('User-Agent', agent)
            conn.putheader('Accept-Encoding', 'identity')
            for k, v in given.items():
                conn.putheader('-'.join(w.capitalize() for w in k.split('-')), v)
            conn.endheaders()
            r = conn.getresponse()
            if r.status in (301, 302, 303, 307, 308) and r.getheader('Location'):
                url = urljoin(url, r.getheader('Location'))
                continue
            length = r.getheader('Content-Length')
            if length and length.isdigit() and int(length) > most:
                raise FetchError('too-big', f'It is {length} bytes, more than {most}.')
            body = bytearray()
            while True:
                if time.monotonic() >= end:
                    raise FetchError('timeout', f'It took more than {seconds} seconds.')
                # (what has come, not a whole chunk: a trickle is timed too. The connection may be closed already by http.client,
                # the response still read from its own file: the timeout set as it was made holds)
                piece = r.read1(CHUNK)
                if not piece:
                    break
                body += piece
                if len(body) > most:
                    raise FetchError('too-big', f'It is more than {most} bytes.')
            return {'status': r.status, 'type': (r.getheader('Content-Type') or '').split(';', 1)[0].strip().lower(),
                    'bytes': bytes(body), 'url': url, 'name': _name(r.getheader('Content-Disposition') or '', url),
                    'headers': _headers(r)}
        except FetchError:
            raise
        except (socket.timeout, TimeoutError):
            raise FetchError('timeout', f'It took more than {seconds} seconds.') from None
        except ssl.SSLError as e:
            raise FetchError('failed', f'Its secure connection could not be made ({e.reason or e}).') from None
        except (OSError, http.client.HTTPException) as e:
            raise FetchError('failed', f'It could not be fetched ({type(e).__name__}: {e}).') from None
        finally:
            if sock is not None:
                try:
                    sock.close()
                except OSError:
                    pass
    raise FetchError('too-many-redirects', f'It was sent on more than {REDIRECTS} times.')
