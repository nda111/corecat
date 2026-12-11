// The extension's page: connect a server (from a click: the host permission and the sign-in window), then its app's API.
import { connectServer, disconnectServer, serverApi, serverConnection, serverDownload, serverUpload } from '../src/server'
import { serverBus } from '../src/bus'
const out = document.getElementById('out')!
const say = (x: unknown) => { out.textContent = JSON.stringify(x) }
document.getElementById('connect')!.addEventListener('click', () => {
  connectServer((document.getElementById('server') as HTMLInputElement).value, 'tabcat')
    .then((c) => say({ connected: c.server, user: c.user?.username, app: c.app }), (e) => say({ error: e.reason, message: e.message }))
})
document.getElementById('disconnect')!.addEventListener('click', () => void disconnectServer().then(() => say({ disconnected: true })))
// (three of the extension's connections to the bus, as three browsers' would be: each answers 'focus' as its device)
const buses: Record<string, ReturnType<typeof serverBus>> = {}
const news: { device: string; kind: string; data: unknown }[] = []
function startBuses() {
  for (const device of ['pc1', 'pc2', 'pc3']) {
    const b = serverBus({ app: 'tabcat', device })
    b.answer('focus', (body) => ({ by: device, body }))
    b.on('server', (kind, data) => news.push({ device, kind, data }))
    buses[device] = b
  }
}
const ask = (from: string, to: string, type: string, body: unknown, o: object) => buses[from]!.ask(to, type, body, o).then((got) => ({ got }), (e) => ({ error: e.reason }))
const sha = async (b: Blob) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].map((x) => x.toString(16).padStart(2, '0')).join('')
async function upDown(size: number) {
  const bytes = new Uint8Array(size); for (let i = 0; i < size; i += 65536) crypto.getRandomValues(bytes.subarray(i, Math.min(size, i + 65536)))
  const blob = new Blob([bytes]), up: number[][] = [], down: number[][] = []
  const u = await serverUpload('/api/tabcat/upload/f1', blob, { onProgress: (l, t) => up.push([l, t]) })
  const d = await serverDownload('/api/tabcat/upload/f1', { onProgress: (l, t) => down.push([l, t]) })
  return { up: u, upSeen: up, sha: await sha(blob), downStatus: d.status, downSha: d.body instanceof Blob ? await sha(d.body) : null, downSeen: down,
           other: (await serverUpload('/api/bibcat/files/' + '0'.repeat(64), blob)).status }
}
Object.assign(window, { serverApi, serverConnection, startBuses, buses, news, ask, upDown })
