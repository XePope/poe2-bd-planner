/**
 * 从本机官方客户端的 Content.ggpk 重建天赋树中心立绘和金环，存到 data/icons/centre。
 * 职业底图取 Characters.PassiveTreeImage，升华图取 Ascendancy.PassiveTreeImage，
 * 名称与顺序以天赋树的 classes 为准；不再从图片 CDN 下载。
 *
 *   npm run centre
 *   npm run centre -- --force
 *
 * 每次都完整重建，保证裁切表和资源一致。ffmpeg 只用于把解码后的 RGBA 编成 webp。
 */
import { spawnSync } from 'node:child_process'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { decodeDds } from '@poe2-toolkit/ggpk'
import { readDatFile } from '../node_modules/pathofexile-dat/dist/dat/dat-file.js'
import { readColumn } from '../node_modules/pathofexile-dat/dist/dat/reader.js'
import { getHeaderLength } from '../node_modules/pathofexile-dat/dist/dat/header.js'
import { openGgpkLoader } from './ggpk-bundle.mjs'
import { GGPK_PATH } from './ggpk-path.mjs'

const root = process.cwd()
const treeFile = path.join(root, 'data', 'passive-tree.json')
const schemaFile = path.join(root, '.cache', 'official-locale', 'schema.min.json')
const centreRoot = path.join(root, 'data', 'icons', 'centre')
const manifestPath = path.join(root, 'src', 'generated', 'centre-art.json')
const progressPath = path.join(root, '.cache', 'centre-cache-progress.json')

const CELL = 1500
const RING_SIZE = 2000
const RING_STATIC = 'Art/Textures/Interface/2D/2DArt/UIImages/InGame/PassiveTree/passivetreemaincircle.dds'
const RING_ACTIVE = 'Art/Textures/Interface/2D/2DArt/UIImages/InGame/PassiveTree/passivetreemaincircleactive2.dds'

function log(message) {
  console.log(message)
}

function colType(column) {
  const integer = {
    i64: { unsigned: false, size: 8 }, u64: { unsigned: true, size: 8 },
    i32: { unsigned: false, size: 4 }, u32: { unsigned: true, size: 4 },
    i16: { unsigned: false, size: 2 }, u16: { unsigned: true, size: 2 },
    i8: { unsigned: false, size: 1 }, u8: { unsigned: true, size: 1 },
    enumrow: { unsigned: false, size: 4 },
  }[column.type]
  return {
    array: column.array, interval: column.interval, integer,
    decimal: column.type === 'f32' ? { size: 4 } : column.type === 'f64' ? { size: 8 } : undefined,
    string: column.type === 'string' ? {} : undefined,
    boolean: column.type === 'bool' ? {} : undefined,
    key: column.type === 'row' || column.type === 'foreignrow' ? { foreign: column.type === 'foreignrow' } : undefined,
  }
}

function readTable(bytes, filename, schemaTable) {
  const dat = readDatFile(filename, bytes)
  let offset = 0
  const headers = []
  for (const column of schemaTable.columns) {
    const header = { name: column.name || '', offset, type: colType(column) }
    headers.push(header)
    offset += getHeaderLength(header, dat)
  }
  if (offset !== dat.rowLength) {
    throw new Error(`${filename} 行宽 ${dat.rowLength}，schema 算出 ${offset}`)
  }
  const cols = {}
  for (const header of headers) {
    if (header.name) cols[header.name] = readColumn(header, dat)
  }
  return { cols, rows: dat.rowCount }
}

/** PoE2 的 dat 路径大小写不固定，索引按小写查询。 */
function ddsPath(art) {
  if (!art) {
    throw new Error('立绘路径为空')
  }
  return art.replace(/\.(png|dds|jpe?g)$/i, '.dds').toLowerCase()
}

async function decodeArt(loader, art) {
  const source = ddsPath(art)
  const bytes = await loader.tryGetFileContents(source)
  if (!bytes) {
    throw new Error(`客户端里没有 ${source}`)
  }
  const image = decodeDds(bytes)
  return image
}

/** 把 RGBA 交给 ffmpeg 编码 webp；先写临时文件，成功后原子替换。 */
async function writeWebp(rgba, width, height, target) {
  await mkdir(path.dirname(target), { recursive: true })
  const temp = `${target}.tmp`
  const args = [
    '-v', 'error', '-y',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-i', 'pipe:0',
    '-f', 'webp', '-c:v', 'libwebp', '-quality', '82', temp,
  ]
  const result = spawnSync('ffmpeg', args, { input: Buffer.from(rgba) })
  if (result.error || result.status !== 0) {
    throw new Error(`webp 编码失败：${result.error?.message ?? result.stderr?.toString().trim() ?? '未知错误'}`)
  }
  await rm(target, { force: true })
  await rename(temp, target)
}

/** 客户端里的金环是 4008x4008，先缩到雪碧图用的 2000x2000。 */
function resize(image, size) {
  const result = spawnSync('ffmpeg', [
    '-v', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${image.width}x${image.height}`, '-i', 'pipe:0',
    '-vf', `scale=${size}:${size}`,
    '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1',
  ], { input: Buffer.from(image.rgba), maxBuffer: 256 * 1024 * 1024 })
  if (result.error || result.status !== 0) {
    throw new Error(`金环缩放失败：${result.error?.message ?? result.stderr?.toString().trim() ?? '未知错误'}`)
  }
  return { width: size, height: size, rgba: new Uint8Array(result.stdout) }
}

function compose(images, cols, rows, cell) {
  const width = cols * cell
  const height = rows * cell
  const rgba = new Uint8Array(width * height * 4)
  images.forEach((image, index) => {
    if (image.width !== cell || image.height !== cell) {
      throw new Error(`图片尺寸 ${image.width}x${image.height}，预期 ${cell}x${cell}`)
    }
    const left = (index % cols) * cell
    const top = Math.floor(index / cols) * cell
    for (let y = 0; y < cell; y += 1) {
      const from = y * cell * 4
      const to = ((top + y) * width + left) * 4
      rgba.set(image.rgba.subarray(from, from + cell * 4), to)
    }
  })
  return { width, height, rgba }
}

function cropAt(sx, sy) {
  return { sx, sy, sw: CELL, sh: CELL }
}

const tree = JSON.parse(await readFile(treeFile, 'utf8'))
const schema = JSON.parse(await readFile(schemaFile, 'utf8'))
const ascTable = schema.tables.find((t) => t.name === 'Ascendancy' && (t.validFor & 2))
if (!ascTable) {
  throw new Error('schema 里没有 PoE2 的 Ascendancy 表，先跑 npm run locale')
}

log('[1/3] 打开本机客户端并读取升华资源表')
log(`  ${GGPK_PATH}`)
const opened = await openGgpkLoader(GGPK_PATH)
let ascRows
try {
  const bytes = await opened.loader.getFileContents('data/balance/ascendancy.datc64')
  ascRows = readTable(bytes, 'ascendancy.datc64', ascTable)
} finally {
  opened.close()
}
const artByAscId = new Map()
for (let i = 0; i < ascRows.rows; i += 1) {
  const id = ascRows.cols.Id?.[i]
  const name = ascRows.cols.Name?.[i] ?? ''
  if (id && !name.startsWith('[DNT-UNUSED]')) {
    artByAscId.set(id, ascRows.cols.PassiveTreeImage?.[i])
  }
}

const classes = tree.classes.filter((cls) => cls.ascendancies?.length)
const manifest = { ring: {}, classes: {} }
const jobs = []
for (const cls of classes) {
  const pieces = [cls.image, ...cls.ascendancies.map((asc) => artByAscId.get(asc.id))]
  const missing = cls.ascendancies.filter((asc) => !artByAscId.get(asc.id)).map((asc) => asc.name)
  if (missing.length) {
    throw new Error(`升华立绘对不上天赋树：${cls.name}/${missing.join('、')}`)
  }
  const cols = Math.ceil(Math.sqrt(pieces.length))
  const rows = Math.ceil(pieces.length / cols)
  const art = { file: `background-${cls.name.toLowerCase()}.webp` }
  pieces.forEach((source, index) => {
    const slot = index === 0 ? art : (art.ascendancies ??= {})
    const name = index === 0 ? 'base' : cls.ascendancies[index - 1].name
    slot[name] = cropAt((index % cols) * CELL, Math.floor(index / cols) * CELL)
  })
  manifest.classes[cls.name] = art
  jobs.push({ label: cls.name, source: pieces, target: path.join(centreRoot, art.file), cols, rows, cell: CELL })
}

const ringSheet = path.join(centreRoot, 'group-background.webp')
manifest.ring = {
  file: 'group-background.webp',
  static: { sx: 0, sy: 0, sw: RING_SIZE, sh: RING_SIZE },
  active: { sx: RING_SIZE, sy: 0, sw: RING_SIZE, sh: RING_SIZE },
}
jobs.push({ label: '中心环', source: [RING_STATIC, RING_ACTIVE], target: ringSheet, cols: 2, rows: 1, cell: RING_SIZE })

log(`[2/3] 从客户端提取立绘与金环 ${jobs.length} 组`)
const second = await openGgpkLoader(GGPK_PATH)
let done = 0
let failed = 0
const failures = []
try {
  for (const job of jobs) {
    try {
      const decoded = []
      for (const source of job.source) {
        decoded.push(await decodeArt(second.loader, source))
      }
      const images = job.cell === RING_SIZE
        ? decoded.map((image) => resize(image, RING_SIZE))
        : decoded
      const composed = compose(images, job.cols, job.rows, job.cell)
      await writeWebp(composed.rgba, composed.width, composed.height, job.target)
      done += 1
    } catch (error) {
      failed += 1
      const message = error instanceof Error ? error.message : String(error)
      failures.push(`${job.label} ${message}`)
      log(`  失败 ${job.label}：${message}`)
    }
  }
} finally {
  second.close()
}
await mkdir(path.dirname(manifestPath), { recursive: true })
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
await mkdir(path.dirname(progressPath), { recursive: true })
await writeFile(progressPath, JSON.stringify({
  at: new Date().toISOString(),
  source: 'local-ggpk',
  total: jobs.length,
  done,
  failed,
  failures,
}, null, 2))

log('')
log(`[3/3] 完成。成功 ${done}，失败 ${failed}。`)
log('立绘目录：data/icons/centre')
log('裁切表：src/generated/centre-art.json')
if (failed) {
  process.exitCode = 1
}
