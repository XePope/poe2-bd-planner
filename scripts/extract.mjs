/**
 * 生成 data/passive-tree.json。天赋树完全从本机官方客户端的 GGPK 重建，
 * 不依赖 GitHub 的 poe2-skilltree-export。
 *
 *   npm run extract
 *   npm run extract -- --force
 *
 * 真正的重建逻辑在 build-tree-from-ggpk.mjs（SSOT）。本脚本负责写 manifest，
 * 供下游 cache 与前端读取。
 */
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const root = process.cwd()
const dataDir = path.join(root, 'data')
const progressPath = path.join(root, '.cache', 'extract-progress.json')
const force = process.argv.includes('--force')

function log(message) { console.log(message) }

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

const target = path.join(dataDir, 'passive-tree.json')
const started = Date.now()

try {
  if (!force && await fileReady(target, 1_000_000)) {
    log('天赋树已存在，跳过。需要重跑时加 --force')
  } else {
    log('从本机 GGPK 重建天赋树')
    execFileSync(process.execPath, ['scripts/build-tree-from-ggpk.mjs'], {
      cwd: root,
      stdio: 'inherit',
      ...(force ? { env: { ...process.env, TREE_GGPK_FORCE: '1' } } : {}),
    })
    await writeJson(path.join(dataDir, 'manifest.json'), {
      treeVersion: '0_5',
      treeTag: 'ggpk',
      treeSource: 'local-ggpk',
      patch: null,
      extractedAt: new Date().toISOString(),
    })
    await writeJson(progressPath, {
      steps: { tree: { status: 'done', at: new Date().toISOString(), ms: Date.now() - started } },
    })
    log(`  完成，${((Date.now() - started) / 1000).toFixed(1)}s`)
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  await writeJson(progressPath, {
    steps: { tree: { status: 'error', at: new Date().toISOString(), message } },
  })
  log(`天赋树重建失败：${message}`)
  process.exitCode = 1
}

log('')
log('进度文件：.cache/extract-progress.json')
