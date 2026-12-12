// The connection script: put by the extension in the pages of a site the user allowed (a server's own site, another domain than
// *.ghyeok.com, where externally_connectable doesn't reach: see ./sites). It only carries family protocol 1's messages between the
// page and the extension, as externally_connectable would: the page asks with window.postMessage, the extension answers as it
// answers *.ghyeok.com (answerFamily), the page's origin checked there against the sites allowed. Nothing of the extension's own
// is given to the page.
//
//   // an app's WXT extension: entrypoints/corecat-bridge.content.ts
//   import { runBridge } from '@corecat/extension/bridge'
//   export default defineContentScript({ registration: 'runtime', main: () => runBridge('tabcat') })
//
// (No imports: registered at run time, it's loaded as a classic script, one file.)

type Ask = { corecat?: string; app?: string; id?: string; message?: unknown }

export function runBridge(app: string) {
  const w = window as unknown as { __corecatBridge?: Record<string, true> }
  if (w.__corecatBridge?.[app]) return // (put in twice: once is enough)
  w.__corecatBridge = { ...w.__corecatBridge, [app]: true }
  addEventListener('message', (e: MessageEvent<Ask>) => {
    const d = e.data
    if (e.source !== window || e.origin !== location.origin || d?.corecat !== 'family-ask' || d.app !== app || typeof d.id !== 'string') return
    const answer = (a: unknown) => postMessage({ corecat: 'family-answer', app, id: d.id, answer: a ?? null }, location.origin)
    try {
      chrome.runtime.sendMessage({ corecat: 'bridge', message: d.message }, (a: unknown) => { void chrome.runtime.lastError; answer(a) })
    } catch {
      answer({ ok: false, reason: 'gone' }) // (the extension updated or turned off since: this page loaded again reaches it)
    }
  })
}
