"""The CSW Studio apps' icons from one drawing, all the same way (as pdfcat's and bibcat's make.py had it): the drawing in one colour
(#000 in it becomes the app's), cut to its own bounds made square, so each app's picture is the same size as the others'.

  app-192.png, app-512.png   the drawing alone, 116/128 of the square (an installed app's icon, a phone's start screen)
  app-maskable-512.png       on the paper colour, 80/128: the system cuts it to a shape of its own
  icon32.png                 the tab's
  <n>.png (16, 32, 48, 128)  an extension's (ext_dir)

Run: uv run python ui/icons/make.py RAW.svg --color '#17703a' --app-dir apps/web/public/icons [--ext-dir apps/extension/public/icon]
     [--paper '#fff'], from corecat's folder (its uv environment has Playwright), or import make() from an app's own script for more
     (pdfcat's sheet of paper, say)."""
import argparse
import pathlib
import re

ALONE, MASKED = 116, 80  # (of 128)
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


def make(raw: str, color: str, app_dir: pathlib.Path | None = None, ext_dir: pathlib.Path | None = None, paper: str = '#fff', page=None) -> list[pathlib.Path]:
    """Every icon from one drawing (its SVG text); the files made."""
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
        for svg, size, to in jobs:
            render(page, svg, size, to)
        return [to for _, _, to in jobs]
    if page is not None:
        return go(page)
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch()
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
    a = ap.parse_args(argv)
    if not a.app_dir and not a.ext_dir:
        ap.error('say where: --app-dir, --ext-dir, or both')
    for f in make(a.raw.read_text(), a.color, a.app_dir, a.ext_dir, a.paper):
        print(f)


if __name__ == '__main__':
    main()
