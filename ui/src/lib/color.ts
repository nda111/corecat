/** Hue (0 to 360), saturation and brightness (0 to 1) */
export type Hsv = { h: number; s: number; v: number }

export const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
export const hexOf = (rgb: readonly number[]) => `#${rgb.map((c) => Math.round(Math.max(0, Math.min(1, c)) * 255).toString(16).padStart(2, '0')).join('')}`

export function toHsv(hex: string): Hsv {
  const [r, g, b] = rgbOf(hex), v = Math.max(r, g, b), d = v - Math.min(r, g, b)
  const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: h * 60, s: v ? d / v : 0, v }
}
export function fromHsv({ h, s, v }: Hsv) {
  const part = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)) }
  return hexOf([part(5), part(3), part(1)])
}

/** Those take on a colour at once while it's being chosen, without anything being worked out anew; `null`: it's chosen, and theirs */
export function tryColor(which: string, color: string | null) {
  for (const e of document.querySelectorAll<HTMLElement | SVGElement>(which)) {
    e.style.transition = color ? 'none' : ''
    if (color) e.style.color = color
  }
}
