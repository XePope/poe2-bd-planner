# 数据维护

页面只读 `src/generated/game-cache.json`。官方树、中文、宝石目录、图标和中心立绘都在发布打包时生成，再打进页面。所有数据默认从本机客户端的 GGPK 提取；脚本职责、解包格式、探测工具和版本更新流程见 [DATA-EXTRACTION.md](DATA-EXTRACTION.md)。

游戏更新后，在项目目录执行一次：

```
npm run build
```

这条命令按下面的顺序重做数据，然后编译出 `dist/`。每一步都会打印进度。中断后直接再运行，已完成的步骤跳过，从失败的那一步继续。进度记在 `.cache/package-release/progress.json`。

一次新的打包会从国际服客户端重建天赋树，从国际服抽繁体、从国服抽简体，再抽技能宝石、天赋与宝石图标和专精底板，从国际服客户端重建中心立绘和金环，并重写静态缓存。国服可用与否由 `scripts/ggpk-path.mjs` 的 `CN_ENABLED` 控制，国服未同步时置 false 即可整体跳过简体。整份资源都要重新生成时：

```
npm run build -- --force
```

`npm run dev` 打开已经打好的缓存，不重新抽数据。开发服务开着时，打包写完缓存后刷新页面即可。

下面是打包里各步对应的命令，单独重做某一段时用。它们同样会打印进度，中断后续跑；整步重做时加上 `--force`。

## 打包顺序

1. `npm run extract`
   从本机 GGPK 重建天赋树。
2. `npm run locale`
   从国际服抽繁体、从国服抽简体（国服关闭时只抽繁体）。没有客户端时这一步会停下来。
3. `npm run gems`
   从本机客户端抽出技能宝石的官方 id、中文名、切割分类、等阶和图标路径。
4. `npm run cache`
   把上面的文件规范化并写成静态缓存。
5. `npm run icons`
   从本机客户端提取天赋和宝石图标到本地。没有这步时，节点是矢量圆点，宝石槽位没有图标。
6. `npm run mastery`
   从本机客户端提取专精底板图案。没有这步时，专精节点没有光晕。
7. `npm run centre`
   从本机客户端重建天赋树中心的角色立绘和金环。没有这步时，中心没有图。
8. 类型检查并打包页面到 `dist/`。

## 命令

### `npm run extract`

脚本：`scripts/extract.mjs`
进度：`.cache/extract-progress.json`

| 用法 | 作用 |
|---|---|
| `npm run extract` | 从本机 GGPK 重建天赋树，本地已有则跳过 |
| `npm run extract -- --force` | 忽略本地已有文件，重新从 GGPK 重建 |

天赋树完全从本机官方客户端重建，不访问 GitHub。`scripts/extract.mjs` 调用 `scripts/build-tree-from-ggpk.mjs`，产出写入 `data/passive-tree.json`，版本记在 `data/manifest.json`（`treeSource` 为 `local-ggpk`）。同一次抽取还写入职业 / 升华的节点显示覆盖，以及被替代升华的关系；显示专用节点不参与布局与导出。客户端换版本后重跑 `npm run extract -- --force` 即可同步。格式与语义映射见 [DATA-EXTRACTION.md](DATA-EXTRACTION.md#4-天赋树psg-格式与语义拼装)。

### `npm run locale`

脚本：`scripts/build-official-locale.mjs`
进度：`.cache/official-locale/progress.json`
抽出的表缓存在 `.cache/official-locale/`。

| 用法 | 作用 |
|---|---|
| `npm run locale` | 生成简体、繁体；顺带补全客户端未翻译的繁中节点名 |
| `npm run locale -- --force` | 重新从客户端抽表，并重新抓取全部繁中补全 |
| `npm run locale -- --no-fetch` | 离线生成，不访问 poe2db.tw |
| `npm run locale:overrides` | 单独抓取 `data/locale-missing.json` 里的缺译节点 |

天赋节点名来自国服 `data/balance/simplified chinese/passiveskills.datc64`、繁体来自国际服 `data/balance/traditional chinese/passiveskills.datc64`，效果描述读各自客户端 CSD 的 `Simplified Chinese` / `Traditional Chinese` 段。职业名与升华名另从同目录下的 `characters.datc64`、`ascendancy.datc64` 按行号对照生成 `data/labels.json`，再由 `npm run cache` 写入 `src/generated/labels.json`，前端不再手写译名表。国服由 `ggpk-path.mjs` 的 `CN_ENABLED` 控制，关闭时简体标签回退繁体。

繁中表里 `Name` 与英文名相同或不含汉字的行属于客户端未翻译，会写进 `data/locale-missing.json`；`scripts/fetch-locale-overrides.mjs` 从 poe2db.tw 繁中页面按节点 `id` 与 `skill` 校验后写入 `data/locale-overrides.json`，合并进繁体语言包。已收录条目不重抓，抓取失败只警告不中断。这个链路只补名称，效果描述仍以客户端 CSD 为准。

客户端路径集中在 `scripts/ggpk-path.mjs` 的初始变量里，数据蓝本是国际服独立的 `Content.ggpk`。换机器或重装时只改这个文件，脚本从它导入，文档不写本机路径。

产出：

- `data/passive-tree.zh-Hans.json`（`CN_ENABLED=true` 时）
- `data/passive-tree.zh-Hant.json`
- `data/labels.json`
- `data/locale-overrides.json`（繁中缺译补全，随源码提交）

`scripts/ggpk-bundle.mjs` 提供 GGPK 读取器，被多条命令共用，不要单独运行。需要临时探测资源时按 [DATA-EXTRACTION.md](DATA-EXTRACTION.md#3-探测怎么从-ggpk-拿到一手资料) 的骨架写一次性脚本。

### `npm run gems`

脚本：`scripts/build-gem-catalog.mjs`
进度：`.cache/gem-catalog/progress.json`
抽出的表缓存在 `.cache/gem-catalog/`。

| 用法 | 作用 |
|---|---|
| `npm run gems` | 生成 `data/gems.json` |
| `npm run gems -- --force` | 重新从客户端抽表 |

存档里的技能 id 是 `BaseItemTypes.Id`，例如 `Metadata/Items/Gems/SkillGemVolcanicFissure`。简体名称来自国服 `simplified chinese`、繁体名称来自国际服 `traditional chinese` 的 `BaseItemTypes.Name`，缺译文时退回英文；国服与国际服行数不同，简体按内容 Id 对齐而不是行号。哪些行是宝石由国际服 `SkillGems` 决定，种类用 `GemType`（主动、辅助、精神）。切割分类写在 `CraftingTypes`，等阶写在 `CraftingLevel`，分类名称来自 `SkillCraftingData` 的简体或繁体表。图标路径来自 `BaseItemTypes.ItemVisualIdentity` 指向的 `ItemVisualIdentity.DDSFile`，值为 `Art/2DItems/Gems/...`。客户端路径和 `npm run locale` 相同。单独跑这条之后，还要 `npm run cache`，页面才会读到；图标要再跑 `npm run icons`。`npm run build` 会把这些步骤接在后面。

### `npm run cache`

脚本：`scripts/build-static-cache.mjs`
进度：`.cache/static-cache-progress.json`

| 用法 | 作用 |
|---|---|
| `npm run cache` | 输入比缓存新时重新生成 |
| `npm run cache -- --force` | 强制重写 |

它读取 `data/passive-tree.json`，用 `@poe2-toolkit/tree-core` 规范化，并带上已有的中文和目录，写入 `src/generated/game-cache.json`。边的弧心随天赋树一起进缓存，屏幕和导出都按缓存里的弧心绘制连线。缺中文或缺目录时对应部分留空，不让整次失败。没有天赋树文件时会停下来并提示先提取。

### `npm run icons`

脚本：`scripts/cache-icons.mjs`
进度：`.cache/icon-cache-progress.json`

| 用法 | 作用 |
|---|---|
| `npm run icons` | 提取天赋树和 `data/gems.json` 里用到的图标，已有的文件跳过 |
| `npm run icons -- --force` | 重新提取 |

图标来自本机国际服客户端 `Content.ggpk` 里的 DDS 文件：天赋是 `Art/2DArt/...`，宝石是 `Art/2DItems/Gems/...`。解码成 PNG 存到 `data/icons`，页面只读这份本地目录。中断后重跑会从缺的那张继续。客户端路径在 `scripts/ggpk-path.mjs`。图标是 PNG，中心立绘是 `data/icons/centre` 下的 webp，两条管线各自只写自己的目录：图标脚本的旧 webp 清理只作用于 `data/icons/Art`，不碰 `centre`。

### `npm run mastery`

脚本：`scripts/build-mastery-art.mjs`

| 用法 | 作用 |
|---|---|
| `npm run mastery` | 提取专精底板图案，已有的文件跳过 |
| `npm run mastery -- --force` | 重新提取 |

专精图案是 64 张点亮态光晕，路径走 `PassiveSkills.MasteryGroup → PassiveSkillMasteryGroups.Art → PassiveSkillTreeMasteryArt.ActiveEffectImage`。dat 里写的路径是 `Art/2DArt/UIImages/InGame/...`，Bundles2 内实际多一段 `Textures/Interface/2D`，脚本读取时补上，输出按 dat 路径落到 `data/icons`。天赋树节点的 `activeEffectImage` 由 `npm run extract` 写入，前端据此定位图案并区分点亮状态。

### `npm run centre`

脚本：`scripts/cache-centre.mjs`
进度：`.cache/centre-cache-progress.json`

| 用法 | 作用 |
|---|---|
| `npm run centre` | 从本机客户端重建中心角色立绘和金环 |
| `npm run centre -- --force` | 同样完整重建（兼容旧命令） |

立绘与金环从本机客户端资源完整重建，产出 `data/icons/centre` 与 `src/generated/centre-art.json`；ffmpeg 需要在 PATH 里。资源定位、权威映射和拼图尺寸见 [DATA-EXTRACTION.md](DATA-EXTRACTION.md#5-中文宝石图标与立绘)。升华图对不上天赋树时脚本报错停下。

## GitHub Pages

```
npm run publish:pages
npm run publish:pages -- --no-push
```

脚本：`scripts/publish-pages.mjs`

先执行与 `npm run build:web` 相同的类型检查和 Vite 打包，再把 `dist/` 写进孤儿分支 `gh-pages`。工作树放在 `.cache/gh-pages`，`master` 不用切走。内容没变时不新建提交。默认推送到 `origin`，并确认仓库的 Pages 来源是 `gh-pages` 根目录。线上地址是 `https://xepope.github.io/poe2-bd-planner/`。`--no-push` 只更新本地 `gh-pages`。

## 桌面 exe

```
npm run build:exe
```

这一步只做类型检查、Vite 打包和 Rust 编译，把 `dist/` 编进单个 exe，不重跑上面的数据管线。Vite 每次构建先清空 `dist/`，只保留本次生成的资源，避免上一次的 JS/CSS 残留被打进 exe；随后由打包插件复制数据与图标。要更新游戏数据先执行 `npm run build`。默认产物在 `src-tauri/target/release/poe2-bd-planner.exe`；设置 `CARGO_TARGET_DIR` 时按该目录取。

应用图标改 `src-tauri/icons/icon.svg` 后重新导出多尺寸 PNG 和 `icon.ico`。窗口标题、尺寸和图标配置在 `src-tauri/tauri.conf.json`。

何时执行这条命令见工作区 [AGENTS.md](../../game/AGENTS.md#构建与迭代)：迭代时非必要不主动构建 exe。

桌面版内嵌本机 MCP 服务。端口段默认 17832–17842，段内从段首起取第一个可用端口，多开实例各自占用不同端口；需要改段时用环境变量 `MCP_PORT_START` 与 `MCP_PORT_END` 后重启 exe。用标准 MCP 客户端时填关于窗口显示的地址；若 Agent 不便配置 MCP 客户端，可点关于窗口的「复制启动指令」，把含实际端口的调用说明粘贴给本机 Agent，让它用 HTTP POST 直接发 JSON-RPC 请求。工具与提示词清单、统一包装与错误码见 [DESIGN.md](DESIGN.md#6-多文档与-mcp-服务)。

## 页面怎么用这份缓存

`src/data/loadGameData.ts` 在启动时读入缓存。角色列表、天赋树和中文都来自这里，不再请求 `data/*.json`。天赋页的「天赋效果」列表也读这份缓存里的节点词缀和译文：英文原文与译文按同一条 stat 配对，各自合并本语言的数值。改变更文本只需重跑 `npm run locale` 与 `npm run cache`，页面逻辑不用改。
