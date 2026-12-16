/**
 * 给 @poe2-toolkit/tree-core 与 @poe2-toolkit/tree-react 打「附加式」补丁：
 *   - 主树连线由上层统一绘制（src/model/railArt.ts），升华盘连线仍由 TreeView 自绘，才能压在中心立绘之上；
 *   - 武器组 III（决斗者·武器大师升华的第三武器组）：库原生只认 1|2，这里放宽类型、补第三组的可达性与配色。
 *
 * 为什么不用直接改 node_modules 或 fork：
 *   - 补丁以脚本形式留在仓库里，npm ci / 换机器时 postinstall 自动重新打；
 *   - 每条改动都带锚点校验，库一升级锚点对不上就打印醒目警告并跳过，
 *     不会出现「以为换上了其实还是旧画法」的静默失效；
 *   - 原始文件备份在 patches/orig/<包名>/ 下，`npm run unpatch:tree-react` 一键还原。
 *
 *   npm run patch:tree-react            重新打补丁（幂等）
 *   npm run patch:tree-react -- --strict  锚点失配时以非零码退出（CI 用）
 *   npm run unpatch:tree-react          还原到备份
 */
import { access, copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

const PACKAGES = {
  core: {
    name: '@poe2-toolkit/tree-core',
    dir: path.join('node_modules', '@poe2-toolkit', 'tree-core'),
    backup: path.join('patches', 'orig', 'tree-core'),
  },
  // tree-react 内部嵌套的 tree-core 2.x：TreeView 的 Scene 类型来自这里，分配逻辑仍走顶层 1.x。
  core2: {
    name: '@poe2-toolkit/tree-react/node_modules/@poe2-toolkit/tree-core',
    dir: path.join('node_modules', '@poe2-toolkit', 'tree-react', 'node_modules', '@poe2-toolkit', 'tree-core'),
    backup: path.join('patches', 'orig', 'tree-core2'),
  },
  react: {
    name: '@poe2-toolkit/tree-react',
    dir: path.join('node_modules', '@poe2-toolkit', 'tree-react'),
    backup: path.join('patches', 'orig', 'tree-react'),
  },
}

/** 每条改动：所属包 + 锚点（必须命中）+ 替换内容，带标记行方便判断是否已打过。 */
const EDITS = [
  // ---- 原有补丁（tree-react）：锚点与标记保持不变，确保已打补丁的机器可幂等跳过 ----
  {
    pkg: 'react',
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
    pkg: 'react',
    file: path.join('dist', 'sceneStyle.js'),
    marker: '@poe2-patch 与上层 railArt 同一个三层画法',
    find: `export function railPasses(connections, ascendancyOnly, colors = DEFAULT_TREE_COLORS) {
    const visible = (conn) => !(ascendancyOnly === false && conn.ascendancy);
    const passes = [];
    const inactive = connections.filter((conn) => visible(conn) && !conn.active);
    if (inactive.length > 0) {
        passes.push({ connections: inactive, width: RAIL_GAP + RAIL_WIDTH * 2, color: ascendancyOnly ? RAIL_GAP_INACTIVE : RAIL_COLOR });
        if (!ascendancyOnly) {
            passes.push({ connections: inactive, width: RAIL_GAP, color: RAIL_GAP_INACTIVE });
        }
    }
    const active = connections.filter((conn) => visible(conn) && conn.active);
    for (const set of [undefined, 1, 2]) {
        const want = active.filter((conn) => conn.weaponSet === set);
        if (want.length === 0) {
            continue;
        }
        const color = set === undefined ? RAIL_GAP_ACTIVE : colors.weaponSet[set];
        passes.push({ connections: want, width: RAIL_GAP + RAIL_WIDTH * 2, color });
        passes.push({ connections: want, width: RAIL_GAP, color });
    }
    return passes;
}`,
    replace: `export function railPasses(connections, ascendancyOnly, colors = DEFAULT_TREE_COLORS) {
    const visible = (conn) => !(ascendancyOnly === false && conn.ascendancy);
    const picked = connections.filter(visible);
    const passes = [];
    if (picked.length === 0) {
        return passes;
    }
    // @poe2-patch 与上层 railArt 同一个三层画法：铜底 → 未点亮黑缝 → 点亮亮芯。
    // 原实现给升华盘的未点亮线纯黑底，压在中心立绘上几乎看不见。
    passes.push({ connections: picked, width: RAIL_GAP + RAIL_WIDTH * 2, color: RAIL_COLOR });
    const inactive = picked.filter((conn) => !conn.active);
    if (inactive.length > 0) {
        passes.push({ connections: inactive, width: RAIL_GAP, color: 0x141518 });
    }
    const active = picked.filter((conn) => conn.active);
    for (const set of [undefined, 1, 2]) {
        const want = active.filter((conn) => conn.weaponSet === set);
        if (want.length === 0) {
            continue;
        }
        const color = set === undefined ? RAIL_GAP_ACTIVE : colors.weaponSet[set];
        passes.push({ connections: want, width: RAIL_WIDTH, color });
    }
    return passes;
}`,
  },
  {
    pkg: 'react',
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
    pkg: 'react',
    file: path.join('dist', 'TreeView.js'),
    marker: '@poe2-patch 主树连线由上层',
    find: `function buildConnections(g, connections, ascendancyOnly, colors) {
    for (const pass of railPasses(connections, ascendancyOnly, colors)) {`,
    replace: `function buildConnections(g, connections, ascendancyOnly, colors) {
    // @poe2-patch 主树连线由上层统一绘制。升华盘那层仍在这里画：
    // 它搬到中枢后要压在 WebGL 的中心立绘之上、节点之下，底层 canvas 会被立绘盖住。
    if (colors?.hideRails && !ascendancyOnly) {
        return;
    }
    for (const pass of railPasses(connections, ascendancyOnly, colors)) {`,
  },

  // ---- 武器组 III：tree-core（可达性 + 类型）----
  {
    pkg: 'core',
    file: path.join('dist', 'scene', 'allocate.js'),
    marker: '@poe2-patch-ws3 武器组 III 也纳入可达性',
    find: `    return new Set([...keepBasic, ...keepSet(1), ...keepSet(2)]);`,
    replace: `    // @poe2-patch-ws3 武器组 III 也纳入可达性，否则删除节点时会误删第三组的点
    return new Set([...keepBasic, ...keepSet(1), ...keepSet(2), ...keepSet(3)]);`,
  },
  {
    pkg: 'core',
    file: path.join('dist', 'types.d.ts'),
    marker: '@poe2-patch-ws3 WeaponSet 类型',
    find: `export type WeaponSet = 1 | 2;`,
    replace: `/** @poe2-patch-ws3 WeaponSet 类型：加入武器组 III（决斗者·武器大师） */
export type WeaponSet = 1 | 2 | 3;`,
  },

  // ---- 武器组 III：tree-core 2.x（tree-react 内部嵌套副本，Scene 类型来源）----
  {
    pkg: 'core2',
    file: path.join('dist', 'types.d.ts'),
    marker: '@poe2-patch-ws3 WeaponSet 类型',
    find: `export type WeaponSet = 1 | 2;`,
    replace: `/** @poe2-patch-ws3 WeaponSet 类型：加入武器组 III（决斗者·武器大师） */
export type WeaponSet = 1 | 2 | 3;`,
  },
  {
    pkg: 'core2',
    file: path.join('dist', 'scene', 'allocate.js'),
    marker: '@poe2-patch-ws3 纳入武器组 III',
    find: `    const sets = { 1: new Set(), 2: new Set() };`,
    replace: `    // @poe2-patch-ws3 纳入武器组 III
    const sets = { 1: new Set(), 2: new Set(), 3: new Set() };`,
  },
  {
    pkg: 'core2',
    file: path.join('dist', 'scene', 'allocate.js'),
    marker: '@poe2-patch-ws3 connected 循环纳入武器组 III',
    find: `    for (const set of [1, 2]) {
        for (const id of reachable(walk, roots, new Set([...viaBasic, ...sets[set]]))) {`,
    replace: `    // @poe2-patch-ws3 connected 循环纳入武器组 III
    for (const set of [1, 2, 3]) {
        for (const id of reachable(walk, roots, new Set([...viaBasic, ...sets[set]]))) {`,
  },

  // ---- 武器组 III：tree-react（默认配色 + 解析 + 连线循环 + 类型）----
  {
    pkg: 'react',
    file: path.join('dist', 'sceneStyle.js'),
    marker: '@poe2-patch-ws3 默认色',
    find: `export const DEFAULT_TREE_COLORS = {
    weaponSet: {
        1: 0xe05252,
        2: 0x4fbf7a,
    },
    removePreview: 0xff4fa8,
};`,
    replace: `export const DEFAULT_TREE_COLORS = {
    weaponSet: {
        1: 0xe05252,
        2: 0x4fbf7a,
        3: 0xa855f7, // @poe2-patch-ws3 默认色 武器组 III 紫
    },
    removePreview: 0xff4fa8,
};`,
  },
  {
    pkg: 'react',
    file: path.join('dist', 'sceneStyle.js'),
    marker: '@poe2-patch-ws3 resolve 色',
    find: `        weaponSet: {
            1: colors?.weaponSet1 ?? DEFAULT_TREE_COLORS.weaponSet[1],
            2: colors?.weaponSet2 ?? DEFAULT_TREE_COLORS.weaponSet[2],
        },`,
    replace: `        weaponSet: {
            1: colors?.weaponSet1 ?? DEFAULT_TREE_COLORS.weaponSet[1],
            2: colors?.weaponSet2 ?? DEFAULT_TREE_COLORS.weaponSet[2],
            3: colors?.weaponSet3 ?? DEFAULT_TREE_COLORS.weaponSet[3], // @poe2-patch-ws3 resolve 色 组 III
        },`,
  },
  {
    pkg: 'react',
    file: path.join('dist', 'sceneStyle.js'),
    marker: '@poe2-patch-ws3 railPasses 循环',
    find: `    for (const set of [undefined, 1, 2]) {`,
    replace: `    // @poe2-patch-ws3 railPasses 循环纳入武器组 III
    for (const set of [undefined, 1, 2, 3]) {`,
  },
  {
    pkg: 'react',
    file: path.join('dist', 'types.d.ts'),
    marker: '@poe2-patch-ws3 颜色类型',
    find: `    /** @poe2-patch 关掉 TreeView 自带连线，交给上层统一绘制。 */
    hideRails?: boolean;
}
export interface ResolvedTreeColors {
    weaponSet: Record<1 | 2, number>;`,
    replace: `    /** @poe2-patch 关掉 TreeView 自带连线，交给上层统一绘制。 */
    hideRails?: boolean;
    /** @poe2-patch-ws3 颜色类型：武器组 III 颜色覆盖。 */
    weaponSet3?: number;
}
export interface ResolvedTreeColors {
    // @poe2-patch-ws3 颜色类型：组 III
    weaponSet: Record<1 | 2 | 3, number>;`,
  },
  {
    pkg: 'react',
    file: path.join('dist', 'types.d.ts'),
    marker: '@poe2-patch-ws3 preview 组 III',
    find: `    weaponSet?: 1 | 2;`,
    replace: `    weaponSet?: 1 | 2 | 3; // @poe2-patch-ws3 preview 组 III`,
  },
]

const revert = process.argv.includes('--revert')
const strict = process.argv.includes('--strict')

async function readPkgVersion(pkg) {
  const raw = await readFile(path.join(pkg.dir, 'package.json'), 'utf8')
  return JSON.parse(raw).version
}

async function exists(p) {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}

/** Vite 会把预打包结果缓存在 node_modules/.vite；库文件打补丁后必须清掉，否则 dev 仍加载旧代码。 */
async function clearViteOptimizeCache() {
  const cacheDir = path.join('node_modules', '.vite')
  if (!(await exists(cacheDir))) {
    return
  }
  await rm(cacheDir, { recursive: true, force: true })
  console.log('[patch] 已清理 node_modules/.vite，Vite 下次启动会重新预打包依赖')
}

async function main() {
  const versions = {}
  const present = {}
  for (const [key, pkg] of Object.entries(PACKAGES)) {
    // 嵌套依赖可能被 npm 扁平化到顶层而不在 react/node_modules 下；缺失就跳过，不影响其余补丁。
    present[key] = await exists(path.join(pkg.dir, 'package.json'))
    if (present[key]) {
      versions[key] = await readPkgVersion(pkg)
    }
  }

  if (revert) {
    for (const edit of EDITS) {
      if (!present[edit.pkg]) {
        continue
      }
      const pkg = PACKAGES[edit.pkg]
      const target = path.join(pkg.dir, edit.file)
      const backup = path.join(pkg.backup, edit.file)
      try {
        await copyFile(backup, target)
        console.log(`[unpatch] ${pkg.name}: ${edit.file}`)
      } catch {
        console.log(`[unpatch] ${pkg.name} 没有备份，跳过 ${edit.file}`)
      }
    }
    await clearViteOptimizeCache()
    return
  }

  let applied = 0
  let already = 0
  const missed = []

  for (const edit of EDITS) {
    if (!present[edit.pkg]) {
      continue
    }
    const pkg = PACKAGES[edit.pkg]
    const target = path.join(pkg.dir, edit.file)
    const source = await readFile(target, 'utf8')
    if (source.includes(edit.marker)) {
      already += 1
      continue
    }
    if (!source.includes(edit.find)) {
      missed.push(`${pkg.name}: ${edit.file}（${edit.marker}）`)
      continue
    }
    const backup = path.join(pkg.backup, edit.file)
    await mkdir(path.dirname(backup), { recursive: true })
    try {
      await readFile(backup)
    } catch {
      await writeFile(backup, source)
    }
    await writeFile(target, source.replace(edit.find, edit.replace))
    applied += 1
    console.log(`[patch] ${pkg.name}: ${edit.file}`)
  }

  await clearViteOptimizeCache()

  if (missed.length > 0) {
    const lines = [
      '',
      `${'='.repeat(72)}`,
      `[patch] 有 ${missed.length} 处锚点没命中：`,
      ...missed.map((item) => `  - ${item}`),
      '[patch] 说明这个包已升级，补丁需要重新适配。',
      `[patch] 当前版本：core@${versions.core} core2@${versions.core2 ?? '未安装'} react@${versions.react}`,
      '[patch] 影响：可能出现双线、连线被立绘盖住，或武器组 III 无法着色 / 被误删。',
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

  console.log(`[patch] core@${versions.core} core2@${versions.core2 ?? '未安装'} react@${versions.react}：新打 ${applied} 处，已存在 ${already} 处`)
}

await main()
