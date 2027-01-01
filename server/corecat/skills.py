"""Agent Skills in an app's plugin (1.12.0): App(..., skills='skills'), a folder of the app's package, one folder a skill:

    bibcat_server/skills/
      cite-check/
        SKILL.md              ---\\nname: cite-check\\ndescription: What it's for, and when to use it.\\n---\\n<the instructions>
        references/styles.md  (more, read when SKILL.md says to: text only)

    core.tools.skills(user)                          [{app, name, description, body, files: [{path, size}], meta}]: the running
                                                     apps' the account may use (askcat names them <app>:<name>). meta (1.12.0
                                                     final): the frontmatter's other keys (allowed-tools, compatibility, license,
                                                     metadata...), each as the text written, a map's or a list's as its lines:
                                                     corecat gives them no meaning
                                                     shown (1.13.0): {title: {en, ko}, description: {en, ko}}, for
                                                     people: from metadata's title, title-ko and description-ko (see shown());
                                                     needs, everywhere (1.13.0): for the command window's "/" menu
    core.tools.skill_file(user, app, name, path)     a file of one, its text (path as `files` gives it: references/...)

Read from the installed package (importlib.resources: a wheel's, as it is), once, as the server starts; never written, never run.
A skill is taken only as the spec has it, and only text: SKILL.md (its frontmatter's name, the folder's own name: a-z, 0-9 and -, 64 at
most; its description, 1,024 characters at most) and text files under references/. A skill with anything else (scripts, assets, a
program), or past SKILL_MOST (one SKILL.md) or SKILL_ALL (a skill in all), is refused, and the log says why: the others are taken."""
import re

NAME = re.compile(r'^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$')
DESCRIPTION_MOST = 1024
SKILL_MOST = 256 * 1024        # (bytes of one SKILL.md, at most)
SKILL_ALL = 2 * 1024 * 1024    # (bytes of one skill in all, at most)
SKILLS_MOST = 50               # (skills of one app, at most)
FILES_MOST = 100               # (files of one skill, at most)
DEPTH_MOST = 4                 # (folders under references/, at most)
META_MOST = 32                 # (frontmatter keys besides name and description, at most: kept as `meta`)
META_KEY = re.compile(r'^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$')
META_VALUE_MOST = 4096         # (characters of one of them, at most)
SKIP = {'__pycache__', '__init__.py'}  # (at the skills folder's top only: what a package of its own has)


class SkillError(ValueError):
    pass


NEEDS = ('document', 'page', 'selection', 'items')  # (what a skill may need of the command window's context: 1.13.0)
SHOWN_MOST = 200  # (characters of a title or a description for people, at most: 1.13.0)


def _metadata(text: str) -> dict:
    """metadata's own keys, as written under it (`  title-ko: 인용 확인`), its plain one-line values only"""
    out = {}
    for line in (text or '').splitlines():
        m = re.match(r'^\s*([A-Za-z0-9][A-Za-z0-9_.-]{0,63})\s*:\s*(.*?)\s*$', line)
        if m and m.group(2):
            v = m.group(2)
            if len(v) >= 2 and v[0] == v[-1] and v[0] in '\'"':
                v = v[1:-1]
            out[m.group(1)] = v
    return out


def shown(name: str, description: str, meta: dict) -> dict:
    """How a skill is shown to people (1.13.0), in English and Korean. The spec has no such keys, so they are under metadata:
        metadata:
          title: Check citations          (else the name, its - as spaces)
          title-ko: 인용 확인               (else the English title)
          description-ko: ...             (else the description)
          needs: document                 (1.13.0, the command window's "/" menu: what of the window's context it needs, one of
                                          NEEDS; else none, it fits anywhere)
          apps: everywhere                (1.13.0: shown in "/" in every app's window; else in its own app's only)"""
    m = _metadata(meta.get('metadata', ''))
    cut = lambda v: ' '.join(v.split())[:SHOWN_MOST]
    title = cut(m.get('title') or m.get('title-en') or name.replace('-', ' ').capitalize())
    needs = m.get('needs', '').strip().lower()
    return {'title': {'en': title, 'ko': cut(m.get('title-ko') or title)},
            'description': {'en': cut(description), 'ko': cut(m.get('description-ko') or description)},
            'needs': needs if needs in NEEDS else None, 'everywhere': m.get('apps', '').strip().lower() == 'everywhere'}


def _text(data: bytes, what: str) -> str:
    if b'\0' in data:
        raise SkillError(f'{what} is not text')
    try:
        return data.decode('utf-8')
    except UnicodeDecodeError:
        raise SkillError(f'{what} is not UTF-8 text') from None


def front(text: str) -> tuple[dict, str]:
    """SKILL.md's frontmatter (the simple YAML of the spec: key: value, one a line; a value may be quoted, or folded over the lines
    indented under it) and its body"""
    text = text.lstrip('\ufeff')
    if not text.startswith('---'):
        raise SkillError('SKILL.md starts with its frontmatter (---)')
    head, sep, body = text[3:].partition('\n---')
    if not sep:
        raise SkillError("SKILL.md's frontmatter has no end (---)")
    out, key, lines = {}, None, False
    for line in head.split('\n')[1:]:
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        if line[:1] in (' ', '\t'):
            # (under a key: folded into one line (>, or a plain value going on), or kept as lines (|, or a value of its own
            # lines, as metadata's map is), their text as written)
            if key is not None:
                out[key] = (out[key] + ('\n' if lines else ' ') + line.strip()).strip()
            continue
        k, colon, v = line.partition(':')
        if not colon:
            raise SkillError(f'frontmatter: not key: value: {line[:60]!r}')
        key, v = k.strip(), v.strip()
        lines = v in ('', '|', '|-')
        if v in ('>', '|', '>-', '|-'):
            v = ''
        elif len(v) >= 2 and v[0] == v[-1] and v[0] in '"\'':
            v = v[1:-1]
        out[key] = v
    return out, body.partition('\n')[2].lstrip('\n')


def _walk(folder, at: str, depth: int):
    for f in sorted(folder.iterdir(), key=lambda f: f.name):
        path = f'{at}/{f.name}' if at else f.name
        if f.is_dir():
            if depth >= DEPTH_MOST:
                raise SkillError(f'{path}: folders too deep')
            yield from _walk(f, path, depth + 1)
        else:
            yield path, f


def read_skill(folder) -> dict:
    """One skill, checked: {name, description, body, files: {path: text}}. SkillError: why it isn't taken"""
    name = folder.name
    if not NAME.match(name) or '--' in name:
        raise SkillError(f'{name!r} is not a skill\'s name (a-z, 0-9 and -, 64 at most)')
    files, total, md = {}, 0, None
    for path, f in _walk(folder, '', 0):
        if path != 'SKILL.md' and not path.startswith('references/'):
            raise SkillError(f'{path}: a skill here has only SKILL.md and references/ (text): no scripts, no assets')
        data = f.read_bytes()
        total += len(data)
        if path == 'SKILL.md' and len(data) > SKILL_MOST:
            raise SkillError(f'SKILL.md is {len(data)} bytes, past {SKILL_MOST}')
        if total > SKILL_ALL:
            raise SkillError(f'past {SKILL_ALL} bytes in all')
        if len(files) >= FILES_MOST:
            raise SkillError(f'more than {FILES_MOST} files')
        text = _text(data, path)
        if path == 'SKILL.md':
            md = text
        else:
            files[path] = text
    if md is None:
        raise SkillError('no SKILL.md')
    meta, body = front(md)
    if meta.get('name') != name:
        raise SkillError(f"its frontmatter's name ({meta.get('name')!r}) is not its folder's ({name!r})")
    what = meta.get('description', '').replace('\n', ' ')  # (one line, however it was written)
    if not isinstance(what, str) or not what.strip():
        raise SkillError('its frontmatter has no description')
    if len(what) > DESCRIPTION_MOST:
        raise SkillError(f'its description is past {DESCRIPTION_MOST} characters')
    rest = {k: v for k, v in meta.items() if k not in ('name', 'description')}
    if len(rest) > META_MOST or any(not META_KEY.match(k) or len(v) > META_VALUE_MOST for k, v in rest.items()):
        raise SkillError(f'its frontmatter has more than it may ({META_MOST} more keys, {META_VALUE_MOST} characters each)')
    return {'name': name, 'description': what.strip(), 'body': body, 'files': files, 'meta': rest,
            'shown': shown(name, what.strip(), rest)}


def load(app) -> dict:
    """An app's skills, by name (those not taken: logged, and left out)"""
    root = getattr(app, 'skills', None)
    if root is None:
        return {}
    out = {}
    try:
        if not root.is_dir():
            print(f'skills: {app.name} has no skills folder at {root}', flush=True)
            return {}
        folders = sorted(root.iterdir(), key=lambda f: f.name)
    except Exception as e:
        print(f'skills: {app.name}: could not read its skills: {e}', flush=True)
        return {}
    for f in folders:
        if f.name in SKIP or f.name.startswith('.'):
            continue
        if not f.is_dir():
            print(f'skills: {app.name}: {f.name} is not a skill (a folder with SKILL.md): left out', flush=True)
            continue
        if len(out) >= SKILLS_MOST:
            print(f'skills: {app.name}: more than {SKILLS_MOST} skills: the rest left out', flush=True)
            break
        try:
            out[f.name] = read_skill(f)
        except SkillError as e:
            print(f'skills: {app.name}: {f.name} refused: {e}', flush=True)
        except Exception as e:
            print(f'skills: {app.name}: {f.name} could not be read: {e}', flush=True)
    return out
