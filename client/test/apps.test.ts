// appAt and extraApps, alone (no browser): node client/test/apps.test.ts (Node 24 runs TypeScript as it is)
import { appAt, extraApps } from '../src/apps.ts'

const failed: string[] = []
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed.push(what) }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

check(appAt('https://tabcat.ghyeok.com') === 'tabcat' && appAt('https://evil.example') === null, 'the apps at their own addresses; no other')
check(appAt('http://tabcat.x.localhost:8774') === null && appAt('http://tabcat.x.localhost:8774', true) === 'tabcat', '*.localhost only when trying things out (local)')
const extra = extraApps('tabcat=https://a.ts.net:10011, pdfcat=https://a.ts.net:10012/')
check(same(extra, { tabcat: ['https://a.ts.net:10011'], pdfcat: ['https://a.ts.net:10012'] }), `read from a build setting, spaces and a last slash let go (${JSON.stringify(extra)})`)
check(appAt('https://a.ts.net:10011', false, extra) === 'tabcat' && appAt('https://a.ts.net:10012', false, extra) === 'pdfcat', 'an address given for an app: taken for it')
check(appAt('https://a.ts.net:10013', false, extra) === null && appAt('https://a.ts.net', false, extra) === null, 'another port, or none: not an app')
check(appAt('https://tabcat.ghyeok.com', false, extra) === 'tabcat', "the apps' own still theirs")
check(same(extraApps('nosuch=https://a:1,tabcat=not an address,bibcat=https://a:2/path,pdfcat=ftp://a,tabcat,=https://a:3,bibcat=https://b:4'), { bibcat: ['https://b:4'] }),
  "left out: a name that isn't an app's, not an address, a path, not http(s), no '=', no name")
check(same(extraApps('tabcat=https://A.ts.net:443'), { tabcat: ['https://a.ts.net'] }), 'written another way (capitals, the usual port): as the browser says it')
check(same(extraApps(''), {}) && same(extraApps(undefined), {}) && same(extraApps('tabcat=https://a:1,tabcat=https://a:1'), { tabcat: ['https://a:1'] }), 'nothing given: none; one given twice: once')
check(appAt('https://a:1', false, { nosuch: ['https://a:1'] } as never) === null, "given straight (not read), a name that isn't an app's: still not an app")

console.log(failed.length ? `${failed.length} failed` : 'all passed')
;(globalThis as unknown as { process: { exitCode: number } }).process.exitCode = failed.length ? 1 : 0
