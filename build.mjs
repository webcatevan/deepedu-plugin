import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = dirname(fileURLToPath(import.meta.url))
const require = createRequire(join(root, 'package.json'))
const candidates = [
  join(root, 'node_modules', 'pdfjs-dist'),
  join(root, '..', 'paper-analysis-plugin', 'node_modules', 'pdfjs-dist'),
]

function resolvePdfRoot() {
  try {
    return dirname(require.resolve('pdfjs-dist/package.json'))
  } catch {
    return candidates.find((dir) => existsSync(join(dir, 'build', 'pdf.min.mjs'))) ?? null
  }
}

const pdfRoot = resolvePdfRoot()
if (pdfRoot === null) {
  console.log('deepedu: pdfjs-dist not found; PDF split will fall back to the public CDN')
} else {
  const vendor = join(root, 'lib', 'vendor')
  mkdirSync(vendor, { recursive: true })
  for (const name of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
    copyFileSync(join(pdfRoot, 'build', name), join(vendor, name))
  }
  console.log(`deepedu: copied PDF.js from ${pdfRoot}`)
}
