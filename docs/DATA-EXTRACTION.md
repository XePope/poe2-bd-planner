# 数据解包与构建手册

默认链路只有一条：从本机官方客户端的 `Content.ggpk` 取一手资料。页面不访问外网，构建也不依赖 GitHub 或 WeGame 图片服务。历史的外网链路作为备份留在 git 历史里，见第 6 节。

## 1. 一手资料的四类来源

国际服客户端（`Content.ggpk`）和国服客户端（WeGame 库内的 `Bundles2`）的初始路径都配置在 `scripts/ggpk-path.mjs`，换机器或重装时只改这个文件。本文档一律用「国际服客户端」和「国服客户端」代称，不写本机路径。

| 资料 | GGPK 内路径 | 用途 |
|---|---|---|
| 布局 | `Metadata/PassiveSkillGraph.psg` | 分组中心、节点 orbit/orbitIndex、连线、职业起点 |
| 语义 | `data/balance/*.datc64` | 天赋、职业、升华、宝石、属性、物品等表 |
| 文案 | `data/statdescriptions/*.csd` | 天赋与属性效果描述的模板 |
| 美术 | `Art/2DArt/...`、`Art/2DItems/...`、`Art/Textures/...` 下的 DDS | 天赋图标、宝石图标、中心立绘、金环、专精底板 |

dat 表的列定义来自 `https://github.com/poe-tool-dev/dat-schema` 的 `schema.min.json`，由 `npm run locale` 落到 `.cache/official-locale/schema.min.json`。这张 schema 是结构描述，不是数据来源；数据本身始终在客户端里。

页面唯一数据源是 `src/generated/game-cache.json`，由 `npm run cache` 从上述文件规范化产出。立绘单独交给 `src/generated/centre-art.json` 与 `data/icons/centre`。

## 2. 脚本清单

| 脚本 | 命令 | 输入 | 输出 | 中断后 |
|---|---|---|---|---|
| `scripts/extract.mjs` | `npm run extract` | GGPK | `data/passive-tree.json`、`data/manifest.json` | 已有且大于 1 MB 则跳过；`--force` 重跑 |
| `scripts/build-tree-from-ggpk.mjs` | 由 extract 调用，也可直接 `node scripts/...` | GGPK 的 `.psg` 与 dat 表、CSD、schema | `data/passive-tree.json` | 先写 `.tmp` 再替换 |
| `scripts/build-official-locale.mjs` | `npm run locale` | 国服与国际服客户端 | `data/passive-tree.zh-Hans.json`、`data/passive-tree.zh-Hant.json`、`.cache/official-locale/` | `.cache/official-locale/progress.json` 记断点 |
| `scripts/build-gem-catalog.mjs` | `npm run gems` | 国服与国际服客户端 | `data/gems.json`、`.cache/gem-catalog/` | `.cache/gem-catalog/progress.json` 记断点 |
| `scripts/build-static-cache.mjs` | `npm run cache` | 天赋树、中文、宝石目录、manifest | `src/generated/game-cache.json` | 输出比所有输入新则跳过 |
| `scripts/cache-icons.mjs` | `npm run icons` | 天赋树与宝石目录里的图标路径 | `data/icons/**/*.png` | 已存在则跳过；8 并发 |
| `scripts/build-mastery-art.mjs` | `npm run mastery` | GGPK 的专精美术表与 DDS | `data/icons/Art/2DArt/UIImages/InGame/PassiveMastery/MasteryBackgroundGraphic/*.png` | 已存在则跳过；`--force` 重提取 |
| `scripts/cache-centre.mjs` | `npm run centre` | GGPK、天赋树、Ascendancy 表 | `data/icons/centre/*.webp`、`src/generated/centre-art.json` | 每次完整重建 |
| `scripts/package-release.mjs` | `npm run build` | 上述全部 | `dist/` | `.cache/package-release/progress.json` 记断点 |
| `scripts/ggpk-bundle.mjs` | 被上述脚本导入 | `Content.ggpk` | GGPK 路径表与 Bundle 读取器 | 无状态 |
| `scripts/ggpk-path.mjs` | 被上述脚本导入 | — | 客户端路径常量 | 无状态 |
| `scripts/patch-company.mjs` | `npm run build:exe` 自动调用 | exe | 改写 PE 的 CompanyName | 无状态 |

构建顺序固定为 `extract → locale → gems → cache → icons → mastery → centre → 编译`。`npm run build -- --force` 把整条链强制重做；`npm run build` 按进度文件续跑。Vite 每次构建清空 `dist/`。

## 3. 探测：怎么从 GGPK 拿到一手资料

项目里不保留常驻的探测命令。版本更新时按下面的骨架在项目根目录写一段临时脚本，放到 `.tmp/probe.mjs`，用完即删。它只读客户端，不会改动数据文件。

```js
// .tmp/probe.mjs —— 用完即删
import { openGgpk, openGgpkLoader } from '../scripts/ggpk-bundle.mjs'
import { GGPK_PATH } from '../scripts/ggpk-path.mjs'
import { decompressSliceInBundle, decompressedBundleSize } from 'pathofexile-dat/dist/bundles/bundle.js'
import { readIndexBundle, getFileInfo } from 'pathofexile-dat/dist/bundles/index-bundle.js'
import { unpackPaths, getDirContent } from 'pathofexile-dat/dist/bundles/index-paths.js'

const pack = openGgpk(GGPK_PATH)                       // GGPK 根目录 Bundles2 下的打包文件
const bin = pack.loader.fetchFile('_.index.bin')      // bundle 清单 + 文件清单 + 路径表
const raw = new Uint8Array(decompressedBundleSize(bin))
decompressSliceInBundle(bin, 0, raw)
const idx = readIndexBundle(raw)
const reps = new Uint8Array(decompressedBundleSize(idx.pathRepsBundle))
decompressSliceInBundle(idx.pathRepsBundle, 0, reps)
pack.close()

// 索引里的路径统一是小写斜杠形式
for (const p of unpackPaths(reps).filter((p) => p.includes('passivetree') && p.includes('circle'))) {
  console.log(getFileInfo(p, idx.bundlesInfo, idx.filesInfo), p)
}
console.log(getDirContent('art/2dart/baseclassillustrations', reps, idx.dirsInfo))

// 读文件内容：业务脚本统一用这个读取器，大小写不敏感
const opened = await openGgpkLoader(GGPK_PATH)
const bytes = await opened.loader.getFileContents('Metadata/PassiveSkillGraph.psg')
opened.close()
```

- 路径表只有小写路径；`getFileInfo` 返回所在 bundle 和大小，`getDirContent` 列一个目录的直接子目录与文件。
- 读原始字节用 `openGgpkLoader` 的 `getFileContents(name)`；`tryGetFileContents` 找不到时返回 null，返回的是 `Uint8Array`，要按 Buffer 解析时先 `Buffer.from(...)`。
- 导出美术资源：`decodeDds(bytes)` → `encodePng(width, height, rgba)`，现成写法见 `scripts/cache-centre.mjs` 和 `scripts/cache-icons.mjs`。
- 读 dat 表：`readDatFile` + `readColumn` + `getHeaderLength`，配合 schema 里 `validFor & 2` 的表定义，现成写法见 `scripts/build-tree-from-ggpk.mjs` 的 `colType` 与 `readTable`。表名用 schema 里的写法，文件名转小写加 `.datc64`；列样本里能看到 `[DNT-UNUSED]` 占位行，过滤规则据此确定。
- 概览 `.psg`：按第 4.1 节偏移表读，检查解析终点是否等于文件长度。

遇到问题时按这个顺序查：路径是否存在用 `paths`；文件能不能读用 `get`；字段叫什么用 `table`；schema 是否覆盖该表用 `table` 的报错；生成结果是否异常用 `psg`。

## 4. 天赋树：`.psg` 格式与语义拼装

`scripts/build-tree-from-ggpk.mjs` 是这方面的唯一出处。以下是解包时要记住的格式常量。

### 4.1 二进制布局

| 偏移 | 内容 |
|---|---|
| `0x11` | 6 条 root edge，每条 8 字节，开头 u32 是职业起点 skill |
| `0x41` | groupCount u32 |
| `0x45` | 第一组 group |

每个 group 头 21 字节：`X f32(+0)`、`Y f32(+4)`、`assoc u32(+8)`、`background u32(+12)`、`jewel u8(+16)`、`nodeCount u32(+17)`，随后是节点。

每个节点 16 字节加边表：`skill u16(+0)`、`orbit u32(+4)`、`orbitIndex u32(+8)`、`edgeCount u32(+12)`；从 `+16` 起每条边 8 字节：`to u32`、`tail i32`。`tail = ±(orbit+1)`，符号表示方向；`INT32_MAX` 表示无 orbit。节点解析完后 `pos` 必须正好等于文件长度。

6 条 root edge 的顺序对应职业起点组的下标：`[[2,8],[0,6],[3,9],[5,11],[1,7],[4,10]]`。脚本注释里的顺序是 ranger、marauder、duelist、templar、witch、six；最后一项沿用脚本标签，不据此推断职业中文名。

### 4.2 坐标

`orbit`（1-based）到 `[半径, 槽位数]`：

| orbit | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
|---|---|---|---|---|---|---|---|---|---|
| 半径 | 82 | 164 | 334 | 488 | 657 | 839 | 250 | 1076 | 1320 |
| 槽位 | 12 | 24 | 24 | 72 | 72 | 72 | 24 | 72 | 144 |

节点世界坐标：`x = cx + r·sin(θ)`，`y = cy - r·cos(θ)`，`θ = 2π·orbitIndex/槽位数`；`orbit=0` 时取 group 中心。连线的弧心由两端点和 orbit 半径求圆心两个解，取离两端中点较远的那个。

### 4.3 语义映射

- `PassiveSkills.PassiveSkillGraphId` 把 `.psg` 的数字 skill 映射到语义行；按 graphId 升序取第一条重复的。
- 名称、图标、flags、stats 来自同一行；`isMastery` 要同时满足 `IsJustIcon` 与有效的 `MasteryGroup`，普通节点也可能带 MasteryGroup。
- 专精节点的 `activeEffectImage` 走 `PassiveSkills.MasteryGroup → PassiveSkillMasteryGroups.Art → PassiveSkillTreeMasteryArt.ActiveEffectImage`，写成带 `.png` 的 `Art/...` 路径；tree-core 据此生成 `scene.masteryEffects` 与点亮标记。`.psg` 是纯数字布局，不含路径字符串。
- CSD 模板里的字面 `\n` 要换成真实换行；效果块由 `buildStatIndex` + `renderBlock` 按 stat id 和值渲染。
- 未启用节点和升华在 GGPK 里保留占位行，名称带 `[DNT-UNUSED]`：节点名清空，升华整行剔除。按 id 过滤会漏掉占位行。
- 升华偏移由极坐标转笛卡尔：`offsetX = -v·sin(angle°)`，`offsetY = v·cos(angle°)`。
- `skillOverrides` 只取三个属性节点的 graphId；`jewelSlots` 取全表所有 `IsJewelSocket` 的 graphId，包括不在主树上的升华槽位。

产出结构与 GGG 官方 `data.json` 兼容，直接交给 `normalizeGggTree`。版本更新后如形状变化，按第 3 节骨架读 `.psg`，看解析是否耗尽文件，再逐步核对节点、flags、连线数量。

## 5. 中文、宝石、图标与立绘

- **中文**：国服 `data/balance/simplified chinese/passiveskills.datc64` 给简体名称，国际服 `traditional chinese` 给繁体名称；效果描述读各自 CSD 的 `Simplified Chinese` / `Traditional Chinese` 段。两套用词不同，不互相转换。
- **宝石**：id 用 `BaseItemTypes.Id`；是否宝石由国服 `SkillGems` 决定；种类来自 `GemType`，切割分类与等阶来自 `CraftingTypes`、`CraftingLevel`，分类名来自 `SkillCraftingData`；图标路径走 `BaseItemTypes.ItemVisualIdentity → ItemVisualIdentity.DDSFile`。占位名匹配 `[DNT`、`Coming Soon`、`Playtest`、`Removed Skill` 的行会跳过。
- **图标**：从天赋树和宝石目录收集所有 `Art/...` 路径，替换扩展名为 `.dds`，解码成 PNG 写入 `data/icons`。旧 CDN 下载留下的 webp 只在 `data/icons/Art` 下清理，不碰 `data/icons/centre`。
- **专精底板**：dat 里的路径是 `Art/2DArt/UIImages/InGame/PassiveMastery/MasteryBackgroundGraphic/*Pattern`，Bundles2 内实际路径多一段 `Textures/Interface/2D`，即 `Art/Textures/Interface/2D/2DArt/...`。图案是点亮态光晕（784×776，带 alpha），解码成 PNG 按 dat 路径写回图标缓存。屏幕与导出共用 `src/model/masteryArt.ts` 的绘制，按 `scene.masteryEffects[].active` 取透明度。
- **立绘与金环**：职业底图取 `Characters.PassiveTreeImage`，升华图取 `Ascendancy.PassiveTreeImage`，按 Id 与天赋树里的升华对应；不要按文件名猜，Ritualist、Spirit Walker、Disciple of Varashta 的实际资源名与中文直觉不同。底图是 1500×1500，按职业拼成方阵雪碧图；金环取 `passivetreemaincircle.dds` 与 `passivetreemaincircleactive2.dds`，缩到 2000×2000 后横向拼两格。RGBA 交给 ffmpeg 编成 webp，ffmpeg 需要在 PATH 中。裁切坐标随雪碧图一起重建到 `src/generated/centre-art.json`，升华对不上时脚本报错停止。

## 6. 版本更新流程

1. 更新本机客户端，按实际安装位置填写 `scripts/ggpk-path.mjs` 里的初始路径。
2. 先探测再构建：按第 3 节骨架确认客户端可读、`.psg` 能解析到文件末尾。
3. 在项目根目录执行 `npm run build -- --force`。它按第 2 节顺序重做全部数据，进度写在 `.cache/package-release/progress.json`；中途失败修好后直接再跑 `npm run build`，从失败那步继续。
4. 核对产物：用临时探测脚本读出的 group/node/edge 数对照缓存；`npm test -- --run` 与 `node node_modules/typescript/lib/tsc.js -b` 应通过；浏览器打开 `http://127.0.0.1:5174/` 看天赋页与中心立绘。
5. 只在需要交付桌面版时执行 `npm run build:exe`。日常迭代不主动打包，避免版本分裂。

单独重做一段时用第 2 节对应命令，注意顺序依赖：`locale` 产出 schema 供 `extract` 使用，`extract` 产出天赋树供 `cache`、`icons`、`centre` 使用，并写入专精节点的 `activeEffectImage` 供前端绘制；`gems` 供 `cache`、`icons` 使用。`mastery` 只读 GGPK，不依赖其他步骤。

## 7. 备份链路（非默认）

默认构建不使用外网资源。历史链路完整保存在 git 提交 `e178f45` 之前，只在 GGPK 解析失败且短期无法修复时临时启用。

| 链路 | 原始脚本 | 数据来源 | 恢复命令 |
|---|---|---|---|
| 天赋布局 | `scripts/extract.mjs` | `https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/0.5.2/data.json` | `git show e178f45^:scripts/extract.mjs > scripts/extract.mjs` |
| 中心立绘 | `scripts/cache-centre.mjs` | WeGame 助手的 `sprite-*.js` 与 `sprite/0.5/` 图片 | `git show e178f45^:scripts/cache-centre.mjs > scripts/cache-centre.mjs` |

备份链路的 tag 与雪碧图地址写死在旧脚本里，数据版本落后于客户端时会和新版中文、宝石目录对不上；它只用于应急产出，恢复后必须重新核对节点数、升华映射和立绘顺序。应急结束后恢复默认脚本，不要把外网地址写进构建流程。
