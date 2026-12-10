/**
 * 给 @poe2-toolkit/tree-react 打一个「附加式」补丁：让 TreeView 可以不画自带的连线，
 * 由上层统一绘制（src/model/railArt.ts）。
 *
 * 为什么不用直接改 node_modules 或 fork：
 *   - 补丁以脚本形式留在仓库里，npm ci / 换机器时 postinstall 自动重新打；
 *   - 每条改动都带锚点校验，库一升级锚点对不上就打印醒目警告并跳过，
 *     不会出现「以为换上了其实还是旧画法」的静默失效；
 *   - 原始文件备份在 patches/orig/tree-react/，`npm run unpatch:tree-react` 一键还原。
 *
 *   npm run patch:tree-react            重新打补丁（幂等）
 *   npm run patch:tree-react -- --strict  锚点失配时以非零码退出（CI 用）
 *   npm run unpatch:tree-react          还原到备份
 */
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const PKG = '@poe2-toolkit/tree-react'
const PKG_DIR = path.join('node_modules', '@poe2-toolkit', 'tree-react')
const BACKUP_DIR = path.join('patches', 'orig', 'tree-react')

/** 每条改动：锚点（必须命中）+ 替换内容，带标记行方便判断是否已打过。 */
const EDITS = [
  {
    file: path.join('dist', 'types.d.ts'),
    marker: '@poe2-patch',
    find: `    /** Removal-preview stroke colour (cut rails and removed-node rings). Default \`0xff4fa8\` (magenta). */
    removePreview?: number;
}
export interface ResolvedTreeColors {
    weaponSet: Record<1 | 2, number>;
    removePreview: number;
}`,
    replace: `    /** Removal-preview stroke colour (cut rails and removed-node rings). Default \`0xff4fa8\` (magenta). */
    removePreview?: number;
    /** @poe2-patch 关掉 TreeView 自带连线，交给上层统一绘制。 */
    hideRails?: boolean;
}
export interface ResolvedTreeColors {
    weaponSet: Record<1 | 2, number>;
    removePreview: number;
    /** @poe2-patch 见 TreeColors.hideRails。 */
    hideRails?: boolean;
}`,
  },
  {
    file: path.join('dist', 'sceneStyle.js'),
    marker: 'hideRails: colors?.hideRails === true',
    find: `        removePreview: colors?.removePreview ?? DEFAULT_TREE_COLORS.removePreview,
    };
}`,
    replace: `        removePreview: colors?.removePreview ?? DEFAULT_TREE_COLORS.removePreview,
        // @poe2-patch 透传连线开关（resolveTreeColors 只挑白名单字段，不透传就传不进去）
        hideRails: colors?.hideRails === true,
    };
}`,
  },
  {
    file: path.join('dist', 'TreeView.js'),
    marker: '@poe2-patch 连线由上层',
    find: `function buildConnections(g, connections, ascendancyOnly, colors) {
    for (const pass of railPasses(connections, ascendancyOnly, colors)) {`,
    replace: `function buildConnections(g, connections, ascendancyOnly, colors) {
    // @poe2-patch 连线由上层统一绘制，这里整层跳过
    if (colors?.hideRails) {
        return;
    }
    for (const pass of railPasses(connections, ascendancyOnly, colors)) {`,
  },
]

const revert = process.argv.includes('--revert')
const strict = process.argv.includes('--strict')

async function readPkgVersion() {
  const raw = await readFile(path.join(PKG_DIR, 'package.json'), 'utf8')
  return JSON.parse(raw).version
}

async function main() {
  const version = await readPkgVersion()

  if (revert) {
    for (const edit of EDITS) {
      const target = path.join(PKG_DIR, edit.file)
      const backup = path.join(BACKUP_DIR, edit.file)
      try {
        await copyFile(backup, target)
        console.log(`[unpatch] 还原 ${edit.file}`)
      } catch {
        console.log(`[unpatch] 没有备份，跳过 ${edit.file}`)
      }
    }
    return
  }

  let applied = 0
  let already = 0
  const missed = []

  for (const edit of EDITS) {
    const target = path.join(PKG_DIR, edit.file)
    const source = await readFile(target, 'utf8')
    if (source.includes(edit.marker)) {
      already += 1
      continue
    }
    if (!source.includes(edit.find)) {
      missed.push(edit.file)
      continue
    }
    const backup = path.join(BACKUP_DIR, edit.file)
    await mkdir(path.dirname(backup), { recursive: true })
    try {
      await readFile(backup)
    } catch {
      await writeFile(backup, source)
    }
    await writeFile(target, source.replace(edit.find, edit.replace))
    applied += 1
    console.log(`[patch] ${edit.file}`)
  }

  if (missed.length > 0) {
    const lines = [
      '',
      `${'='.repeat(72)}`,
      `[patch] ${PKG}@${version} 有 ${missed.length} 处锚点没命中：${missed.join('、')}`,
      '[patch] 说明这个包已升级，补丁需要重新适配。',
      '[patch] 影响：TreeView 会恢复自绘矢量轨道，屏幕/导出会同时出现两套连线（双线）。',
      '[patch] 处理：对照新版 dist 重新确认锚点后更新 scripts/patch-tree-react.mjs。',
      `${'='.repeat(72)}`,
      '',
    ]
    console.log(lines.join('\n'))
    if (strict) {
      process.exitCode = 1
      return
    }
  }

  console.log(`[patch] ${PKG}@${version}：新打 ${applied} 处，已存在 ${already} 处`)
}

await main()