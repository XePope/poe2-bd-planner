/**
 * 发布打包：先把游戏数据按固定顺序重做一遍，再编译页面。
 *
 *   npm run build
 *   npm run build -- --force
 *
 * 一次新的打包会从本机 GGPK 重建天赋树，重新从客户端抽简体、繁体、技能宝石、天赋图标和专精底板，并重写静态缓存。
 * 中心立绘和金环每次都从本机客户端完整重建。
 * 中断后直接再运行，已完成的步骤跳过，从失败的那一步继续。
 */
import { spawn } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const root = process.cwd()
const progressPath = path.join(root, '.cache', 'package-release', 'progress.json')
const userForce = process.argv.includes('--force')

const steps = [
  { id: 'tree', title: '天赋树（本机 GGPK）', script: 'scripts/extract.mjs', args: [], redo: true },
  { id: 'locale', title: '简体和繁体语言', script: 'scripts/build-official-locale.mjs', args: [], redo: true },
  { id: 'gems', title: '技能宝石', script: 'scripts/build-gem-catalog.mjs', args: [], redo: true },
  { id: 'cache', title: '静态缓存', script: 'scripts/build-static-cache.mjs', args: [], redo: true },
  { id: 'icons', title: '天赋图标', script: 'scripts/cache-icons.mjs', args: [], redo: false },
  { id: 'frames', title: '节点外框', script: 'scripts/build-node-frames.mjs', args: [], redo: false },
  { id: 'mastery', title: '专精底板图案', script: 'scripts/build-mastery-art.mjs', args: [], redo: false },
  { id: 'centre', title: '中心立绘', script: 'scripts/cache-centre.mjs', args: [], redo: false },
  { id: 'compile', title: '编译页面', script: '', args: [], redo: false },
]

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

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, stdio: 'inherit' })
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) {
        resolve()
      } else {
        reject(new Error(`退出码 ${code ?? '未知'}`))
      }
    })
  })
}

async function compile() {
  log('  类型检查')
  await run(['node_modules/typescript/lib/tsc.js', '-b'])
  log('  打包页面')
  await run(['node_modules/vite/bin/vite.js', 'build'])
}

const previous = await loadProgress()
const resume = Boolean(previous.startedAt) && steps.some((step) => previous.steps?.[step.id]?.status !== 'done')
const progress = resume ? previous : { startedAt: new Date().toISOString(), steps: {} }
if (!resume) {
  await saveProgress(progress)
  log('开始一次新的打包：重做天赋树、语言、宝石和静态缓存。')
} else {
  log('继续上次没跑完的打包。')
}
if (userForce) {
  log('已加上 --force：图标会重新提取，中心立绘也会完整重建。')
}

let failed = false
for (let index = 0; index < steps.length; index += 1) {
  const step = steps[index]
  const prefix = `[${index + 1}/${steps.length}]`
  if (progress.steps[step.id]?.status === 'done') {
    log(`${prefix} ${step.title} 已完成，跳过`)
    continue
  }
  log(`${prefix} ${step.title}`)
  const started = Date.now()
  try {
    if (step.id === 'compile') {
      await compile()
    } else {
      const args = [step.script, ...step.args]
      if (userForce || step.redo) {
        args.push('--force')
      }
      await run(args)
    }
    progress.steps[step.id] = {
      status: 'done',
      at: new Date().toISOString(),
      ms: Date.now() - started,
    }
    await saveProgress(progress)
    log(`${prefix} ${step.title} 完成，${((Date.now() - started) / 1000).toFixed(1)}s`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    progress.steps[step.id] = { status: 'error', at: new Date().toISOString(), message }
    await saveProgress(progress)
    log(`${prefix} ${step.title} 失败：${message}`)
    log('进度文件：.cache/package-release/progress.json')
    log('修好之后直接再运行 npm run build，会从这一步继续。')
    failed = true
    break
  }
}

if (!failed) {
  log('打包完成。页面在 dist/。')
} else {
  process.exitCode = 1
}
