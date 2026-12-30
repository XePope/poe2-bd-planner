/**
 * 把网页版发布到 GitHub Pages。
 *
 *   npm run publish:pages
 *   npm run publish:pages -- --no-push
 *
 * 先编译页面，再把 dist/ 写进孤儿分支 gh-pages 并推到 origin。
 * master 的工作区保持不动。远端已是同一份内容时不新建提交。
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const dist = path.join(root, 'dist')
const worktree = path.join(root, '.cache', 'gh-pages')
const branch = 'gh-pages'
const skipPush = process.argv.includes('--no-push')
const pagesUrl = 'https://xepope.github.io/poe2-bd-planner/'

function log(message) {
  console.log(message)
}

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: false })
  if (result.error) {
    throw result.error
  }
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} 失败，退出码 ${result.status ?? '未知'}`)
  }
}

function git(args, cwd = root) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim()
    throw new Error(detail || `git ${args.join(' ')} 失败`)
  }
  return (result.stdout || '').trim()
}

function gitOk(args, cwd = root) {
  return spawnSync('git', args, { cwd, encoding: 'utf8' }).status === 0
}

function compile() {
  log('编译网页版')
  run(process.execPath, ['node_modules/typescript/lib/tsc.js', '-b'])
  run(process.execPath, ['node_modules/vite/bin/vite.js', 'build'])
  if (!fs.existsSync(path.join(dist, 'index.html')) || !fs.existsSync(path.join(dist, 'icons'))) {
    throw new Error('dist/ 里没有页面或图标，先确认 npm run build:web 能产出完整网页版')
  }
}

function ensureBranch() {
  git(['fetch', 'origin', branch])
  if (gitOk(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])) {
    return
  }
  if (gitOk(['show-ref', '--verify', '--quiet', `refs/remotes/origin/${branch}`])) {
    git(['branch', '--track', branch, `origin/${branch}`])
    return
  }
  throw new Error(`还没有 ${branch} 分支。先发布过一次网页版后，这条命令才能继续更新。`)
}

function ensureWorktree() {
  git(['worktree', 'prune'])
  const listed = git(['worktree', 'list', '--porcelain'])
  const wanted = path.resolve(worktree).replace(/\\/g, '/').toLowerCase()
  const registered = listed.split(/\r?\n/).some((line) => {
    if (!line.startsWith('worktree ')) {
      return false
    }
    return path.resolve(line.slice('worktree '.length)).replace(/\\/g, '/').toLowerCase() === wanted
  })
  if (registered) {
    git(['checkout', branch], worktree)
    if (gitOk(['show-ref', '--verify', '--quiet', `refs/remotes/origin/${branch}`])) {
      git(['merge', '--ff-only', `origin/${branch}`], worktree)
    }
    git(['reset', '--hard', branch], worktree)
    git(['clean', '-fd'], worktree)
    return
  }
  if (fs.existsSync(worktree)) {
    fs.rmSync(worktree, { recursive: true, force: true })
  }
  fs.mkdirSync(path.dirname(worktree), { recursive: true })
  git(['worktree', 'add', worktree, branch])
  if (gitOk(['show-ref', '--verify', '--quiet', `refs/remotes/origin/${branch}`])) {
    git(['merge', '--ff-only', `origin/${branch}`], worktree)
  }
}

function replaceSite() {
  for (const name of fs.readdirSync(worktree)) {
    if (name === '.git') {
      continue
    }
    fs.rmSync(path.join(worktree, name), { recursive: true, force: true })
  }
  fs.cpSync(dist, worktree, { recursive: true })
  fs.writeFileSync(path.join(worktree, '.nojekyll'), '')
}

function commitSite() {
  git(['add', '-A'], worktree)
  const staged = git(['diff', '--cached', '--name-only'], worktree)
  if (!staged) {
    log('网页版没有变化，不新建提交')
    return false
  }
  git(['commit', '-m', '更新 GitHub Pages 网页版'], worktree)
  log(`已提交 ${git(['rev-parse', '--short', 'HEAD'], worktree)}`)
  return true
}

function pushSite() {
  if (skipPush) {
    log('已加上 --no-push，gh-pages 只留在本地')
    return
  }
  log('推送 gh-pages')
  run('git', ['push', '-u', 'origin', branch], worktree)
}

function findGh() {
  const candidates = process.platform === 'win32'
    ? ['gh.exe', path.join(process.env.ProgramFiles || 'C:\\Program Files', 'GitHub CLI', 'gh.exe')]
    : ['gh']
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ['--version'], { encoding: 'utf8' })
    if (probe.status === 0) {
      return candidate
    }
  }
  return null
}

async function ensurePages() {
  if (skipPush) {
    return
  }
  const gh = findGh()
  if (!gh || spawnSync(gh, ['auth', 'status'], { encoding: 'utf8' }).status !== 0) {
    const live = await fetch(pagesUrl, { method: 'HEAD' }).catch(() => null)
    if (live?.ok) {
      log('GitHub Pages 已在提供这份网页版')
      return
    }
    log('GitHub CLI 未登录。分支已推送；若 Pages 尚未打开，到仓库 Settings → Pages 选择 gh-pages。')
    return
  }
  const current = spawnSync(gh, ['api', 'repos/XePope/poe2-bd-planner/pages'], { encoding: 'utf8' })
  if (current.status === 0) {
    log(`GitHub Pages 已指向 ${branch}`)
    return
  }
  const body = path.join(root, '.cache', 'pages-source.json')
  fs.writeFileSync(body, JSON.stringify({ source: { branch, path: '/' } }))
  const created = spawnSync(gh, ['api', '--method', 'POST', 'repos/XePope/poe2-bd-planner/pages', '--input', body], { encoding: 'utf8' })
  fs.rmSync(body, { force: true })
  if (created.status !== 0) {
    throw new Error((created.stderr || created.stdout || '打开 GitHub Pages 失败').trim())
  }
  log('已打开 GitHub Pages')
}

try {
  compile()
  ensureBranch()
  ensureWorktree()
  replaceSite()
  commitSite()
  pushSite()
  await ensurePages()
  log(`网页版：${pagesUrl}`)
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
