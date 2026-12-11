"""Passwords (scrypt, from the standard library) and sessions (a random token in an HttpOnly cookie; the
database keeps only its hash, so a copy of it can't sign anyone in)."""
import base64
import hashlib
import hmac
import secrets
import time

N, R, P = 2 ** 14, 8, 1
COOKIE = 'corecat_session'
KEEP = 'corecat_keep'  # ("stay signed in" as the last sign-in here asked: '0' not)
MORE = 'corecat_more'  # (the other accounts signed in in this browser: their tokens, comma-separated; see core.accounts_of)
MAX_ACCOUNTS = 5
TOKEN_DAYS = 30  # (a token given to a hub: lasts this long from when it was last used, or until ended from the account page or the admin's)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=N, r=R, p=P, dklen=32)
    return f'scrypt${N}${R}${P}${base64.b64encode(salt).decode()}${base64.b64encode(key).decode()}'


def check_password(password: str, stored: str) -> bool:
    try:
        _, n, r, p, salt, key = stored.split('$')
        got = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p), dklen=32)
        return hmac.compare_digest(got, base64.b64decode(key))
    except Exception:
        return False


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def new_session(db, user_id: int, agent: str = '', ip: str = '', keep: bool = True) -> str:
    token = secrets.token_urlsafe(32)
    now = time.time()
    # (not kept, "stay signed in" unticked: a day at most on the server; the cookie goes as the browser closes)
    db.run('insert into sessions (token, user_id, created_at, expires_at, agent, ip, last_seen) values (?, ?, ?, ?, ?, ?, ?)',
           token_hash(token), user_id, now, now + (session_seconds(db) if keep else 86400), agent[:200], ip[:64], now)
    return token


def new_token(db, user_id: int, client: str, apps=None, agent: str = '', ip: str = '') -> str:
    """A token for a hub (or an extension) to use as `Authorization: Bearer`: a session of its own kind, listed and
    ended as the others are. `apps`: the apps it may be used for (None: all)."""
    import json
    token = secrets.token_urlsafe(32)
    now = time.time()
    db.run("insert into sessions (token, user_id, created_at, expires_at, agent, ip, last_seen, kind, apps, client) values (?, ?, ?, ?, ?, ?, ?, 'token', ?, ?)",
           token_hash(token), user_id, now, now + TOKEN_DAYS * 86400, agent[:200], ip[:64], now, json.dumps(list(apps)) if apps else None, client[:200])
    return token


# How long a sign-in lasts: 'session_days' (the admin page's); 0: not kept, the cookie goes as the browser
# closes (and on the server after a day, should the browser keep it, restoring its tabs)
def session_seconds(db) -> float:
    days = float(db.setting('session_days') or 0)
    return (days or 1) * 86400


def session_user(db, token, touch=True, ip=None):
    if not token:
        return None
    now = time.time()
    row = db.one('''select u.*, s.last_seen session_seen, s.ip session_ip, s.created_at session_created, s.kind session_kind, s.apps session_apps
                    from sessions s join users u on u.id = s.user_id
                    where s.token = ? and s.expires_at > ? and u.disabled = 0''', token_hash(token), now)
    if row and touch:
        db.run('update users set last_seen = ? where id = ?', now, row['id'])
        # (the sign-in's own: when last used, from where; a minute apart is enough, or a new address)
        if now - (row['session_seen'] or 0) > 60 or (ip and ip != row['session_ip']):
            db.run('update sessions set last_seen = ?, ip = coalesce(?, ip) where token = ?', now, ip, token_hash(token))
            # (a token: its TOKEN_DAYS counted again from now, each time it's used (a minute apart at most): a hub in use
            # stays connected; one left unused that long, gone)
            if row['session_kind'] == 'token':
                db.run('update sessions set expires_at = ? where token = ?', now + TOKEN_DAYS * 86400, token_hash(token))
    return row


def end_session(db, token):
    if token:
        db.run('delete from sessions where token = ?', token_hash(token))


# A username: letters, digits, . _ - (2–14: as long as shows whole, as the account page's heading too); a
# password: 8 characters or more
USERNAME_MAX, NAME_MAX = 14, 24  # (the name to go by: see app.clean_name)


def valid_username(name: str) -> bool:
    return isinstance(name, str) and 2 <= len(name) <= USERNAME_MAX and all(c.isalnum() or c in '._-' for c in name)


def valid_password(password: str) -> bool:
    return isinstance(password, str) and 8 <= len(password) <= 256


# Too many wrong passwords from one address: it waits a while (in memory: forgotten on restart). How many,
# and how long: the admin page's 'login_tries' and 'login_lock_minutes', asked each time (see `limits`).
class Throttle:
    def __init__(self, limits=lambda: (5, 600)):
        self.limits, self.seen = limits, {}

    def blocked(self, key) -> bool:
        tries, window = self.limits()
        now = time.time()
        recent = [t for t in self.seen.get(key, []) if now - t < window]
        if recent:
            self.seen[key] = recent
        else:
            self.seen.pop(key, None)  # (nothing recent: forgotten, not kept as an empty list)
        if len(self.seen) > 10000:  # (many addresses: those gone quiet forgotten, so it can't grow without end)
            for k in [k for k, v in self.seen.items() if not v or now - v[-1] >= window]:
                self.seen.pop(k, None)
        return len(recent) >= tries

    def failed(self, key):
        self.seen.setdefault(key, []).append(time.time())

    def clear(self, key):
        self.seen.pop(key, None)
