# 数据维护

页面只读 `src/generated/game-cache.json`。官方树、中文、宝石目录、图标和中心立绘都在发布打包时生成，再打进页面。

游戏更新后，在项目目录执行一次：

```
npm run build
```

这条命令按下面的顺序重做数据，然后编译出 `dist/`。每一步都会打印进度。中断后直接再运行，已完成的步骤跳过，从失败的那一步继续。进度记在 `.cache/package-release/progress.json`。

一次新的打包会从本机客户端重建天赋树，抽出简体、繁体、技能宝石和天赋与宝石图标，并重写静态缓存。中心立绘只补还没有的文件。整份资源都要重新生成时：

```
npm run build -- --force
```

`npm run dev` 打开已经打好的缓存，不重新抽数据。开发服务开着时，打包写完缓存后刷新页面即可。

下面是打包里各步对应的命令，单独重做某一段时用。它们同样会打印进度，中断后续跑；整步重做时加上 `--force`。

## 打包顺序

1. `npm run extract`
   从本机 GGPK 重建天赋树。
2. `npm run locale`
   从本机客户端抽出简体和繁体。没有客户端时这一步会停下来。
3. `npm run gems`
   从本机客户端抽出技能宝石的官方 id、中文名、切割分类、等阶和图标路径。
4. `npm run cache`
   把上面的文件规范化并写成静态缓存。
5. `npm run icons`
   从本机客户端提取天赋和宝石图标到本地。没有这步时，节点是矢量圆点，宝石槽位没有图标。
6. `npm run centre`
   把天赋树中心的角色立绘下载到本地。没有这步时，中心只有金环。
7. 类型检查并打包页面到 `dist/`。

## 命令

### `npm run extract`

脚本：`scripts/extract.mjs`
进度：`.cache/extract-progress.json`

| 用法 | 作用 |
|---|---|
| `npm run extract` | 从本机 GGPK 重建天赋树，本地已有则跳过 |
| `npm run extract -- --force` | 忽略本地已有文件，重新从 GGPK 重建 |

天赋树完全从本机官方客户端重建，不访问 GitHub。`scripts/extract.mjs` 调用 `scripts/build-tree-from-ggpk.mjs`，从 GGPK 的 `Metadata/PassiveSkillGraph.psg` 取布局和连线，从 `PassiveSkills`、`Characters`、`Ascendancy`、`Stats` 等表取语义，产出写入 `data/passive-tree.json`，版本记在 `data/manifest.json`（`treeSource` 为 `local-ggpk`）。客户端换版本后重跑 `npm run extract -- --force` 即可同步。格式细节见 [DESIGN.md](DESIGN.md#3-天赋树)。

### `npm run locale`

脚本：`scripts/build-official-locale.mjs`
进度：`.cache/official-locale/progress.json`
抽出的表缓存在 `.cache/official-locale/`。

| 用法 | 作用 |
|---|---|
| `npm run locale` | 生成简体和繁体 |
| `npm run locale -- --force` | 重新从客户端抽表 |

简体名字来自国服 `data/balance/simplified chinese/passiveskills.datc64`，繁体名字来自国际服 `data/balance/traditional chinese/passiveskills.datc64`。效果描述用各自客户端里 `Simplified Chinese` 和 `Traditional Chinese` 段。两套用词不一样，不要把一套转成另一套。

客户端路径写在脚本里：

- 国服：`D:\WeGameApps\rail_apps` 下名称包含 `2002052` 的目录，读其中的 `Bundles2`
- 国际服：`D:\Applications\poe2\Content.ggpk`

产出：

- `data/passive-tree.zh-Hans.json`
- `data/passive-tree.zh-Hant.json`

`scripts/ggpk-bundle.mjs` 只被这条命令用来读取国际服 `Content.ggpk`，不要单独运行。

### `npm run gems`

脚本：`scripts/build-gem-catalog.mjs`
进度：`.cache/gem-catalog/progress.json`
抽出的表缓存在 `.cache/gem-catalog/`。

| 用法 | 作用 |
|---|---|
| `npm run gems` | 生成 `data/gems.json` |
| `npm run gems -- --force` | 重新从客户端抽表 |

存档里的技能 id 是 `BaseItemTypes.Id`，例如 `Metadata/Items/Gems/SkillGemVolcanicFissure`。简体名来自国服 `data/balance/simplified chinese/baseitemtypes.datc64` 的 `Name`，繁体名来自国际服 `traditional chinese` 的同一列，按 Id 对照。哪些行是宝石由国服 `SkillGems` 决定，种类用 `GemType`（主动、辅助、精神）。切割分类写在 `CraftingTypes`，等阶写在 `CraftingLevel`，分类的简体和繁体名称来自 `SkillCraftingData.Name`。图标路径来自 `BaseItemTypes.ItemVisualIdentity` 指向的 `ItemVisualIdentity.DDSFile`，值为 `Art/2DItems/Gems/...`。客户端路径和 `npm run locale` 相同。单独跑这条之后，还要 `npm run cache`，页面才会读到；图标要再跑 `npm run icons`。`npm run build` 会把这些步骤接在后面。

### `npm run cache`

脚本：`scripts/build-static-cache.mjs`
进度：`.cache/static-cache-progress.json`

| 用法 | 作用 |
|---|---|
| `npm run cache` | 输入比缓存新时重新生成 |
| `npm run cache -- --force` | 强制重写 |

它读取 `data/passive-tree.json`，用 `@poe2-toolkit/tree-core` 规范化，并带上已有的中文和目录，写入 `src/generated/game-cache.json`。缺中文或缺目录时对应部分留空，不让整次失败。没有天赋树文件时会停下来并提示先提取。

### `npm run icons`

脚本：`scripts/cache-icons.mjs`
进度：`.cache/icon-cache-progress.json`

| 用法 | 作用 |
|---|---|
| `npm run icons` | 提取天赋树和 `data/gems.json` 里用到的图标，已有的文件跳过 |
| `npm run icons -- --force` | 重新提取 |

图标来自本机国际服客户端 `Content.ggpk` 里的 DDS 文件：天赋是 `Art/2DArt/...`，宝石是 `Art/2DItems/Gems/...`。解码成 PNG 存到 `data/icons`，页面只读这份本地目录。中断后重跑会从缺的那张继续。客户端路径在 `scripts/ggpk-path.mjs`。图标是 PNG，中心立绘是 `data/icons/centre` 下的 webp，两条管线各自只写自己的目录：图标脚本的旧 webp 清理只作用于 `data/icons/Art`，不碰 `centre`。

### `npm run centre`

脚本：`scripts/cache-centre.mjs`
进度：`.cache/centre-cache-progress.json`

| 用法 | 作用 |
|---|---|
| `npm run centre` | 下载中心角色立绘和金环，已有的文件跳过 |
| `npm run centre -- --force` | 重新下载 |

图来自 WeGame 游戏助手的天赋雪碧图，每张按职业切开：基础职业一张，每个升华一张。游侠的第二格是未实装升华，探路者（`Ranger3`）用第三格。文件在 `data/icons/centre`，裁切坐标在 `src/generated/centre-art.json`。助手换资源后如果地址变了，改脚本里的 `spriteUrl`。有静态缓存时会对照职业名，对不上就停下来。

## 桌面 exe

```
npm run build:exe
```

这一步只做类型检查、Vite 打包和 Rust 编译，把 `dist/` 编进单个 exe，不重跑上面的数据管线。Vite 每次构建先清空 `dist/`，只保留本次生成的资源，避免上一次的 JS/CSS 残留被打进 exe；随后由打包插件复制数据与图标。要更新游戏数据先执行 `npm run build`。默认产物在 `src-tauri/target/release/poe2-bd-planner.exe`；设置 `CARGO_TARGET_DIR` 时按该目录取。

应用图标改 `src-tauri/icons/icon.svg` 后重新导出多尺寸 PNG 和 `icon.ico`。窗口标题、尺寸和图标配置在 `src-tauri/tauri.conf.json`。

何时执行这条命令见工作区 [AGENTS.md](../../game/AGENTS.md#构建与迭代)：迭代时非必要不主动构建 exe。

桌面版内嵌本机 MCP 服务。端口段默认 17832–17842，段内从段首起取第一个可用端口，多开实例各自占用不同端口；需要改段时用环境变量 `MCP_PORT_START` 与 `MCP_PORT_END` 后重启 exe。用标准 MCP 客户端时填关于窗口显示的地址；若 Agent 不便配置 MCP 客户端，可点关于窗口的「复制启动指令」，把含实际端口的调用说明粘贴给本机 Agent，让它用 HTTP POST 直接发 JSON-RPC 请求。工具与提示词清单、统一包装与错误码见 [DESIGN.md](DESIGN.md#6-多文档与-mcp-服务)。

## 页面怎么用这份缓存

`src/data/loadGameData.ts` 在启动时读入缓存。角色列表、天赋树和中文都来自这里，不再请求 `data/*.json`。







