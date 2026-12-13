// What an app's page and the hub's iframe say to each other (postMessage), and the hub's iframes to each other (BroadcastChannel).
// Every message carries `corecat: 'hub'` (from the iframe) or `corecat: 'app'` (from the page), so nothing else on either is taken for one.
import type { AppName } from './apps'

/** The connection, as the app may know it (never the token) */
export type HubState = {
  /** the server's address; null: not connected (or the hub couldn't be loaded: `hub` false) */
  server: string | null
  user: { id: number; username: string; name: string } | null
  /** the apps on the server and what each answers (its caps) */
  apps: Record<string, string[]>
  /** the hub could be loaded (false: offline, or hubcat.ghyeok.com unreachable: the app works "web only") */
  hub: boolean
  /** the bus: open, or not (connecting, closed, none) */
  bus: 'open' | 'connecting' | 'closed' | 'none'
  /** connected, but the server can't be reached from this app now, and why (`local-network`: the user is to allow it, see Reason) */
  problem: Reason | null
}

export const NOT_CONNECTED: HubState = { server: null, user: null, apps: {}, hub: false, bus: 'none', problem: null }

/** A bus message (protocol 2): from one app to another */
export type Message = { from: string; to: string; type: string; id: string; body?: unknown; re?: string; at?: 'page' | 'extension'; device?: string }

/** The page asks the iframe */
export type Request =
  | { corecat: 'app'; id: number; op: 'state' }
  | { corecat: 'app'; id: number; op: 'api'; method: string; path: string; body?: unknown; headers?: Record<string, string>
      /** the body is a file (a Blob or bytes), sent as it is with this type, not as JSON */
      raw?: string
      /** the answer as a Blob (a file), not JSON or text */
      blob?: boolean }
  | { corecat: 'app'; id: number; op: 'ask'; to: string; type: string; body?: unknown; via: 'server' | 'browser'; wait?: number; at?: 'page' | 'extension'; device?: string }
  | { corecat: 'app'; id: number; op: 'look'; app: string; wait?: number }
  | { corecat: 'app'; id: number; op: 'reply'; ask: Asked; body?: unknown; error?: string }
  /** this page's browser, as the app's sync names it: messages for that device (`device` on the bus) come to it */
  | { corecat: 'app'; id: number; op: 'device'; device: string }
  /** let go of the connection, for every app at once (the token ended on the server) */
  | { corecat: 'app'; id: number; op: 'disconnect' }
  /** connect the same server again, another account maybe (its page asks which): where to send the browser, back to `back` after */
  | { corecat: 'app'; id: number; op: 'reconnect'; back: string }

/** An ask that came to this app (through the server's bus, or another tab), to be answered with `reply` */
export type Asked = { via: 'server' | 'browser'; from: string; type: string; id: string; body?: unknown }

/** The iframe answers (`id`: the request's), or tells (`event`) */
export type Reply = { corecat: 'hub'; id: number; result?: unknown; error?: string; reason?: Reason }
export type Event =
  | { corecat: 'hub'; event: 'ready' }
  | { corecat: 'hub'; event: 'change'; state: HubState }
  | { corecat: 'hub'; event: 'ask'; ask: Asked }
  /** what was missed while the bus was away can't be made up (the server started again, or too long away): look at the data afresh */
  | { corecat: 'hub'; event: 'reset' }
  /** a file on its way (up or down) for request `id`: so much of it so far */
  | { corecat: 'hub'; event: 'progress'; id: number; loaded: number; total: number }
  /** what the server tells: an app's data moved on ('head', { app, head }), shares or mail changed ('shares', 'mail'), an app's own ('tabs') */
  | { corecat: 'hub'; event: 'server'; kind: string; data: unknown }

/**
 * Why something failed: `local-network`: the browser wouldn't let this app reach the server's private address (LAN, tailnet) until the
 * user allows it ("local network access": asked once per app, see 01_plan.md 3.2); `unreachable`: no answer from the server;
 * `not-connected`; `refused`: not this app's to ask (another app's API, say); `server`: the server said no (its status in the result).
 */
// ('nobody': an ask through the server that went to no page of the app, nor its extension: no answer is coming (1.3.0))
export type Reason = 'local-network' | 'unreachable' | 'not-connected' | 'refused' | 'timeout' | 'server' | 'nobody'

/** What the iframe's ops answer `api` with */
export type ApiResult = { status: number; body: unknown } // (body: JSON, text, or a Blob when asked for one)

export type Hello = { app: AppName; version: string; protocol: number; caps: string[] }
