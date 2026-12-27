/**
 * 将 docs/promo/source/poster.html 渲染为 2x 高清宣传长图。
 * Chrome headless 按固定视口截图，再裁掉视口底部留白，输出 PNG 母版与 JPG 展示版。
 *
 *   npm run promo
 *
 * 依赖 Chrome / Edge 与 Python Pillow；可用 CHROME_PATH、PYTHON 覆盖可执行文件路径。
 */
import { spawnSync } from 'node:child_process'
import { mkdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = process.cwd()
const outDir = path.join(root, 'docs', 'promo')
const sourceDir = path.join(outDir, 'source')
const html = path.join(sourceDir, 'poster.html')
const rawPng = path.join(root, '.cache', 'promo-raw.png')
const png = path.join(outDir, 'promo.png')
const jpg = path.join(outDir, 'promo.jpg')
const viewportHeight = Number(process.env.PROMO_VIEWPORT_HEIGHT || 10000)

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'google-chrome',
    'chromium',
  ]
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ['--version'], { encoding: 'utf8' })
    if (probe.status === 0) return candidate
  }
  throw new Error('未找到 Chrome / Edge，请设置 CHROME_PATH')
}

function run(command, args, label) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (result.status !== 0) {
    throw new Error(`${label} 失败（exit ${result.status}）：\n${result.stderr || result.stdout}`)
  }
  return result.stdout
}

await stat(html)
await mkdir(path.dirname(rawPng), { recursive: true })

const chrome = findChrome()
run(chrome, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--force-device-scale-factor=2',
  `--window-size=1440,${viewportHeight}`,
  '--virtual-time-budget=6000',
  `--screenshot=${rawPng.replaceAll('\\', '/')}`,
  pathToFileURL(html).href,
], 'Chrome 截图')

const python = process.env.PYTHON || 'python'
const crop = `
import sys
from PIL import Image
raw, png, jpg = sys.argv[1:4]
im = Image.open(raw).convert('RGB')
w, h = im.size
bg = im.getpixel((w // 2, h - 1))
last = max(y for y in range(h) if any(im.getpixel((x, y)) != bg for x in range(0, w, 16)))
im = im.crop((0, 0, w, last + 40))
im.save(png, optimize=True)
im.save(jpg, quality=93, subsampling=0, optimize=True)
print(f'{im.size[0]}x{im.size[1]}')
`
const size = run(python, ['-c', crop, rawPng, png, jpg], '裁剪与导出').trim()
await rm(rawPng, { force: true })
console.log(`宣传图已生成：${size} -> docs/promo/promo.png, docs/promo/promo.jpg`)
