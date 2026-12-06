/**
 * 下载官方天赋树布局数据。已完成的步骤记在 .cache/extract-progress.json，
 * 默认跳过；--force 重跑。
 *
 *   npm run extract
 *   npm run extract -- --force
 *
 * 布局来自 Grinding Gear 的 poe2-skilltree-export：画布坐标和连线只在这份
 * 数据里，本机客户端的表无法替代。中文、宝石和图标走本地 GGPK。
 */
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

const root = process.cwd()
const dataDir = path.join(root, 'data')
const progressPath = path.join(root, '.cache', 'extract-progress.json')
const treeUrl = 'https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/0.5.2/data.json'
const treeTag = '0.5.2'
const treeVersion = '0_5'
const force = process.argv.includes('--force')

function log(message) {
  console.log(message)
}

async function loadProgress() {
  try {
    return JSON.parse(await readFile(progressPath, 'utf8'))
  } catch {
    return { steps: {} }
  }
}

async function saveProgress(progress) {
  await mkdir(path.dirname(progressPath), { recursive: true })
  await writeFile(progressPath, JSON.stringify(progress, null, 2))
}

async function fileReady(file, minBytes) {
  try {
    const info = await stat(file)
    return info.isFile() && info.size >= minBytes
  } catch {
    return false
  }
}

async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  await writeFile(temp, JSON.stringify(value))
  await rename(temp, file)
}

async function downloadTree(target) {
  const response = await fetch(treeUrl)
  if (!response.ok || !response.body) {
    throw new Error(`天赋树下载失败：HTTP ${response.status}`)
  }
  const total = Number(response.headers.get('content-length') || 0)
  const reader = response.body.getReader()
  const chunks = []
  let received = 0
  let lastLog = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    chunks.push(value)
    received += value.length
    if (Date.now() - lastLog > 1000) {
      const percent = total > 0 ? ` ${Math.round((received / total) * 100)}%` : ''
      log(`  已接收 ${(received / 1024 / 1024).toFixed(1)} MB${percent}`)
      lastLog = Date.now()
    }
  }
  const bytes = new Uint8Array(received)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  const temp = `${target}.tmp`
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(temp, bytes)
  await rename(temp, target)
  log(`  写入 ${target}（${(received / 1024 / 1024).toFixed(1)} MB）`)
}

const progress = await loadProgress()
const target = path.join(dataDir, 'passive-tree.json')
const started = Date.now()

try {
  if (!force && progress.steps?.tree?.status === 'done' && await fileReady(target, 1_000_000)) {
    log('天赋树已完成，跳过。需要重跑时加 --force')
  } else {
    log('下载官方天赋树')
    if (!force && await fileReady(target, 1_000_000)) {
      log('  本地已有天赋树，不重新下载')
    } else {
      await downloadTree(target)
    }
    await writeJson(path.join(dataDir, 'manifest.json'), {
      treeVersion,
      treeTag,
      treeSource: 'grindinggear/poe2-skilltree-export',
      patch: null,
      extractedAt: new Date().toISOString(),
    })
    progress.steps = {
      tree: { status: 'done', at: new Date().toISOString(), ms: Date.now() - started },
    }
    await saveProgress(progress)
    log(`  完成，${((Date.now() - started) / 1000).toFixed(1)}s`)
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  progress.steps = {
    tree: { status: 'error', at: new Date().toISOString(), message },
  }
  await saveProgress(progress)
  log(`天赋树下载失败：${message}`)
  process.exitCode = 1
}

log('')
log('进度文件：.cache/extract-progress.json')
if (process.exitCode) {
  log('修好后直接重跑。')
} else {
  log('前端数据来自静态缓存，接着运行 npm run cache。')
}
