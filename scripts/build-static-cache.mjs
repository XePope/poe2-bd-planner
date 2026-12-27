/**
 * 把已经提取好的天赋树、中文和目录打成前端直接引入的静态缓存。
 * 页面不再在运行时下载或规范化官方 JSON。
 *
 *   npm run cache
 *   npm run cache -- --force
 *
 * 输出不比输入旧时会跳过。写入先落到临时文件再替换，中断后重跑即可。
 */
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { normalizeGggTree } from '@poe2-toolkit/tree-core/ggg'

const root = process.cwd()
const dataDir = path.join(root, 'data')
const outFile = path.join(root, 'src', 'generated', 'game-cache.json')
const progressPath = path.join(root, '.cache', 'static-cache-progress.json')
const force = process.argv.includes('--force')

const inputs = {
  tree: path.join(dataDir, 'passive-tree.json'),
  manifest: path.join(dataDir, 'manifest.json'),
  hans: path.join(dataDir, 'passive-tree.zh-Hans.json'),
  hant: path.join(dataDir, 'passive-tree.zh-Hant.json'),
  labels: path.join(dataDir, 'labels.json'),
  gems: path.join(dataDir, 'gems.json'),
}

function log(message) {
  console.log(message)
}

async function fileInfo(file) {
  try {
    const info = await stat(file)
    return info.isFile() ? info : null
  } catch {
    return null
  }
}

async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'))
}

async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  const text = JSON.stringify(value)
  await writeFile(temp, text)
  try {
    await rename(temp, file)
  } catch (error) {
    if (!['EPERM', 'EBUSY', 'EACCES'].includes(error?.code)) throw error
    await writeFile(file, text)
  }
}

/** tree-core 规范化会丢掉变体字段和空白占位标记，缓存里补回去供升华选择使用。 */
function attachVariantData(tree, raw) {
  const overrides = raw?.skillOverrides && typeof raw.skillOverrides === 'object' ? raw.skillOverrides : {}
  for (const rawNode of Object.values(raw?.nodes ?? {})) {
    if (!rawNode || typeof rawNode !== 'object') continue
    const skill = Number(rawNode.skill)
    const node = tree.nodes[skill]
    if (!node) continue
    if (typeof rawNode.id === 'string' && rawNode.id.includes('BlankNotable')) {
      node.warbandPlaceholder = true
    }
    if (!rawNode.isMultipleChoiceVariant || !Array.isArray(rawNode.variantEffects)) continue
    node.isMultipleChoiceVariant = true
    node.variantEffects = rawNode.variantEffects.map((effect) => ({
      effect: Number(effect.effect),
      stats: Array.isArray(effect.stats) ? effect.stats.map(String) : [],
      ...(effect.grantedSkill ? { grantedSkill: effect.grantedSkill } : {}),
    }))
    node.variantChoices = node.variantEffects.map((effect) => {
      const override = overrides[String(effect.effect)] ?? {}
      return {
        id: effect.effect,
        name: String(override.name ?? ''),
        icon: String(override.icon ?? ''),
        stats: Array.isArray(override.stats) ? override.stats.map(String) : effect.stats,
        ...(override.grantedSkill ? { grantedSkill: override.grantedSkill } : effect.grantedSkill ? { grantedSkill: effect.grantedSkill } : {}),
        ...(override.flavourText ? { flavourText: override.flavourText } : {}),
      }
    })
  }
  return tree
}

function labelSet(value) {
  if (!value || typeof value !== 'object') return { classes: {}, ascendancies: {} }
  return {
    classes: value.classes && typeof value.classes === 'object' ? value.classes : {},
    ascendancies: value.ascendancies && typeof value.ascendancies === 'object' ? value.ascendancies : {},
  }
}

function labelsOf(value) {
  const hant = labelSet(value?.['zh-Hant'])
  const hans = labelSet(value?.['zh-Hans'])
  return {
    source: typeof value?.source === 'string' ? value.source : '',
    'zh-Hans': {
      classes: { ...hant.classes, ...hans.classes },
      ascendancies: { ...hant.ascendancies, ...hans.ascendancies },
    },
    'zh-Hant': hant,
  }
}

function indexPassiveIds(raw) {
  const bySkill = {}
  const byPassiveId = {}
  const nodes = raw?.nodes
  if (!nodes || typeof nodes !== 'object') {
    return { bySkill, byPassiveId }
  }
  for (const node of Object.values(nodes)) {
    if (!node || typeof node !== 'object') {
      continue
    }
    const skill = typeof node.skill === 'number' ? node.skill : Number(node.skill)
    const id = typeof node.id === 'string' ? node.id.trim() : ''
    if (!id || !Number.isFinite(skill)) {
      continue
    }
    bySkill[skill] = id
    byPassiveId[id] = skill
  }
  return { bySkill, byPassiveId }
}

function localeOf(value, fallback) {
  if (!value || typeof value !== 'object' || !value.names || typeof value.names !== 'object') {
    return null
  }
  return {
    language: typeof value.language === 'string' ? value.language : fallback,
    names: value.names,
    stats: value.stats && typeof value.stats === 'object' ? value.stats : {},
  }
}

async function saveProgress(progress) {
  await mkdir(path.dirname(progressPath), { recursive: true })
  const temp = `${progressPath}.tmp`
  await writeFile(temp, JSON.stringify(progress, null, 2))
  await rename(temp, progressPath)
}

const started = Date.now()
const progress = { steps: {} }

try {
  log('[1/4] 检查本地输入')
  const treeInfo = await fileInfo(inputs.tree)
  if (!treeInfo || treeInfo.size < 1_000_000) {
    throw new Error('没有可用的 data/passive-tree.json。先运行 npm run extract')
  }
  const present = []
  for (const [id, file] of Object.entries(inputs)) {
    const info = id === 'tree' ? treeInfo : await fileInfo(file)
    if (info) {
      present.push({ id, file, mtimeMs: info.mtimeMs, bytes: info.size })
      log(`  ${path.relative(root, file)}  ${(info.size / 1024).toFixed(0)} KB`)
    } else {
      log(`  缺少 ${path.relative(root, file)}，缓存里这一项留空`)
    }
  }
  const newest = Math.max(...present.map((item) => item.mtimeMs))
  const outInfo = await fileInfo(outFile)
  const labelsOutInfo = await fileInfo(path.join(root, 'src', 'generated', 'labels.json'))
  if (!force && outInfo && labelsOutInfo && outInfo.mtimeMs >= newest && outInfo.size > 1_000_000) {
    log('[2/4] 规范化天赋树：跳过，静态缓存已比输入新')
    log('[3/4] 收进语言和目录：跳过')
    log('[4/4] 写入缓存：跳过。需要重做时加 --force')
    progress.steps.cache = { status: 'skipped', at: new Date().toISOString(), reason: 'fresh' }
    await saveProgress(progress)
  } else {
    log('[2/4] 规范化天赋树')
    const raw = await readJson(inputs.tree)
    const manifestInfo = present.find((item) => item.id === 'manifest')
    const manifest = manifestInfo ? await readJson(inputs.manifest) : null
    const version = manifest && typeof manifest.treeVersion === 'string' ? manifest.treeVersion : '0_5'
    const tree = attachVariantData(normalizeGggTree(raw, version), raw)
    const passiveIds = indexPassiveIds(raw)
    const nodeCount = Object.keys(tree.nodes).length
    log(`  ${nodeCount} 个节点，${tree.classes.length} 个职业，${Object.keys(passiveIds.byPassiveId).length} 个 PassiveSkills id`)

    log('[3/4] 收进语言和目录')
    const locales = {}
    const hans = present.some((item) => item.id === 'hans') ? localeOf(await readJson(inputs.hans), 'zh-Hans') : null
    const hant = present.some((item) => item.id === 'hant') ? localeOf(await readJson(inputs.hant), 'zh-Hant') : null
    if (hans) {
      locales['zh-Hans'] = hans
      log(`  简体 ${Object.keys(hans.names).length} 个名称，${Object.keys(hans.stats).length} 条效果`)
    }
    if (hant) {
      locales['zh-Hant'] = hant
      log(`  繁体 ${Object.keys(hant.names).length} 个名称，${Object.keys(hant.stats).length} 条效果`)
    }
    const labelsFile = path.join(root, 'src', 'generated', 'labels.json')
    if (present.some((item) => item.id === 'labels')) {
      const labels = labelsOf(await readJson(inputs.labels))
      await writeJson(labelsFile, labels)
      log(`  职业 / 升华标签：简体 ${Object.keys(labels['zh-Hans'].classes).length} / ${Object.keys(labels['zh-Hans'].ascendancies).length}，繁体 ${Object.keys(labels['zh-Hant'].classes).length} / ${Object.keys(labels['zh-Hant'].ascendancies).length}`)
    } else {
      log('  缺少 data/labels.json，沿用已有的 src/generated/labels.json')
    }
    const catalog = {}
    if (present.some((item) => item.id === 'gems')) {
      catalog.gems = await readJson(inputs.gems)
      log('  已收入 gems')
    }

    log('[4/4] 写入静态缓存')
    const payload = {
      generatedAt: new Date().toISOString(),
      manifest,
      tree,
      passiveIds,
      locales,
      catalog,
    }
    await mkdir(path.dirname(outFile), { recursive: true })
    const temp = `${outFile}.tmp`
    await writeFile(temp, JSON.stringify(payload))
    await rename(temp, outFile)
    const written = await stat(outFile)
    log(`  ${path.relative(root, outFile)}  ${(written.size / 1024 / 1024).toFixed(1)} MB`)
    progress.steps.cache = {
      status: 'done',
      at: new Date().toISOString(),
      ms: Date.now() - started,
      bytes: written.size,
      nodes: nodeCount,
    }
    await saveProgress(progress)
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  progress.steps.cache = { status: 'error', at: new Date().toISOString(), message }
  await saveProgress(progress)
  log(`失败：${message}`)
  log('进度文件：.cache/static-cache-progress.json')
  process.exitCode = 1
}

if (!process.exitCode) {
  const seconds = ((Date.now() - started) / 1000).toFixed(1)
  log('')
  log(`静态缓存完成，${seconds}s。前端只读 src/generated/game-cache.json。`)
}
