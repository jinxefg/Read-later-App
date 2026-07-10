import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, writeFileSync, readdirSync, statSync } from 'fs'
import { createHash } from 'crypto'
import path from 'path'

// Injects the precache manifest into dist/sw.js after the bundle is written:
// every built file (hashed assets, manifest, icons) plus "/" for the shell,
// versioned by a hash of the list so the SW's install/activate cycle swaps
// caches exactly when a deploy changes something.
function swPrecache() {
  let outDir
  return {
    name: 'sw-precache',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const files = []
      const walk = (dir) => {
        for (const name of readdirSync(dir)) {
          const p = path.join(dir, name)
          if (statSync(p).isDirectory()) walk(p)
          else files.push(p)
        }
      }
      walk(outDir)
      const urls = files
        .map((f) => '/' + path.relative(outDir, f).split(path.sep).join('/'))
        .filter((u) => u !== '/sw.js' && u !== '/index.html')
        .sort()
      urls.unshift('/') // the shell itself — the server serves index.html at /
      const version = createHash('md5').update(urls.join('\n')).digest('hex').slice(0, 8)
      const swPath = path.join(outDir, 'sw.js')
      const sw = readFileSync(swPath, 'utf8')
      writeFileSync(
        swPath,
        sw.replace('self.__PRECACHE__', JSON.stringify({ version, urls }))
      )
    },
  }
}

export default defineConfig({
  base: '/',
  plugins: [react(), swPrecache()]
})
