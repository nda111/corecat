// The test extension's allow.html: the site asked (?site=), allowed or taken back from a click
import { allowedSites, allowSite, disallowSite, keepSites, siteAsked } from '../src/sites'
const site = siteAsked()
document.getElementById('site')!.textContent = site ?? '(no site)'
const say = async (x: object) => { document.getElementById('out')!.textContent = JSON.stringify({ ...x, sites: await allowedSites() }) }
document.getElementById('allow')!.addEventListener('click', () => void allowSite(site ?? '', { script: 'bridge.js' }).then((ok) => say({ ok }), (e) => say({ error: String(e) })))
document.getElementById('disallow')!.addEventListener('click', () => void disallowSite(site ?? '').then(() => say({ ok: true }), (e) => say({ error: String(e) })))
// (as an update or a reload of the extension does: its registered scripts gone, the list and the permission kept)
document.getElementById('lose')!.addEventListener('click', () => void chrome.scripting.unregisterContentScripts().then(() => chrome.scripting.getRegisteredContentScripts()).then((left) => say({ left: left.length }), (e) => say({ error: String(e) })))
document.getElementById('keep')!.addEventListener('click', () => void keepSites({ script: 'bridge.js' }).then((kept) => chrome.scripting.getRegisteredContentScripts().then((r) => say({ kept, registered: r.length })), (e) => say({ error: String(e) })))
