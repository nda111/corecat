"""Trains the command window's close classifier from data.tsv and writes ui/src/ask/close-after.weights.ts.
Logistic regression over character 1–4-grams of the prompt (lowercased, spaces folded, padded with a space), each hashed with
FNV-1a (32-bit, over code points) into 2^14 buckets, present or not. Plain Python, no dependency: a few hundred rows train in
seconds. Held out a fifth first, to say how it does; then trained on all of it. Only weights that matter are kept.
The same features in TypeScript: close-after.ts (features()), which must stay in step with this.
Run: python3 ui/scripts/close-after/train.py"""
import math, pathlib, random

HERE = pathlib.Path(__file__).parent
OUT = HERE.parent.parent / 'src/ask/close-after.weights.ts'
BUCKETS = 1 << 14
random.seed(7)


def fnv(s):
    h = 2166136261
    for ch in s:
        h = ((h ^ ord(ch)) * 16777619) & 0xFFFFFFFF
    return h


def features(prompt):
    t = ' ' + ' '.join(prompt.lower().split()) + ' '
    out = set()
    for n in range(1, 5):
        for i in range(len(t) - n + 1):
            out.add(fnv(t[i:i + n]) % BUCKETS)
    return out


def train(rows, epochs=40, rate=0.3, l2=1e-4):
    w, b = {}, 0.0
    data = [(features(p), l) for l, p in rows]
    for e in range(epochs):
        random.shuffle(data)
        for f, l in data:
            z = b + sum(w.get(i, 0.0) for i in f)
            p = 1 / (1 + math.exp(-max(-30, min(30, z))))
            g = p - l
            b -= rate * g
            for i in f:
                w[i] = w.get(i, 0.0) * (1 - rate * l2) - rate * g
        rate *= 0.92
    return w, b


def prob(w, b, prompt):
    z = b + sum(w.get(i, 0.0) for i in features(prompt))
    return 1 / (1 + math.exp(-max(-30, min(30, z))))


rows = [(int(l), p) for l, p in (line.split('\t', 1) for line in (HERE / 'data.tsv').read_text().splitlines() if line)]
random.shuffle(rows)
cut = len(rows) // 5
w, b = train(rows[cut:])
THRESHOLD = 0.6  # (leaning toward keeping it open)
right = sum((prob(w, b, p) > THRESHOLD) == bool(l) for l, p in rows[:cut])
print(f'held out: {right}/{cut} right ({right / cut:.1%})')
w, b = train(rows)
kept = sorted((i, round(v, 3)) for i, v in w.items() if abs(v) >= 0.02)
OUT.write_text(
    '// Made by ui/scripts/close-after/train.py from data.tsv (invented prompts): do not edit by hand. Logistic regression over hashed\n'
    f'// character 1–4-grams ({BUCKETS} buckets): the bias, the threshold, and the buckets whose weight matters (I) with their weights (W).\n'
    f'export const B = {round(b, 4)}\nexport const T = {THRESHOLD}\nexport const N = {BUCKETS}\n'
    f'export const I = [{",".join(str(i) for i, _ in kept)}]\n'
    f'export const W = [{",".join(str(v) for _, v in kept)}]\n')
print(f'{len(kept)} weights kept, {OUT.stat().st_size // 1024} KB -> {OUT}')
for p in ['Move these to Reading', '요약해 줘', 'Fill these from their DOIs', '고른 참고문헌 중에 중복된 게 있는지 찾아 줘', 'Share it', 'Which one?',
          '빈칸을 DOI로 채워 줘', '이 목록을 주제별로 묶어 줘', 'what is this paper about', 'close the youtube tabs', 'Hello']:
    print(f'  {prob(w, b, p):.2f}  {p}')
