"""The command window's close classifier (ui/src/ask/close-after.ts): its labelled set, invented for it (no one's real prompts).
1 = close (a change to watch on the page), 0 = keep open (an answer to read, a question, or unsure).
Prompts as people in CSW Studio's apps might type them (tabs, references, PDFs, files), in English and Korean, made from phrasings
crossed with things, then a few hand-written ones. Written to data.tsv (label <tab> prompt).
Run: python3 ui/scripts/close-after/make_data.py"""
import itertools, pathlib, random

random.seed(13)
HERE = pathlib.Path(__file__).parent

THINGS_EN = ['these tabs', 'this window', 'the picked references', 'these three papers', 'this PDF', 'pages 3 to 5', 'the selected files',
             'this folder', 'the reading list', 'my duplicates', 'these notes', 'the attached file', 'all of them', 'this one',
             'the old tabs', 'the scanned pages', 'the 2019 papers', 'everything in Inbox']
THINGS_KO = ['이 탭들', '이 창', '고른 참고문헌', '이 논문 세 개', '이 PDF', '3쪽부터 5쪽', '고른 파일', '이 폴더', '읽을 목록', '중복된 것',
             '이 메모들', '첨부한 파일', '전부', '이거', '오래된 탭', '스캔한 쪽', '2019년 논문', '받은 편지함에 있는 것']

CLOSE_EN = ['move {} to Reading', 'close {}', 'rename {} by title', 'delete {}', 'remove {}', 'tidy up {}', 'organize {} by topic',
            'merge {}', 'sort {} by year', 'group {} by site', 'tag {} as ML', 'fill {} from their DOIs', 'export {} as BibTeX',
            'share {} with Ann', 'rotate {}', 'compress {}', 'split {}', 'archive {}', 'pin {}', 'put {} in a new folder',
            'mark {} as read', 'trash {}', 'restore {}', 'duplicate {}', 'add {} to my library', 'lock {}', 'clean up {}',
            'please move {} into Archive', 'make a collection from {}', 'set the year of {} to 2020', 'change the titles of {} to title case',
            'apply the APA style to {}', 'combine {} into one PDF', 'save {} to my files', 'download {}', 'open {} in new tabs']
OPEN_EN = ['what is in {}', 'why are {} duplicated', 'how many are in {}', 'explain {}', 'summarize {}', 'give me a summary of {}',
           'find the methods in {}', 'which of {} mention transformers', 'compare {}', 'translate {} into Korean', 'tell me about {}',
           'list the authors of {}', 'is there a newer version of {}', 'what does {} say about attention', 'describe {}',
           'what should I read first in {}', 'any duplicates in {}?', 'can you check {} for errors?', 'where did {} come from',
           'who wrote {}', 'when was {} published', 'show me the key points of {}', 'what are {} about', 'look up the DOI of {}',
           'help me understand {}', 'quiz me on {}', 'what would you do with {}?', 'do {} cite each other?']
CLOSE_KO = ['{} 읽을 목록으로 옮겨 줘', '{} 닫아 줘', '{} 제목으로 이름 바꿔 줘', '{} 지워 줘', '{} 삭제해 줘', '{} 정리해 줘', '{} 주제별로 정리해',
            '{} 합쳐 줘', '{} 연도순으로 정렬해 줘', '{} 사이트별로 묶어 줘', '{}에 ML 태그 달아 줘', '{} DOI로 채워 줘', '{} BibTeX로 내보내 줘',
            '{} 앤한테 공유해 줘', '{} 돌려 줘', '{} 압축해 줘', '{} 나눠 줘', '{} 보관해 줘', '{} 고정해 줘', '{} 새 폴더에 넣어 줘',
            '{} 읽음으로 표시해 줘', '{} 휴지통에 버려', '{} 되살려 줘', '{} 복사해 줘', '{} 내 서재에 추가해', '{} 잠가 줘', '{} 깔끔하게 치워 줘',
            '{} 보관함으로 옮겨', '{}으로 컬렉션 만들어 줘', '{} 연도를 2020으로 바꿔', '{} 제목 첫 글자 대문자로 고쳐 줘', '{} APA 형식으로 맞춰 줘',
            '{} 하나의 PDF로 합쳐', '{} 내 파일에 저장해', '{} 내려받아 줘', '{} 새 탭으로 열어 줘']
OPEN_KO = ['{}에 뭐가 있어?', '{} 왜 중복됐어?', '{} 몇 개야?', '{} 설명해 줘', '{} 요약해 줘', '{} 요약 좀', '{}에서 방법론 찾아 줘',
           '{} 중에 트랜스포머 얘기하는 거 뭐야', '{} 비교해 줘', '{} 한국어로 번역해 줘', '{}에 대해 알려 줘', '{} 저자 목록 알려 줘',
           '{} 새 버전 있어?', '{}에서 어텐션에 대해 뭐라고 해?', '{} 어떤 내용이야', '{} 중에 뭐부터 읽을까?', '{}에 중복 있어?',
           '{} 틀린 데 있는지 봐 줄래?', '{} 어디서 온 거야', '{} 누가 썼어', '{} 언제 나왔어', '{} 핵심만 보여 줘', '{} 무슨 내용이야',
           '{} DOI 찾아 줘', '{} 이해하게 도와줘', '{}로 퀴즈 내 줘', '너라면 {} 어떻게 할래?', '{} 서로 인용해?']
HAND = [  # (more as people type: short, no object, mixed)
    (1, 'Organize'), (1, 'Tidy these'), (1, 'Export it'), (1, 'Share it'), (1, 'Protect it'), (1, 'close all'), (1, 'sort by date'),
    (1, 'dedupe'), (1, 'merge the duplicates'), (1, 'move to trash'), (1, 'new folder called Drafts'), (1, 'rename to final.pdf'),
    (1, '정리'), (1, '다 닫아'), (1, '날짜순 정렬'), (1, '중복 합쳐'), (1, '휴지통으로'), (1, 'Drafts라는 새 폴더'), (1, 'final.pdf로 이름 바꿔'),
    (1, '이거 지워'), (1, '전부 옮겨'), (1, 'ok do it'), (1, '그렇게 해 줘'), (1, 'yes, merge them'), (1, '응 합쳐'),
    (0, 'Which one?'), (0, 'Any?'), (0, 'Who answers?'), (0, 'Still there?'), (0, 'Hello'), (0, 'hi'), (0, '안녕'), (0, 'thanks'),
    (0, '고마워'), (0, 'hmm'), (0, 'why?'), (0, '왜?'), (0, 'what now'), (0, '이제 뭐 해?'), (0, 'is that right?'), (0, '맞아?'),
    (0, 'what can you do here'), (0, '여기서 뭘 할 수 있어?'), (0, 'how does this work'), (0, '이거 어떻게 써?'), (0, 'more detail'),
    (0, '더 자세히'), (0, 'and the second one?'), (0, '두 번째 건?'), (0, 'in short?'), (0, '짧게 말하면?'), (0, 'go on'), (0, '계속해'),
]


def made(templates, things, label, most):
    rows = [(label, t.format(x)) for t, x in itertools.product(templates, things)]
    random.shuffle(rows)
    return rows[:most]


rows = made(CLOSE_EN, THINGS_EN, 1, 160) + made(OPEN_EN, THINGS_EN, 0, 160) + made(CLOSE_KO, THINGS_KO, 1, 160) + made(OPEN_KO, THINGS_KO, 0, 160) + HAND
for i, (l, p) in enumerate(rows):  # (some as typed: first letter capital, no final punctuation, or a "please")
    if i % 5 == 0: p = p[:1].upper() + p[1:]
    if i % 7 == 0 and l == 1 and p.isascii(): p = 'please ' + p
    rows[i] = (l, p)
random.shuffle(rows)
(HERE / 'data.tsv').write_text(''.join(f'{l}\t{p}\n' for l, p in rows))
print(len(rows), 'rows,', sum(l for l, _ in rows), 'close')
