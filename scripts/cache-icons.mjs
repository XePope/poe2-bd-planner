/**
 * 从本机官方客户端的 Content.ggpk 提取天赋图标，解码成 PNG 写入 data/icons。
 * 页面只读这份本地目录。
 *
 *   npm run icons
 *   npm run icons -- --force
 *
 * 已存在的文件跳过。中断后重跑会从缺的那张继续；--force 重新提取。
 */
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { decodeDds, encodePng } from '@poe2-toolkit/ggpk'
import { openGgpkLoader } from './ggpk-bundle.mjs'
import { GGPK_PATH } from './ggpk-path.mjs'

const root = process.cwd()
const treeFile = path.join(root, 'data', 'passive-tree.json')
const gemsFile = path.join(root, 'data', 'gems.json')
const iconRoot = path.join(root, 'data', 'icons')
const progressPath = path.join(root, '.cache', 'icon-cache-progress.json')
const force = process.argv.includes('--force')
const concurrency = 8

function log(message) {
  console.log(message)
}

function ddsPath(art) {
  if (!art || art.includes('..') || !art.startsWith('Art/')) {
    return null
  }
  return art.replace(/\.(png|dds|jpe?g)$/i, '.dds')
}

function targetPath(art) {
  return path.join(iconRoot, art.replace(/\.(png|dds|jpe?g)$/i, '.png'))
}

async function fileReady(file) {
  try {
    const info = await stat(file)
    return info.isFile() && info.size >= 100
  } catch {
    return false
  }
}

async function writeImage(target, image) {
  await mkdir(path.dirname(target), { recursive: true })
  const temp = `${target}.tmp`
  await writeFile(temp, encodePng(image.width, image.height, image.rgba))
  // 不先删目标：全量重建时上千次删除会触发本机删除守卫。rename 直接覆盖。
  await rename(temp, target)
}

/** 清掉早期从图片 CDN 下载、混在 Art/ 下的旧 webp。centre/ 里的中心立绘是有效数据，不能碰。 */
async function removeLegacyWebp(dir) {
  let removed = 0
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return removed
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      removed += await removeLegacyWebp(full)
    } else if (entry.name.toLowerCase().endsWith('.webp')) {
      await unlink(full)
      removed += 1
    }
  }
  return removed
}

const tree = JSON.parse(await readFile(treeFile, 'utf8'))
const paths = new Set()
for (const node of Object.values(tree.nodes ?? {})) {
  if (node.icon) paths.add(node.icon)
}
for (const override of Object.values(tree.skillOverrides ?? {})) {
  if (override.icon) paths.add(override.icon)
}

const gems = JSON.parse(await readFile(gemsFile, 'utf8'))
for (const gem of gems.gems ?? []) {
  if (gem.icon) paths.add(gem.icon)
}

const jobs = []
for (const art of paths) {
  const source = ddsPath(art)
  if (!source) {
    continue
  }
  jobs.push({ art, source, target: targetPath(art) })
}

log(`[1/2] 从客户端提取天赋与宝石图标 ${jobs.length} 张`)
log(`  ${GGPK_PATH}`)
const opened = await openGgpkLoader(GGPK_PATH)
let done = 0
let skipped = 0
let failed = 0
let cursor = 0
const failures = []

async function worker() {
  for (;;) {
    const index = cursor
    cursor += 1
    if (index >= jobs.length) {
      return
    }
    const job = jobs[index]
    if (!force && await fileReady(job.target)) {
      skipped += 1
      done += 1
      continue
    }
    try {
      const bytes = await opened.loader.tryGetFileContents(job.source)
      if (!bytes) {
        throw new Error('客户端里没有这个图标')
      }
      await writeImage(job.target, decodeDds(bytes))
      done += 1
    } catch (error) {
      failed += 1
      done += 1
      const message = error instanceof Error ? error.message : String(error)
      failures.push(`${job.art} ${message}`)
      log(`  失败 ${job.art}：${message}`)
    }
    if (done % 50 === 0 || done === jobs.length) {
      log(`  已处理 ${done}/${jobs.length}，跳过 ${skipped}，失败 ${failed}`)
    }
  }
}

try {
  await Promise.all(Array.from({ length: concurrency }, () => worker()))
} finally {
  opened.close()
}

const removed = await removeLegacyWebp(path.join(iconRoot, 'Art'))
await mkdir(path.dirname(progressPath), { recursive: true })
await writeFile(progressPath, JSON.stringify({
  at: new Date().toISOString(),
  total: jobs.length,
  skipped,
  failed,
  removedWebp: removed,
  failures,
}, null, 2))

log('')
log(`[2/2] 完成。成功 ${jobs.length - failed}，跳过 ${skipped}，失败 ${failed}，清理旧 webp ${removed} 张。`)
log('图标目录：data/icons')
if (failed) {
  log('失败的会在下次重跑时再试。')
  process.exitCode = 1
}
