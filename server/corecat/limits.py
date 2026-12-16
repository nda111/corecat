"""The server's fixed limits and paths, shared by its parts."""
from pathlib import Path

PAGES = Path(__file__).parent / 'pages'
MAX_BODY = 64 * 1024              # (the API's bodies: names, passwords, settings)
MAX_SYNC_BODY = 32 * 1024 * 1024  # (sync's: a whole copy of someone's data at most (bibcat's library the largest))
MAX_SYNC_OPS = 16 * 1024 * 1024   # (changes sent at once: 500 at most, as the pages send them)
MAX_UNZIP = 100                   # (how many times its size a gzipped body may unpack to, past 1 MB: real data is 5 to 20)
MAX_JSON = 320 * 1024 * 1024      # (what a body's JSON may take in memory, as reckoned before it's read: see core.weight)
LARGE = 1024 * 1024               # (a body past this: two at a time for an account, eight from an address)
MAX_SAVED = 128 * 1024 * 1024     # (one saved copy of an account's data in an app)
BODY_IDLE = 30                    # (seconds a body may stop coming before it's given up on)
BODY_LONG = 900                   # (and in all)
SYNC_FLOOR = 256 * 1024 * 1024    # (free disk below which nothing more is synced: a full disk stops the server for everyone)
MAIL_KEEP_DAYS = 30               # (mail put away: kept this long, for undoing)
MAX_MAIL_BODY = 8 * 1024 * 1024   # (mail an app carries: what's sent, references with their notes, say)
MAX_MAIL_NOTE = 2000              # (the sender's note with it, letters)
MAX_MAIL_WAITING = 200            # (an app's mail an account has sent that the others haven't deleted, at most: no one's mailbox flooded)
SYNC_SAVED_KEEP = 10              # (an account's saved copies in an app, at most: the oldest go first)
SYNC_SAVED_DAYS = 30              # (and kept this long)
SYNC_KEEP_OPS = 5000              # (changes kept past the latest copy, for browsers a little behind)
API_PER_MINUTE = 240              # (per address)
# (the store's bytes: blocks sent, and files read by a signed address or a link, counted apart, a block or a range a request: a big
# file is thousands of them (5 GB: 1,250 blocks of 4 MB), and 240 a minute would hold an upload to 16 MB/s)
FILES_PER_MINUTE = 3000
# (an upload's start says all its blocks, ~77 bytes each: 32 MB of them, some 435,000 blocks, a file of about 1.7 TB at 4 MB a block)
MAX_STORE_BEGIN = 32 * 1024 * 1024
NO_STORE = {'Cache-Control': 'no-store'}
# the admin page's number settings and their ranges (session_days 0: not staying signed in)
NUMBERS = {'session_days': (0, 365), 'login_tries': (3, 50), 'login_lock_minutes': (1, 1440), 'log_days': (7, 365),
           'backup_hours': (0, 168), 'backup_keep': (1, 100)}
