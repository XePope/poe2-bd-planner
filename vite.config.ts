/// <reference types="vitest/config" />
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const dataRoot = path.resolve('data')
const iconRoot = path.resolve('data/icons')

function serveDataDir(): Plugin {
  const attach = (middlewares: { use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((req, res, next) => {
      const url = decodeURIComponent((req.url ?? '').split('?')[0] ?? '')
      if (url.startsWith('/icons/')) {
        const rel = url.slice('/icons/'.length)
        if (!rel || rel.includes('..')) {
          res.statusCode = 404
          res.end('not found')
          return
        }
        const file = path.resolve(iconRoot, rel)
        if (!file.startsWith(iconRoot) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
          res.statusCode = 404
          res.end('not found')
          return
        }
        res.setHeader('Content-Type', file.toLowerCase().endsWith('.png') ? 'image/png' : 'image/webp')
        res.setHeader('Cache-Control', 'public, max-age=86400')
        fs.createReadStream(file).pipe(res)
        return
      }
      if (!url.startsWith('/data/')) {
        next()
        return
      }
      const rel = url.slice('/data/'.length)
      if (!rel || rel.includes('..') || rel.includes('/') || rel.includes('\\')) {
        next()
        return
      }
      const file = path.join(dataRoot, rel)
      if (!file.startsWith(dataRoot) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.statusCode = 404
        res.end('not found')
        return
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      fs.createReadStream(file).pipe(res)
    })
  }
  return {
    name: 'poe2-data-dir',
    configureServer(server) {
      attach(server.middlewares)
    },
    configurePreviewServer(server) {
      attach(server.middlewares)
    },
    closeBundle() {
      if (!fs.existsSync(dataRoot)) {
        return
      }
      const out = path.resolve('dist/data')
      fs.mkdirSync(out, { recursive: true })
      for (const name of fs.readdirSync(dataRoot)) {
        if (!name.endsWith('.json')) {
          continue
        }
        fs.copyFileSync(path.join(dataRoot, name), path.join(out, name))
      }
      if (fs.existsSync(iconRoot)) {
        fs.cpSync(iconRoot, path.resolve('dist/icons'), { recursive: true })
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), serveDataDir()],
  base: './',
  build: {
    outDir: 'dist',
    // 每次构建先清空产物，避免上一次的 JS/CSS 残留被打进 exe；closeBundle 随后复制数据与图标
    emptyOutDir: true,
  },
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: false,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
})
