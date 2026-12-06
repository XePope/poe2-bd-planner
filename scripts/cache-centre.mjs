/**
 * 从 WeGame 游戏助手的天赋雪碧图里取出中心角色图，存到 data/icons/centre。
 * 页面按职业和升华裁切，不再在运行时跨域加载。
 *
 *   npm run centre
 *   npm run centre -- --force
 *
 * 已经存在的文件会跳过。中断后重跑即可。
 * 助手更新后如果这张雪碧图的地址变了，改下面的 spriteUrl。
 */
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

const root = process.cwd()
const centreRoot = path.join(root, 'data', 'icons', 'centre')
const manifestPath = path.join(root, 'src', 'generated', 'centre-art.json')
const cachePath = path.join(root, 'src', 'generated', 'game-cache.json')
const progressPath = path.join(root, '.cache', 'centre-cache-progress.json')
const force = process.argv.includes('--force')

const spriteUrl = 'https://wegame.gtimg.com/g.2002052-r.4de9d/helper/poe2/assets/sprite-C3UUEZAI.js'
const imageRoot = 'https://wegame.gtimg.com/g.2002052-r.4de9d/helper/poe2/sprite/0.5/'

/**
 * 格子顺序跟助手雪碧图一致：Class0 是基础职业，后面按升华槽位。
 * 游侠的第二格是未实装升华，追猎者在第三格，所以中间留空，不能按数组下标顺延。
 */
const CLASSES = [
  { name: 'Witch', file: 'background-witch.webp', slots: ['Infernalist', 'Blood Mage', 'Lich', 'Abyssal Lich'] },
  { name: 'Ranger', file: 'background-ranger.webp', slots: ['Deadeye', null, 'Pathfinder'] },
  { name: 'Warrior', file: 'background-warrior.webp', slots: ['Titan', 'Warbringer', 'Smith of Kitava'] },
  { name: 'Sorceress', file: 'background-sorceress.webp', slots: ['Stormweaver', 'Chronomancer', 'Disciple of Varashta'] },
  { name: 'Huntress', file: 'background-huntress.webp', slots: ['Amazon', 'Spirit Walker', 'Ritualist'] },
  { name: 'Mercenary', file: 'background-mercenary.webp', slots: ['Tactician', 'Witchhunter', 'Gemling Legionnaire'] },
  { name: 'Monk', file: 'background-monk.webp', slots: ['Martial Artist', 'Invoker', 'Acolyte of Chayula'] },
  { name: 'Druid', file: 'background-druid.webp', slots: ['Oracle', 'Shaman'] },
]

function log(message) {
  console.log(message)
}

function crop(rect) {
  return { sx: rect.x, sy: rect.y, sw: rect.w, sh: rect.h }
}

function sheetCoords(source, filenamePrefix) {
  const marker = `filename:"${filenamePrefix}`
  const at = source.indexOf(marker)
  if (at < 0) {
    throw new Error(`雪碧图里没有 ${filenamePrefix}`)
  }
  const quoted = source.slice(at + 'filename:"'.length)
  const filename = quoted.slice(0, quoted.indexOf('"'))
  const bodyStart = source.indexOf('{', source.indexOf('coords:', at))
  const bodyEnd = source.indexOf('}}', bodyStart)
  if (bodyStart < 0 || bodyEnd < 0) {
    throw new Error(`${filenamePrefix} 没有坐标`)
  }
  const coords = Function(`"use strict"; return (${source.slice(bodyStart, bodyEnd + 2)})`)()
  return { filename, coords }
}

async function fileReady(file) {
  try {
    const info = await stat(file)
    return info.isFile() && info.size >= 100
  } catch {
    return false
  }
}

async function download(remote, target) {
  const response = await fetch(remote, { headers: { 'User-Agent': 'poe2-bd-planner' } })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length < 100) {
    throw new Error(`只有 ${bytes.length} 字节`)
  }
  await mkdir(path.dirname(target), { recursive: true })
  const temp = `${target}.tmp`
  await writeFile(temp, bytes)
  await rm(target, { force: true })
  await rename(temp, target)
  return bytes.length
}

log('[1/3] 读取助手雪碧图坐标')
const spriteResponse = await fetch(spriteUrl, { headers: { 'User-Agent': 'poe2-bd-planner' } })
if (!spriteResponse.ok) {
  throw new Error(`雪碧图脚本 HTTP ${spriteResponse.status}：${spriteUrl}`)
}
const sprite = await spriteResponse.text()
log(`  已读取 ${sprite.length} 字节`)

const ringSheet = sheetCoords(sprite, 'group-background.webp')
if (!ringSheet.coords.MainCircle || !ringSheet.coords.MainCircleActive) {
  throw new Error('中心环坐标缺失')
}

const manifest = {
  ring: {
    file: 'group-background.webp',
    static: crop(ringSheet.coords.MainCircle),
    active: crop(ringSheet.coords.MainCircleActive),
  },
  classes: {},
}
const downloads = [{
  label: '中心环',
  remote: imageRoot + ringSheet.filename,
  target: path.join(centreRoot, 'group-background.webp'),
}]

for (const spec of CLASSES) {
  const sheet = sheetCoords(sprite, spec.file)
  const base = sheet.coords.Class0
  if (!base) {
    throw new Error(`${spec.name} 没有基础立绘 Class0`)
  }
  const ascendancies = {}
  spec.slots.forEach((name, index) => {
    if (!name) {
      return
    }
    const rect = sheet.coords[`Class${index + 1}`]
    if (!rect) {
      throw new Error(`${spec.name} 的 ${name} 没有 Class${index + 1}`)
    }
    ascendancies[name] = crop(rect)
  })
  manifest.classes[spec.name] = {
    file: spec.file,
    base: crop(base),
    ascendancies,
  }
  downloads.push({
    label: spec.name,
    remote: imageRoot + sheet.filename,
    target: path.join(centreRoot, spec.file),
  })
}

log(`[2/3] 下载立绘 ${downloads.length} 张`)
let skipped = 0
let failed = 0
const failures = []
for (let index = 0; index < downloads.length; index += 1) {
  const job = downloads[index]
  const prefix = `[${index + 1}/${downloads.length}]`
  if (!force && await fileReady(job.target)) {
    skipped += 1
    log(`${prefix} 跳过 ${job.label}`)
    continue
  }
  try {
    const size = await download(job.remote, job.target)
    log(`${prefix} ${job.label}  ${Math.round(size / 1024)} KB`)
  } catch (error) {
    failed += 1
    const message = error instanceof Error ? error.message : String(error)
    failures.push(`${job.label} ${message}`)
    log(`${prefix} 失败 ${job.label}：${message}`)
  }
}

let checked = 0
try {
  const cache = JSON.parse(await readFile(cachePath, 'utf8'))
  const classes = cache.tree?.classes ?? []
  const missing = []
  for (const cls of classes) {
    if (!cls.ascendancies?.length) {
      continue
    }
    const art = manifest.classes[cls.name]
    if (!art) {
      missing.push(cls.name)
      continue
    }
    for (const asc of cls.ascendancies) {
      if (!art.ascendancies[asc.name]) {
        missing.push(`${cls.name}/${asc.name}`)
      }
    }
    checked += 1
  }
  if (missing.length) {
    throw new Error(`立绘对不上天赋树：${missing.join('、')}`)
  }
  log(`  已对照静态缓存里的 ${checked} 个职业`)
} catch (error) {
  if (error instanceof Error && error.message.startsWith('立绘对不上')) {
    throw error
  }
  log('  还没有静态缓存，跳过职业对照。先跑 npm run cache 后再跑一次本命令。')
}

await mkdir(path.dirname(manifestPath), { recursive: true })
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
await mkdir(path.dirname(progressPath), { recursive: true })
await writeFile(progressPath, JSON.stringify({
  at: new Date().toISOString(),
  total: downloads.length,
  skipped,
  failed,
  failures,
}, null, 2))

log('')
log(`[3/3] 完成。成功 ${downloads.length - failed}，跳过 ${skipped}，失败 ${failed}。`)
log('立绘目录：data/icons/centre')
log('裁切表：src/generated/centre-art.json')
if (failed) {
  log('失败的会在下次重跑时再试。')
  process.exitCode = 1
}
