import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '../..')
const OUT = path.join(ROOT, 'dist', 'installers')
const IS_BETA = process.env.BEAM_BETA === '1' || process.argv.includes('--beta')
const VERSION = IS_BETA ? '0.1.23-beta' : (process.env.BEAM_VERSION || '0.1.31')
const EXE = `Beam-Agent-${VERSION}-Setup.exe`
const GH_URL = `https://github.com/ASSISTIXTEAM/Beam-Agent/releases/download/v${VERSION}/${EXE}`
const artifact = path.join(OUT, EXE)

if (!fs.existsSync(artifact)) {
  console.error('Missing', artifact)
  process.exit(1)
}

const buf = fs.readFileSync(artifact)
const digest = crypto.createHash('sha512').update(buf).digest('base64')
const sha256 = crypto.createHash('sha256').update(buf).digest('hex')
const size = buf.length
const releaseDate = new Date().toISOString()
const body =
  `version: ${VERSION}\n` +
  `files:\n` +
  `  - url: ${GH_URL}\n` +
  `    sha512: ${digest}\n` +
  `    size: ${size}\n` +
  `path: ${GH_URL}\n` +
  `sha512: ${digest}\n` +
  `releaseDate: '${releaseDate}'\n`

const names = IS_BETA ? ['beta.yml'] : ['nightly.yml', 'latest.yml']
for (const name of names) {
  fs.writeFileSync(path.join(OUT, name), body)
  console.log('wrote', name)
}
fs.writeFileSync(
  path.join(OUT, IS_BETA ? 'update-feed-meta-beta.json' : 'update-feed-meta.json'),
  JSON.stringify({ version: VERSION, beta: IS_BETA, file: EXE, size, sha512: digest, sha256, url: GH_URL }, null, 2) + '\n',
)
console.log('sizeMB', (size / (1024 * 1024)).toFixed(1))
console.log('sha256', sha256)
console.log('sha512', digest.slice(0, 32) + '...')
