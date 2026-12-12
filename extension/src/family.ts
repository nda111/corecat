// Family protocol 1: what the CSW Studio apps' pages may ask an app's extension straight (chrome.runtime.sendMessage from *.ghyeok.com:
// externally_connectable), and what a page anywhere may read to know it's there (hello.json). Used when there's no server and no tab of
// the app open (01_plan.md 3.3); with a server, the apps talk through the hub. (pdfcat's and bibcat's family.ts, made one.)
//
//   // background:
//   answerFamily({ app: 'pdfcat', caps: ['open'], asked: async (type, message, origin) => ({ ok: true }) })
//
// The same answers to the pages of a server's own site the user allowed (another domain: see ./sites), through its connection
// script (./bridge).
import { siteAllowed } from './sites'

export const PROTOCOL = 1

/** Who may send messages to it: the apps' pages */
export const FAMILY = ['https://*.ghyeok.com/*']
export const isFamily = (origin = '') => /^https:\/\/([a-z0-9-]+\.)*ghyeok\.com$/.test(origin)
/** (localhost too, only in a build for trying things out: never in what's released, or any page on this computer could ask it) */
export const LOCAL = /^http:\/\/localhost(:\d+)?$/

export type Hello = { app: string; version: string; protocol: number; caps: string[] }
/** What a page anywhere may read (nothing of the user's) */
export const hello = (app: string, version: string, caps: readonly string[] = []): Hello => ({ app, version, protocol: PROTOCOL, caps: ['hello', ...caps.filter((c) => c !== 'hello')] })

export type Asked = (type: string, message: Record<string, unknown>, origin: string) => Promise<object> | object

/**
 * The extension's answers to the apps' pages: `hello` (and what `more` adds to it: an address, say), and each of `caps` by `asked`;
 * anything else, or from a page that isn't one of the apps', `{ ok: false, reason }`. `local`: localhost may ask too (a test build).
 */
export function answerFamily({ app, caps = [], asked, more, local = false }: { app: string; caps?: readonly string[]; asked?: Asked; more?: () => Promise<object> | object; local?: boolean }) {
  const mine = hello(app, chrome.runtime.getManifest().version, caps)
  const reply = async (message: unknown, origin: string) => {
    const m = (message && typeof message === 'object' ? message : {}) as Record<string, unknown>
    const type = String(m.type ?? '')
    if (type === 'hello') return { ...mine, ...(more ? await more() : {}) }
    if (!caps.includes(type) || !asked) return { ok: false, reason: 'unknown' }
    return asked(type, m, origin)
  }
  const originOf = (sender: chrome.runtime.MessageSender) => sender.origin ?? (sender.url ? new URL(sender.url).origin : '')
  chrome.runtime.onMessageExternal.addListener((message, sender, answer) => {
    const origin = originOf(sender)
    if (!isFamily(origin) && !(local && LOCAL.test(origin))) return void answer({ ok: false, reason: 'origin' })
    reply(message, origin).then(answer, () => answer({ ok: false, reason: 'failed' }))
    return true // (answered later)
  })
  // (a page of a site the user allowed, through the connection script in it: its origin checked against those allowed)
  chrome.runtime.onMessage.addListener((message, sender, answer) => {
    if ((message as { corecat?: string })?.corecat !== 'bridge' || !sender.tab) return
    const origin = originOf(sender)
    siteAllowed(origin)
      .then((ok) => ok ? reply((message as { message?: unknown }).message, origin) : { ok: false, reason: 'origin' })
      .then(answer, () => answer({ ok: false, reason: 'failed' }))
    return true
  })
}
