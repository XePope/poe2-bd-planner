# 数据解包与构建手册

所有数据从本机官方客户端的 `Content.ggpk` 取一手资料。页面不访问外网。

## 1. 一手资料的四类来源

数据蓝本是国际服客户端（`Content.ggpk`），简体名另取国服客户端。国际服与国服位置、以及国服开关 `CN_ENABLED` 都登记在 `scripts/ggpk-path.mjs`，换机器或重装时只改这个文件；国服未同步时把 `CN_ENABLED` 置 false，简体抽取整体跳过。本文档不写本机路径。

| 资料 | GGPK 内路径 | 用途 |
|---|---|---|
| 布局 | `Metadata/PassiveSkillGraph.psg` | 分组中心、节点 orbit/orbitIndex、连线、职业起点 |
| 语义 | `data/balance/*.datc64` | 天赋、职业、升华、宝石、属性、物品等表；职业与升华的简/繁本地化名取 `data/balance/{simplified,traditional} chinese/{characters,ascendancy}.datc64` |
| 文案 | `data/statdescriptions/*.csd` | 天赋与属性效果描述的模板 |
| 美术 | `Art/2DArt/...`、`Art/2DItems/...`、`Art/Textures/...` 下的 DDS | 天赋图标、宝石图标、中心立绘、金环、专精底板 |

dat 表的列定义来自 `https://github.com/poe-tool-dev/dat-schema` 的 `schema.min.json`，由 `npm run locale` 落到 `.cache/official-locale/schema.min.json`。这张 schema 是结构描述，不是数据来源；数据本身始终在客户端里。

页面唯一数据源是 `src/generated/game-cache.json`，由 `npm run cache` 从上述文件规范化产出。立绘单独交给 `src/generated/centre-art.json` 与 `data/icons/centre`。

## 2. 脚本清单

| 脚本 | 命令 | 输入 | 输出 | 中断后 |
|---|---|---|---|---|
| `scripts/extract.mjs` | `npm run extract` | GGPK | `data/passive-tree.json`、`data/manifest.json` | 已有且大于 1 MB 则跳过；`--force` 重跑 |
| `scripts/build-tree-from-ggpk.mjs` | 由 extract 调用，也可直接 `node scripts/...` | GGPK 的 `.psg` 与 dat 表、CSD、schema | `data/passive-tree.json` | 先写 `.tmp` 再替换 |
| `scripts/build-official-locale.mjs` | `npm run locale` | 国际服 + 国服客户端 | `data/passive-tree.zh-Hant.json`、`data/labels.json`、`data/locale-missing.json`、`.cache/official-locale/` | `.cache/official-locale/progress.json` 记断点 |
| `scripts/fetch-locale-overrides.mjs` | `npm run locale:overrides`，也由 `locale` 自动调用 | `data/locale-missing.json`、poe2db.tw 繁中页面 | `data/locale-overrides.json` | 已收录条目不重抓；`--force` 全部重抓 |
| `scripts/build-gem-catalog.mjs` | `npm run gems` | 国际服客户端 | `data/gems.json`、`.cache/gem-catalog/` | `.cache/gem-catalog/progress.json` 记断点 |
| `scripts/build-static-cache.mjs` | `npm run cache` | 天赋树、中文、宝石目录、manifest | `src/generated/game-cache.json` | 输出比所有输入新则跳过 |
| `scripts/cache-icons.mjs` | `npm run icons` | 天赋树与宝石目录里的图标路径 | `data/icons/**/*.png` | 已存在则跳过；8 并发 |
| `scripts/build-node-frames.mjs` | `npm run frames` | GGPK 的节点边框 DDS | `data/icons/official/frame/*.png` | 已存在则跳过；`--force` 重提取 |
| `scripts/build-mastery-art.mjs` | `npm run mastery` | GGPK 的专精美术表与 DDS | `data/icons/Art/2DArt/UIImages/InGame/PassiveMastery/MasteryBackgroundGraphic/*.png` | 已存在则跳过；`--force` 重提取 |
| `scripts/cache-centre.mjs` | `npm run centre` | GGPK、天赋树、Ascendancy 表 | `data/icons/centre/*.webp`、`src/generated/centre-art.json` | 每次完整重建 |
| `scripts/package-release.mjs` | `npm run build` | 上述全部 | `dist/` | `.cache/package-release/progress.json` 记断点 |
| `scripts/ggpk-bundle.mjs` | 被上述脚本导入 | `Content.ggpk` | GGPK 路径表与 Bundle 读取器 | 无状态 |
| `scripts/ggpk-path.mjs` | 被上述脚本导入 | — | 客户端路径常量 | 无状态 |

构建顺序固定为 `extract → locale → gems → cache → icons → frames → mastery → centre → 编译`。`npm run build -- --force` 把整条链强制重做；`npm run build` 按进度文件续跑。Vite 每次构建清空 `dist/`。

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

节点世界坐标：`x = cx + r·sin(θ)`，`y = cy - r·cos(θ)`，`θ = 2π·orbitIndex/槽位数`；`orbit=0` 时取 group 中心。连线分三类：`tail` 带 orbit 的边用 `.psg` 的符号定弯向（`side = -sign(tail)`），由两端点和该 orbit 半径求弧心；`tail` 无 orbit 且两端同 group、同 orbit 的边沿该 orbit 走短弧，弯向由 `(orbitIndexA - orbitIndexB + 槽位数) % 槽位数` 是否小于半数槽位决定；其余边画直线。弧心直接写进边的 `orbitX/orbitY`，渲染时不再猜测弯向。

### 4.3 语义映射

- `PassiveSkills.PassiveSkillGraphId` 把 `.psg` 的数字 skill 映射到语义行；按 graphId 升序取第一条重复的。
- 名称、图标、flags、stats 来自同一行；`isMastery` 要同时满足 `IsJustIcon` 与有效的 `MasteryGroup`，普通节点也可能带 MasteryGroup。
- 专精节点的 `activeEffectImage` 走 `PassiveSkills.MasteryGroup → PassiveSkillMasteryGroups.Art → PassiveSkillTreeMasteryArt.ActiveEffectImage`，写成带 `.png` 的 `Art/...` 路径；tree-core 据此生成 `scene.masteryEffects` 与点亮标记。`.psg` 是纯数字布局，不含路径字符串。
- CSD 模板里的字面 `\n` 要换成真实换行；效果块由 `buildStatIndex` + `renderBlock` 按 stat id 和值渲染。
- 未实装的升华占位节点不渲染：名字含 `[DNT` 的行，以及 Name 与 Stats 皆空的行（升华盘的预留空壳），在组装时整条剔除——节点、group 成员、连线、其他节点的 in/out 引用一并清掉。涂油节点（如 Growing Peril）有名字和 stats，不受影响。升华表里名字带 `[DNT-UNUSED]` 的整行剔除。按 id 过滤会漏掉占位行。
- 升华偏移由极坐标转笛卡尔：`offsetX = -v·sin(angle°)`，`offsetY = v·cos(angle°)`。`Ascendancy.BaseAscendancy` 指向被替代升华的 row，写成 `replaces`（内部 Id），否则 tree-core 会因找不到起点丢掉这个升华；Abyssal Lich 玩在 Lich 的盘上。
- 职业 / 升华的节点显示覆盖来自 `ClassPassiveSkillOverrides`（`CharacterToOverrideFor`）与 `AscendancyPassiveSkillOverrides`（`AscendancyToOverrideFor`）：`SkillToOverride` 是基础节点 row，`Override` 是显示用节点 row，都按 `PassiveSkillGraphId` 换成数字 skill。写入 `classes[].overridePairs` / `ascendancies[].overridePairs`；覆盖行不在 `.psg` 布局里，要作为无 `group`、无坐标的「仅展示」节点写进 `nodes`，否则 tree-core 查不到目标，切职业 / 升华时名称、图标不会变。只保留基础节点在布局内的覆盖项。
- `skillOverrides` 先写入三个属性节点（`normalizeGggTree` 只认这些做属性三选一），再写入变体选项行：这些行不在 `.psg` 布局里，但升华选择要靠它们的名字、图标和授予技能。`jewelSlots` 取全表所有 `IsJewelSocket` 的 graphId，包括不在主树上的升华槽位。
- `PassiveSkills.UnlockedBy` 写成 `unlockConstraint.nodes`（选项或前置的 graphId）；`VisibleForAscendancy` 写成 `unlockConstraint.ascendancy`。`normalizeGggTree` 把它们收成 `conditional` / `unlockNodes`，未满足时节点不进场景。
- `VariantType` 对上 `PassiveSkillVariants` 且类型名以 `Ascendancy` 开头时，节点带 `isMultipleChoiceVariant` 与 `variantEffects`。选项行没有 Stats、只有 `GrantedSkill` 时，效果写成 `Grants Skill: {技能名}`。Path Seeker 这类 VariantType 为空的节点，按同一 id 前缀的兄弟行补效果。
- `npm run cache` 在 `normalizeGggTree` 之后把 `isMultipleChoiceVariant`、`variantEffects`、选项详情和 `BlankNotable` 的 `warbandPlaceholder` 补回缓存。选项图标由 `skillOverrides` 进入 `npm run icons`。

产出结构与 GGG 官方 `data.json` 兼容，直接交给 `normalizeGggTree`。版本更新后如形状变化，按第 3 节骨架读 `.psg`，看解析是否耗尽文件，再逐步核对节点、flags、连线数量。

## 5. 中文、宝石、图标与立绘

- **中文**：简体名字取国服 `data/balance/simplified chinese/passiveskills.datc64`，繁体名字取国际服 `data/balance/traditional chinese/passiveskills.datc64`；效果描述读各自客户端 CSD 的 `Simplified Chinese` / `Traditional Chinese` 段。国服关闭时只收繁体。`skillOverrides` 里的变体选项名字和效果一并抽取。`Grants Skill: {英文名}` 按 `BaseItemTypes.Id` 对齐简体、繁体物品名，不能按行号对齐，因为国服与国际服行数和顺序不同。
- **繁中缺译补全**：繁中表里 `Name` 与英文名相同或不含汉字的行是客户端未翻译，`npm run locale` 会把它们写进 `data/locale-missing.json`，再从 poe2db.tw 的 `tw/<英文名以下划线连接>` 页面取 `<title>` 里的繁中名，按节点 `id` 与 `skill` 双重校验后写入 `data/locale-overrides.json`，并合并进繁体语言包。已收录条目不重复请求；抓取失败只警告、不中断构建，界面保持英文。离线构建用 `npm run locale -- --no-fetch`，之后可单独跑 `npm run locale:overrides` 再重跑 `locale`。目前补全的 7 条都是剧情奖励节点（如 `Tattoo of Ngamahu` → 拿瑪乎的刺青）。这个链路只补名称，不补效果描述；描述仍以客户端 CSD 为准。
- **宝石**：id 用 `BaseItemTypes.Id`；是否宝石由国际服 `SkillGems` 决定；种类来自 `GemType`，切割分类与等阶来自 `CraftingTypes`、`CraftingLevel`，分类名来自 `SkillCraftingData`；图标路径走 `BaseItemTypes.ItemVisualIdentity → ItemVisualIdentity.DDSFile`。占位名匹配 `[DNT`、`Coming Soon`、`Playtest`、`Removed Skill` 的行会跳过。简体名取国服 `simplified chinese` 表、繁体名取国际服 `traditional chinese` 表；国服与国际服行数不同，简体按内容 Id 对齐而不是行号，缺译文退回英文。
- **图标**：从天赋树和宝石目录收集所有 `Art/...` 路径，替换扩展名为 `.dds`，解码成 PNG 写入 `data/icons`。`data/icons/Art` 下的 webp 只在图标重建时清理，不碰 `data/icons/centre`。
- **节点外框**：24 种外框的 key 与 tree-react 的 `frameKeyFor` 一致，每张是独立 DDS，落在 `Art/Textures/Interface/2D/2DArt/UIImages/InGame/` 下，文件名是 `passiveskillscreen` 加节点类别与状态。dat 里的 `Art/2DArt/UIImages/InGame/` 路径同样要补上 `Textures/Interface/2D` 才是 bundle 内的实际路径。解出后按 key 写成 PNG 到 `data/icons/official/frame/`。
- **专精底板**：dat 里的路径是 `Art/2DArt/UIImages/InGame/PassiveMastery/MasteryBackgroundGraphic/*Pattern`，Bundles2 内实际路径多一段 `Textures/Interface/2D`，即 `Art/Textures/Interface/2D/2DArt/...`。图案是点亮态光晕（784×776，带 alpha），解码成 PNG 按 dat 路径写回图标缓存。屏幕与导出共用 `src/model/masteryArt.ts` 的绘制，按 `scene.masteryEffects[].active` 取透明度。
- **立绘与金环**：职业底图取 `Characters.PassiveTreeImage`，升华图取 `Ascendancy.PassiveTreeImage`，按 Id 与天赋树里的升华对应；不要按文件名猜，Ritualist、Spirit Walker、Disciple of Varashta 的实际资源名与中文直觉不同。底图是 1500×1500，按职业拼成方阵雪碧图；金环取 `passivetreemaincircle.dds` 与 `passivetreemaincircleactive2.dds`，缩到 2000×2000 后横向拼两格。RGBA 交给 ffmpeg 编成 webp，ffmpeg 需要在 PATH 中。裁切坐标随雪碧图一起重建到 `src/generated/centre-art.json`，升华对不上时脚本报错停止。

## 6. 版本更新流程

1. 更新本机客户端，按实际安装位置填写 `scripts/ggpk-path.mjs` 里的初始路径。
2. 更新 `scripts/extract.mjs` 里的 `treeVersion`，并替换 `.cache/official-locale/schema.min.json`：游戏版本升级会给 dat 表追加列，旧 schema 的行宽校验会直接失败；schema 只会在文件缺失时下载。
3. 先探测再构建：按第 3 节骨架确认客户端可读、`.psg` 能解析到文件末尾。
4. 在项目根目录执行 `npm run build -- --force`。它按第 2 节顺序重做全部数据，进度写在 `.cache/package-release/progress.json`；中途失败修好后直接再跑 `npm run build`，从失败那步继续。客户端新增未翻译节点时，`locale` 会自动抓取繁中译名并写进 `data/locale-overrides.json`；这个文件要随源码提交。
5. 核对产物：用临时探测脚本读出的 group/node/edge 数对照缓存；`npm test -- --run` 与 `node node_modules/typescript/lib/tsc.js -b` 应通过；浏览器打开 `http://127.0.0.1:5174/` 看天赋页与中心立绘。
6. 只在需要交付桌面版时执行 `npm run build:exe`。日常迭代不主动打包，避免版本分裂。

单独重做一段时用第 2 节对应命令，注意顺序依赖：`locale` 产出 schema 供 `extract` 使用，`extract` 产出天赋树供 `cache`、`icons`、`centre` 使用，并写入专精节点的 `activeEffectImage` 供前端绘制；`gems` 供 `cache`、`icons` 使用。`frames`、`mastery` 只读 GGPK，不依赖其他步骤。
