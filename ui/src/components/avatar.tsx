// Someone's picture: their photo, else the first letter of their name in a circle, in their own colour (the one the server picked as
// the account was made: users.color, one of PALETTE) made soft (a pale ground, the letter darker), as the server's pages draw it.
// The letter sits in the middle of the circle by its capital height, not by the font's line box (which would leave it low or high).
//
//   <Avatar name={me.name || me.username} color={me.color} src={photoUrl} size={44} />
import { cn } from 'cn'

/** The accounts' colours (corecat-server's db.PALETTE), each a hue */
export const PALETTE = ['red', 'orange', 'yellow', 'lime', 'green', 'teal', 'sky', 'blue', 'purple', 'pink'] as const
export type AvatarColor = (typeof PALETTE)[number]

/** The first letter of a name, as it's shown (a whole character: a Korean syllable, an emoji), capital */
export const initialOf = (name: string | null | undefined) => ([...(name ?? '').trim()][0] ?? '?').toUpperCase()

export function Avatar({ name, color, src, size = 32, className }: {
  name: string | null | undefined
  /** one of PALETTE (the account's); none or another: the app's own colour */
  color?: string | null
  /** the photo's address (an object URL, say); none: the letter */
  src?: string | null
  /** its width and height, in px */
  size?: number
  className?: string
}) {
  return (
    <span aria-hidden data-color={PALETTE.includes(color as AvatarColor) ? color! : undefined}
      className={cn('corecat-avatar', className)} style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>
      {src ? <img src={src} alt="" /> : <span className="corecat-avatar-letter">{initialOf(name)}</span>}
    </span>
  )
}
