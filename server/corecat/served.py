"""A person's file, as the server hands its bytes to a browser: the type it's said to be, and the headers with it. The server's own
pages (signing in, the account, the admin's) are at the same address as these bytes, so nothing anyone has uploaded may ever run there.

An uploader says a file's type; it's never believed as it is. It's read as one plain `type/subtype` (kind), and only the types listed
here are shown by the browser itself (a picture, a video, sound, a PDF, a text, as text/plain always); all else is bytes to download. On
top of that each answer says it's a page of no site, that may load and run nothing (a sandbox).

For the apps' plugins too, for files they serve themselves:

    from corecat.served import file_answer
    media_type, headers = file_answer(type, name, download=True)
    return FileResponse(path, media_type=media_type, headers={**headers, 'Cache-Control': ...})    (or a StreamingResponse)"""
import re
from urllib.parse import quote

BYTES = 'application/octet-stream'
PLAIN = re.compile(r'^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$')
SAME = {'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg', 'image/x-png': 'image/png', 'image/x-ms-bmp': 'image/bmp',
        'image/vnd.microsoft.icon': 'image/x-icon', 'audio/mp3': 'audio/mpeg', 'audio/x-mp3': 'audio/mpeg', 'audio/m4a': 'audio/mp4',
        'audio/x-m4a': 'audio/mp4', 'audio/x-aac': 'audio/aac', 'audio/x-wav': 'audio/wav', 'audio/wave': 'audio/wav', 'audio/vnd.wave': 'audio/wav',
        'audio/x-flac': 'audio/flac', 'video/x-m4v': 'video/mp4', 'application/x-pdf': 'application/pdf'}
IMAGES = {'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif', 'image/bmp', 'image/x-icon'}
MEDIA = {'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/wav', 'audio/flac', 'audio/ogg', 'audio/opus', 'audio/webm',
         'video/mp4', 'video/webm', 'video/ogg', 'video/quicktime', 'video/x-matroska'}
PDF = 'application/pdf'
SVG = 'image/svg+xml'  # (a drawing that may hold a script: shown by an <img> only, where none runs; opened by itself, a download)
TEXTS = {'text/plain', 'text/markdown', 'text/x-markdown', 'text/csv', 'text/tab-separated-values', 'text/css', 'text/javascript', 'text/x-python',
         'text/x-script.python', 'text/x-c', 'text/x-csrc', 'text/x-c++src', 'text/x-chdr', 'text/x-java', 'text/x-java-source', 'text/x-tex',
         'text/x-bibtex', 'text/x-log', 'text/x-sh', 'text/x-rust', 'text/x-go', 'text/yaml', 'text/x-yaml', 'text/vtt', 'application/json',
         'application/x-ndjson', 'application/yaml', 'application/x-yaml', 'application/toml', 'application/x-sh', 'application/x-bibtex',
         'application/x-tex', 'application/x-subrip'}


def kind(type) -> str:
    """A type as said by whoever sent the file, as one plain type/subtype in small letters, or 'application/octet-stream'. (Its
    parameters dropped; two types, a space in it, anything odd: not one)"""
    t = str(type or '').split(';')[0].strip(' \t').lower()
    return SAME.get(t, t) if PLAIN.match(t) else BYTES


def shown(type) -> bool:
    """Does the browser show a file of this type itself, opened at its address (else it's downloaded)?"""
    k = kind(type)
    return k in IMAGES or k in MEDIA or k in TEXTS or k == PDF


def file_answer(type='', name: str | None = None, *, download: bool = False, sealed: bool = False, any_site: bool = False) -> tuple[str, dict]:
    """(the media type, the headers) to answer a file's bytes with. `name`: what it's saved as (None: not said); `download`: even one
    the browser could show; `sealed`: locked, or no one's to look at here: bytes only. `any_site`: read by pages of other sites, with no
    sign-in (a signed address, a link)"""
    k = BYTES if sealed else kind(type)
    open_ = not download and not sealed and shown(k)
    out = {
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Content-Disposition': ('inline' if open_ else 'attachment') + (f"; filename*=UTF-8''{quote(name, safe='')}" if name else ''),
        'Cross-Origin-Resource-Policy': 'cross-origin' if any_site else 'same-origin',
    }
    csp = "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    # (the browser's own PDF viewer doesn't open in a sandbox; what it shows isn't a page, and runs nothing on this address)
    out['Content-Security-Policy'] = f"{csp}; object-src 'self'; frame-src 'self'" if k == PDF and open_ else f'{csp}; sandbox'
    if k in TEXTS:
        k = 'text/plain; charset=utf-8'
    elif not (k in IMAGES or k in MEDIA or k in (PDF, SVG)):
        k = BYTES
    return k, out
