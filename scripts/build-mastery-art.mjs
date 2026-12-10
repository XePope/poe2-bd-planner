/**
 * 从本机客户端提取专精底板图案，解码成 PNG 写入 data/icons。
 * 图案是点亮态光晕：PassiveSkills.MasteryGroup -> PassiveSkillMasteryGroups.Art
 *   -> PassiveSkillTreeMasteryArt.ActiveEffectImage。
 * 客户端 dat 里的路径是 Art/2DArt/UIImages/...，Bundles2 内实际路径多一段
 *   Textures/Interface/2D，读取时补上；输出按 dat 路径落到图标缓存，
 *   与 localIconUrl 的映射一致。
 *
 *   npm run mastery:art
 *   npm run mastery:art -- --force
 *
 * 已存在的文件跳过，--force 重新提取。
 */
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { decodeDds, encodePng } from '@poe2-toolkit/ggpk'
import { readDatFile } from '../node_modules/pathofexile-dat/dist/dat/dat-file.js'
import { readColumn } from '../node_modules/pathofexile-dat/dist/dat/reader.js'
import { getHeaderLength } from '../node_modules/pathofexile-dat/dist/dat/header.js'
import { openGgpkLoader } from './ggpk-bundle.mjs'
import { GGPK_PATH } from './ggpk-path.mjs'

const root = process.cwd()
const cacheDir = path.join(root, '.cache', 'official-locale')
const intlRoot = path.join(cacheDir, 'intl')
const iconRoot = path.join(root, 'data', 'icons')
const force = process.argv.includes('--force')
const schema = JSON.parse(await readFile(path.join(cacheDir, 'schema.min.json'), 'utf8'))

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

function tableSchema(name) {
  const picked = schema.tables.find((t) => t.name === name && (t.validFor & 2))
  if (!picked) throw new Error(`schema 里没有 PoE2 的 ${name}`)
  return picked
}

function readTable(bytes, filename, name) {
  const dat = readDatFile(filename, bytes)
  let offset = 0
  const headers = []
  for (const column of tableSchema(name).columns) {
    const header = { name: column.name || '', offset, type: colType(column) }
    headers.push(header)
    offset += getHeaderLength(header, dat)
  }
  if (offset !== dat.rowLength) throw new Error(`${filename} 行宽 ${dat.rowLength}，schema 算出 ${offset}`)
  const cols = {}
  for (const header of headers) if (header.name) cols[header.name] = readColumn(header, dat)
  return { cols, rows: dat.rowCount }
}

const asBuffer = (b) => (Buffer.isBuffer(b) ? b : Buffer.from(b))

/** dat 路径 Art/2DArt/UIImages/... 对应 bundle 路径 Art/Textures/Interface/2D/2DArt/UIImages/... */
function bundlePath(art) {
  return art.replace(/^Art\/2DArt\//i, 'Art/Textures/Interface/2D/2DArt/').replace(/\.(png|dds|jpe?g|webp)$/i, '.dds')
}

function targetPath(art) {
  return path.join(iconRoot, art.replace(/\.(png|dds|jpe?g|webp)$/i, '.png'))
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
  await rename(temp, target)
}

const passivesBytes = await readFile(path.join(intlRoot, 'passiveskills.datc64'))
const opened = await openGgpkLoader(GGPK_PATH)
try {
  const groupsBytes = await opened.loader.tryGetFileContents('data/balance/passiveskillmasterygroups.datc64')
  const artBytes = await opened.loader.tryGetFileContents('data/balance/passiveskilltreemasteryart.datc64')
  if (!groupsBytes || !artBytes) throw new Error('GGPK 缺少专精美术表')

  const passives = readTable(passivesBytes, 'passiveskills.datc64', 'PassiveSkills')
  const groups = readTable(asBuffer(groupsBytes), 'passiveskillmasterygroups.datc64', 'PassiveSkillMasteryGroups')
  const art = readTable(asBuffer(artBytes), 'passiveskilltreemasteryart.datc64', 'PassiveSkillTreeMasteryArt')

  const patterns = new Set()
  for (let i = 0; i < passives.rows; i += 1) {
    const groupRow = passives.cols.MasteryGroup?.[i]
    if (groupRow == null || groupRow < 0 || groupRow >= groups.rows) continue
    const artRow = groups.cols.Art?.[groupRow]
    if (artRow == null || artRow < 0 || artRow >= art.rows) continue
    const pattern = String(art.cols.ActiveEffectImage?.[artRow] ?? '')
    if (!pattern) continue
    patterns.add(/\.(png|dds|jpe?g|webp)$/i.test(pattern) ? pattern.replace(/\.(png|dds|jpe?g|webp)$/i, '.png') : `${pattern}.png`)
  }

  let done = 0
  let skipped = 0
  let failed = 0
  for (const pattern of patterns) {
    const target = targetPath(pattern)
    if (!force && await fileReady(target)) {
      skipped += 1
      continue
    }
    try {
      const bytes = await opened.loader.getFileContents(bundlePath(pattern))
      const image = decodeDds(bytes)
      await writeImage(target, image)
      done += 1
    } catch (error) {
      failed += 1
      console.error(`  ${pattern}: ${error.message}`)
    }
  }
  console.log(`专精图案 ${patterns.size} 种：写入 ${done}，跳过 ${skipped}，失败 ${failed}`)
  if (failed) process.exitCode = 1
} finally {
  opened.close()
}
