"""JSON as a browser has it (1.12.0): never NaN, Infinity or -Infinity, nor a number too big for a float (1e400, which Python takes as
inf). Python's json takes and writes them, and JSON.parse refuses the text then: a change kept with one would stop the account's
sync for good. So what comes in is read with loads (ValueError: not such JSON), and what's kept is written with dumps (ValueError
should anything of the server's own have one)."""
import json
import math


def _constant(name):
    raise ValueError(f'not JSON: {name}')


def _float(text):
    f = float(text)
    if not math.isfinite(f):
        raise ValueError(f'not JSON: {text[:40]} (too big a number)')
    return f


def loads(raw):
    """json.loads, as a browser's JSON.parse has it: ValueError for NaN, Infinity, or a number past a float's"""
    return json.loads(raw, parse_constant=_constant, parse_float=_float)


def dumps(value, **kw) -> str:
    """json.dumps, compact, never writing NaN or Infinity (ValueError)"""
    kw.setdefault('separators', (',', ':'))
    return json.dumps(value, allow_nan=False, **kw)
