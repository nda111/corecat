"""Synced data sent back as it's kept: its JSON is text in the database already, so the answer is put together from that text, piece by
piece. (Read into objects and written out again, an account's own 100 MB took more than a small server has: the security review, 2026-12-17.)"""
import json

PIECE = 1024 * 1024        # (about as much read from the database at once)
MOST_SINCE = 32 * 1024 * 1024  # (one answer of changes "since": past this, `more` says to ask again)
_s = lambda x: json.dumps(x, separators=(',', ':'))


def sizes(db, table: str, where: str, args: tuple, after: int, upto: int, limit: int) -> list:
    """[(seq, length)] of the changes after a number, in order"""
    return [(r['seq'], r['n']) for r in db.q(f'select seq, length(body) n from {table} where {where} and seq > ? and seq <= ? order by seq limit ?', *args, after, upto, limit)]


def changes(db, table: str, where: str, args: tuple, listed: list, user: bool = False):
    """These changes as JSON text, a list's inside: {"seq", "id", "device"(, "user"), "body"}, a few at a time"""
    i, first = 0, True
    while i < len(listed):
        n, size = 1, listed[i][1]
        while i + n < len(listed) and n < 500 and size + listed[i + n][1] <= PIECE:
            size += listed[i + n][1]
            n += 1
        out = []
        for r in db.q(f'select * from {table} where {where} and seq >= ? and seq <= ? order by seq', *args, listed[i][0], listed[i + n - 1][0]):
            who = f',"user":{_s(r["user_id"])}' if user else ''
            out.append(f'{"" if first else ","}{{"seq":{r["seq"]},"id":{_s(r["op_id"])},"device":{_s(r["device"])}{who},"body":{r["body"]}}}')
            first = False
        i += n
        yield ''.join(out)


def state(db, snap, table: str, where: str, args: tuple, head: int, user: bool = False, end: str = ''):
    """{"snapshot": {"seq", "at", "body"} or null, "ops": [...]`end`}: the latest copy and every change after it"""
    if snap:
        yield f'{{"snapshot":{{"seq":{snap["seq"]},"at":{_s(snap["at"])},"body":'
        yield snap['body']
        yield '},"ops":['
    else:
        yield '{"snapshot":null,"ops":['
    at = snap['seq'] if snap else 0
    while listed := sizes(db, table, where, args, at, head, 5000):
        for k, piece in enumerate(changes(db, table, where, args, listed, user)):
            yield (',' if k == 0 and at != (snap['seq'] if snap else 0) else '') + piece
        at = listed[-1][0]
    yield f']{end}}}'


def since(db, table: str, where: str, args: tuple, after: int, head, user: bool = False):
    """{"ops": [...], "head", "more"}: the changes after a number, 1000 or so many bytes at most. `head()`: the latest there is, asked as
    they're read"""
    head = head()
    listed = sizes(db, table, where, args, after, head, 1001)
    keep, size = [], 0
    for x in listed[:1000]:
        if keep and size + x[1] > MOST_SINCE:
            break
        keep.append(x)
        size += x[1]
    yield '{"ops":['
    yield from changes(db, table, where, args, keep, user)
    yield f'],"head":{head},"more":{"true" if len(keep) < len(listed) else "false"}}}'
