// The account page's vault (server/corecat/pages/vault.js) is ./src/vault/seal.ts as it is now: built again and compared.
// node test/page-vault.test.mjs (from client/, after npm ci)
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const out = 'test/dist-node/page-vault.js'
const script = JSON.parse(readFileSync('package.json', 'utf8')).scripts['build:page-vault']
execSync(script.replace('../server/corecat/pages/vault.js', out).replace(/^rolldown/, 'npx rolldown'), { stdio: 'ignore' })
const same = readFileSync(out, 'utf8') === readFileSync('../server/corecat/pages/vault.js', 'utf8')
console.log(same ? 'PASS the account page’s vault.js is seal.ts as it is' : "FAIL the account page's vault.js is old: npm run build:page-vault -w @corecat/client")
process.exitCode = same ? 0 : 1
