"""The server's fixed limits and paths, shared by its parts."""
from pathlib import Path

PAGES = Path(__file__).parent / 'pages'
MAX_BODY = 64 * 1024              # (the API's bodies: names, passwords, settings)
MAX_SYNC_BODY = 32 * 1024 * 1024  # (sync's: a whole copy of someone's data at most (bibcat's library the largest))
MAIL_KEEP_DAYS = 30               # (mail put away: kept this long, for undoing)
MAX_MAIL_BODY = 8 * 1024 * 1024   # (mail an app carries: what's sent, references with their notes, say)
MAX_MAIL_NOTE = 2000              # (the sender's note with it, letters)
MAX_MAIL_WAITING = 200            # (an app's mail an account has sent that the others haven't deleted, at most: no one's mailbox flooded)
SYNC_SAVED_KEEP = 10              # (an account's saved copies in an app, at most: the oldest go first)
SYNC_SAVED_DAYS = 30              # (and kept this long)
SYNC_KEEP_OPS = 5000              # (changes kept past the latest copy, for browsers a little behind)
API_PER_MINUTE = 240              # (per address)
NO_STORE = {'Cache-Control': 'no-store'}
# the admin page's number settings and their ranges (session_days 0: not staying signed in)
NUMBERS = {'session_days': (0, 365), 'login_tries': (3, 50), 'login_lock_minutes': (1, 1440), 'log_days': (7, 365),
           'backup_hours': (0, 168), 'backup_keep': (1, 100)}
