// A picture made a mosaic (pdfcat's, 2026-12-13): a few blocks of its colours, kept in the clear beside what's locked (a bookshelf file's
// first page, a signature), to show where it is without showing what's on it.

/** As a data address (PNG); `on`: a colour under it first (a signature drawn on nothing). Undefined if the picture can't be read */
export async function mosaicOf(picture: string, { on, across = 6, down = 8 }: { on?: string; across?: number; down?: number } = {}): Promise<string | undefined> {
  try {
    const img = new Image(); img.src = picture; await img.decode()
    // (as tall as it is for its width: a signature's few blocks lie across, a page's stand)
    const wide = img.naturalWidth >= img.naturalHeight, cols = wide ? Math.max(across, down) : across, rows = wide ? Math.max(2, Math.round((cols * img.naturalHeight) / img.naturalWidth)) : down
    const small = document.createElement('canvas'); small.width = cols; small.height = rows
    const s = small.getContext('2d')!
    if (on) { s.fillStyle = on; s.fillRect(0, 0, cols, rows) }
    s.drawImage(img, 0, 0, cols, rows)
    const big = document.createElement('canvas'); big.width = cols * 10; big.height = rows * 10
    const g = big.getContext('2d')!; g.imageSmoothingEnabled = false; g.drawImage(small, 0, 0, big.width, big.height)
    return big.toDataURL('image/png')
  } catch { return undefined }
}
