"""The CSW Studio apps' icons from one drawing, all the same way (as pdfcat's and bibcat's make.py had it): the drawing in one colour
(#000 in it becomes the app's), cut to its own bounds made square, so each app's picture is the same size as the others'.

  app-192.png, app-512.png   the drawing alone, 116/128 of the square (an installed app's icon, a phone's start screen)
  app-maskable-512.png       on the paper colour, 80/128: the system cuts it to a shape of its own
  icon32.png                 the tab's
  icon32-dark.png            the tab's in a dark browser (dark_color: white, say), if asked for
  <n>.png (16, 32, 48, 128)  an extension's (ext_dir)
  preview.png                what a link shows in a chat app (KakaoTalk, Slack: og:image), 1200 x 630, light: on white, the
                             drawing big at the left, a little past the edge, and the app's name beside it (preview())

Run: uv run python ui/icons/make.py RAW.svg --color '#17703a' --app-dir apps/web/public/icons [--ext-dir apps/extension/public/icon]
     [--paper '#fff'] [--dark-color '#fff'] [--preview NAME --preview-to preview.png]
     [--og-url https://<app>.ghyeok.com/ --og-title NAME --og-description TEXT], from corecat's folder (its uv environment has Playwright), or import make() from an app's own script for more
     (pdfcat's sheet of paper, say)."""
import argparse
import base64
import html
import pathlib
import re

ALONE, MASKED = 116, 80  # (of 128)
WIDE, HIGH = 1200, 630  # (a link's preview: what chat apps and og:image ask for)
FONT = pathlib.Path(__file__).resolve().parents[1] / 'src/fonts/archivo/archivo-latin-wght-normal.woff2'
EXT_SIZES = (16, 32, 48, 128)


def shapes(svg: str, color: str) -> tuple[str, str]:
    """The drawing's inside and its viewBox, its black (#000, #000000 or `black`, as the drawing has it) the colour asked for."""
    box = re.search(r'viewBox="([^"]+)"', svg)
    inner = re.sub(r'^\s*(<\?xml[^>]*>\s*)?<svg[^>]*>|</svg>\s*$', '', svg.strip())
    black = re.compile(r'#000000\b|#000\b|(?<=["\':\s])black\b', re.I)  # (#000000 before #000: not left with its last 000)
    return black.sub(color, inner), box.group(1) if box else '0 0 128 128'


def bounds(page, inner: str, viewbox: str) -> str:
    """The drawing's own bounds, made square (2% to spare), as a viewBox."""
    page.set_content(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{viewbox}"><g id="all">{inner}</g></svg>')
    x, y, w, h = page.evaluate("(() => { const r = document.getElementById('all').getBBox(); return [r.x, r.y, r.width, r.height] })()")
    side = max(w, h) * 1.02
    return f'{x + w / 2 - side / 2:.1f} {y + h / 2 - side / 2:.1f} {side:.1f} {side:.1f}'


def alone(inner: str, box: str) -> str:
    at = (128 - ALONE) / 2
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><svg x="{at:g}" y="{at:g}" width="{ALONE}" height="{ALONE}" viewBox="{box}">{inner}</svg></svg>'


def maskable(inner: str, box: str, paper: str) -> str:
    at = (128 - MASKED) / 2
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" fill="{paper}"/>'
            f'<svg x="{at:g}" y="{at:g}" width="{MASKED}" height="{MASKED}" viewBox="{box}">{inner}</svg></svg>')


def render(page, svg: str, size: int, to: pathlib.Path):
    """An SVG made 128 square, drawn at `size` to a PNG (see-through where it's not drawn)."""
    page.set_viewport_size({'width': size, 'height': size})
    page.set_content(f'<body style="margin:0">{svg.replace("width=\"128\" height=\"128\"", f"width=\"{size}\" height=\"{size}\"", 1)}</body>')
    to.parent.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=to, omit_background=True)


PAST, NAME_SIZE = 0.24, 200  # (how far the drawing goes past the left edge, of its width; the name's size, px, at most)


def floored(page, inner: str, box: str) -> bool:
    """Whether the drawing is cut off at its foot (tabcat's cat, its body going on below): its bottom row drawn wide, as wide
    as a little above it (a round or slanted foot, coming to its end, is narrower there)."""
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}" width="400" height="400" preserveAspectRatio="none">{inner}</svg>'
    return page.evaluate("""async svg => {
        const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await img.decode();
        const c = document.createElement('canvas'); c.width = c.height = 400; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
        const row = y => { const d = g.getImageData(0, y, 400, 1).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 128; return n };
        const foot = row(398), above = row(388);
        return foot > 400 * 0.3 && foot >= above * 0.95 }""", svg)


def preview(page, raw: str, color: str, name: str, to: pathlib.Path, paper: str = '#fff', text: str | None = None,
            floor: bool | None = None) -> pathlib.Path:
    """What a link shows in a chat app: on `paper`, the drawing big at the left, its left edge well past the picture's, and the
    name beside it in Archivo (made smaller if long; a line break in it, or `\\n` as typed, starts a second line), both in `color` (the name in `text`, if given). A drawing cut off at its
    foot (`floor`; unsaid, seen: floored()) stands on the picture's bottom edge, its top where it would have been, so bigger."""
    inner, viewbox = shapes(raw, color)
    page.set_content(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{viewbox}"><g id="all">{inner}</g></svg>')
    x, y, w, h = page.evaluate("(() => { const r = document.getElementById('all').getBBox(); return [r.x, r.y, r.width, r.height] })()")
    box = f'{x:.1f} {y:.1f} {w:.1f} {h:.1f}'
    high = min(HIGH * 0.86, 560 * h / w)  # (as big as fits: 86% of the height, or 560 px wide)
    top = (HIGH - high) / 2
    if floored(page, inner, box) if floor is None else floor:
        high = HIGH - top  # (down to the bottom edge, its top where it was)
    wide = high * w / h
    past = wide * PAST
    left = wide - past + 56
    font = base64.b64encode(FONT.read_bytes()).decode()
    page.set_viewport_size({'width': WIDE, 'height': HIGH})
    page.set_content(f"""<style>@font-face {{ font-family: Archivo; font-weight: 100 900; src: url(data:font/woff2;base64,{font}) format('woff2'); }}
body {{ margin: 0; width: {WIDE}px; height: {HIGH}px; background: {paper}; position: relative; overflow: hidden; }}
#name {{ position: absolute; left: {left:.0f}px; right: 48px; top: 0; bottom: 0; display: flex; align-items: center;
  font: 700 {NAME_SIZE}px Archivo, sans-serif; line-height: 1.02; letter-spacing: -0.02em; color: {text or color}; white-space: nowrap; }}
#name > span {{ display: inline-block; }} #name i {{ display: block; font-style: normal; }}</style>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}" width="{wide:.1f}" height="{high:.1f}"
  style="position: absolute; left: {-past:.1f}px; top: {top:.1f}px">{inner}</svg>
<div id="name"><span>{''.join(f'<i>{html.escape(line)}</i>' for line in name.replace(chr(92) + 'n', chr(10)).split(chr(10)))}</span></div>""")
    page.evaluate("""async size => { await document.fonts.ready; const box = document.getElementById('name'), s = box.firstChild;
        while (s.offsetWidth > box.clientWidth && size > 40) { size -= 4; box.style.fontSize = size + 'px' }
        // (each line moved so its ink starts at the same place: a round C sits further in than a straight t)
        const g = document.createElement('canvas').getContext('2d'); g.font = getComputedStyle(box).font;
        for (const line of s.children) line.style.marginLeft = g.measureText(line.textContent).actualBoundingBoxLeft + 'px' }""", NAME_SIZE)
    to.parent.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=to)
    return to


def og_tags(url: str, title: str, description: str = '', image: str = 'preview.png', alt: str = '') -> str:
    """What a site's <head> says for a link's preview in a chat app (KakaoTalk, Slack: og and twitter tags), its picture made by
    preview() (1200 x 630) at `image`, under `url` (the picture's address in full: chat apps don't follow a relative one)."""
    url = url if url.endswith('/') else url + '/'
    full = image if image.startswith(('http://', 'https://')) else url + image.lstrip('/')
    tags = [('property', 'og:type', 'website'), ('property', 'og:site_name', title), ('property', 'og:title', title)]
    if description:
        tags.append(('property', 'og:description', description))
    tags += [('property', 'og:url', url), ('property', 'og:image', full), ('property', 'og:image:width', '1200'), ('property', 'og:image:height', '630')]
    if alt:
        tags.append(('property', 'og:image:alt', alt))
    tags.append(('name', 'twitter:card', 'summary_large_image'))
    return '\n'.join(f'<meta {k}="{html.escape(n)}" content="{html.escape(v)}">' for k, n, v in tags)


def make(raw: str, color: str, app_dir: pathlib.Path | None = None, ext_dir: pathlib.Path | None = None, paper: str = '#fff', page=None,
         name: str | None = None, preview_to: pathlib.Path | None = None, dark_color: str | None = None) -> list[pathlib.Path]:
    """Every icon from one drawing (its SVG text), and with `name` and `preview_to` a link's preview; with `dark_color`, the tab's icon
    for a dark browser too (icon32-dark.png); the files made."""
    def go(page):
        inner, viewbox = shapes(raw, color)
        box = bounds(page, inner, viewbox)
        one, masked = alone(inner, box), maskable(inner, box, paper)
        jobs = []
        if app_dir:
            jobs += [(one, 32, app_dir / 'icon32.png'), (one, 192, app_dir / 'app-192.png'), (one, 512, app_dir / 'app-512.png'),
                     (masked, 512, app_dir / 'app-maskable-512.png')]
        if ext_dir:
            jobs += [(one, n, ext_dir / f'{n}.png') for n in EXT_SIZES]
        if app_dir and dark_color:
            dark_inner, _ = shapes(raw, dark_color)
            jobs.append((alone(dark_inner, box), 32, app_dir / 'icon32-dark.png'))
        for svg, size, to in jobs:
            render(page, svg, size, to)
        made = [to for _, _, to in jobs]
        if name and preview_to:
            made.append(preview(page, raw, color, name, preview_to))
        return made
    if page is not None:
        return go(page)
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception:  # (the Chrome this Playwright wants isn't fetched: one fetched before, the headless shell if there)
            cache = pathlib.Path.home() / '.cache/ms-playwright'
            found = sorted(cache.glob('chromium-*/chrome-linux64/chrome')) + sorted(cache.glob('chromium_headless_shell-*/*/chrome-headless-shell'))
            if not found:
                raise
            browser = p.chromium.launch(executable_path=str(found[-1]))
        try:
            return go(browser.new_page())
        finally:
            browser.close()


def main(argv=None):
    ap = argparse.ArgumentParser(description="The CSW Studio apps' icons from one drawing (#000 in it: the app's colour).")
    ap.add_argument('raw', type=pathlib.Path, help='the drawing, an SVG')
    ap.add_argument('--color', required=True, help="the app's colour (its --primary, light)")
    ap.add_argument('--app-dir', type=pathlib.Path, help="the web app's icons folder")
    ap.add_argument('--ext-dir', type=pathlib.Path, help="the extension's icons folder")
    ap.add_argument('--paper', default='#fff', help='behind the maskable one (default white)')
    ap.add_argument('--preview', metavar='NAME', help="a link's preview too (og:image), with the app's name")
    ap.add_argument('--preview-to', type=pathlib.Path, help='where the preview goes (a PNG)')
    ap.add_argument('--dark-color', help="the tab's icon for a dark browser too, in this colour (icon32-dark.png, with --app-dir)")
    ap.add_argument('--og-url', help="print the site's link-preview tags (og, twitter) for its <head>: the site's address")
    ap.add_argument('--og-title', help="their title (default: --preview's name)")
    ap.add_argument('--og-description', default='', help='their one line')
    ap.add_argument('--og-image', default='preview.png', help="the preview's path under the site (default preview.png)")
    a = ap.parse_args(argv)
    if a.og_url and not a.app_dir and not a.ext_dir and not a.preview:  # (the tags alone: nothing drawn)
        return print(og_tags(a.og_url, a.og_title or a.raw.stem, a.og_description, a.og_image))
    if bool(a.preview) != bool(a.preview_to):
        ap.error('a preview needs both --preview NAME and --preview-to')
    if not a.app_dir and not a.ext_dir and not a.preview:
        ap.error('say where: --app-dir, --ext-dir, --preview-to, or more')
    for f in make(a.raw.read_text(), a.color, a.app_dir, a.ext_dir, a.paper, name=a.preview, preview_to=a.preview_to, dark_color=a.dark_color):
        print(f)
    if a.og_url:
        print(og_tags(a.og_url, a.og_title or a.preview or a.raw.stem, a.og_description, a.og_image))


if __name__ == '__main__':
    main()
