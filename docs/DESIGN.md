# PoE2 BD 规划器

本地网页应用，用来编写 Path of Exile 2 的 BD。文件就是游戏 Build Planner 的 `.build`；规划器扩展的字段挂在官方对象或 `planner` 上，游戏忽略这些扩展。官方字段定义见 [Build Planner](https://www.pathofexile.com/developer/docs/game#buildplanner)，格式细节见 [BUILD_FORMAT.md](BUILD_FORMAT.md)，维护脚本见 [meta.md](meta.md)。

## 1. 产品范围

一份 BD 覆盖开荒到成型。天赋、技能、物品槽按阶段归属；阶段名称和说明由人切换，不按当前等级自动跳转。

界面有四页：

| 页 | 内容 |
|---|---|
| 概览 | 标题、作者、链接、简介、职业、升华、阶段列表（行首拖拽手柄可上下排序） |
| 天赋 | 官方天赋树，点选、武器组（Q 共用 / W 武器1 / E 武器2，武器大师多一个 R 武器3）、搜索、点数（共用 / 武器组 I / II / III 各自独立计数，第三组仅武器大师），已激活天赋的效果词缀合并列表，「复制至阶段」把当前阶段天赋覆盖到其他阶段 |
| 技能 | 主动技能或精神技能，以及最多 5 个后继槽位。添加时按武器类型和等阶挑选，槽位上显示罗马等阶，名称按当前简体或繁体显示；升华主技能的后继槽位可放主技能石或辅助宝石，普通主技能只放辅助宝石；左侧技能组可上下拖拽调整顺序，右侧后继槽位之间可左右拖拽调整顺序 |
| 装备 | 按角色装备栏点选槽位，填写传奇名称和补充文字；武器大师多出武器 III 与副手 III；右侧药剂与三枚饰品只作占位，不可选中 |

不做伤害计算。界面文案是中文。天赋节点可在简体、繁体之间切换（默认简体）。程序启动时先显示「关于」模态窗口，列出作者 XePope、QQ群 1031411700、版本 0.1、MCP 地址，以及「复制启动指令」按钮；点「关闭」后才能操作，点击遮罩不会关闭。「复制启动指令」把一段预置文本写入剪贴板，文本含当前 MCP 地址（Web 版为端口段占位符）、以 JSON-RPC over HTTP 直接调用本地服务的说明、7 个域工具与 3 份内置提示词的获取方式、把网页攻略转成 .build 的执行要求，供用户粘贴给本机 Agent 完成协作；「要完成的事」段置于文本末尾，攻略地址留占位提示，由用户填写或随后附上。

草稿写在 `localStorage` 键 `poe2-bd-planner:document`，编辑后约 400ms 保存。保存和打开的文件扩展名是 `.build`。打开与保存按运行环境走不同的文件策略：桌面端用原生对话框拿完整路径，保存写回打开时的路径（没来源路径时弹「另存为」）；网页端拿不到路径，保存走浏览器下载。导出另提供「按阶段导出」：把每个阶段拆成独立的 `.build`（标题、文件名和每条记录都带该阶段的等级区间），桌面端先选输出目录再逐个写入，网页端逐个下载。策略抽象在 `src/model/fileIo.ts`，工厂按 `__TAURI_INTERNALS__` 选实现。

## 2. 文档

内存里的文档就是要写出的 Build。代码直接改这些字段，不另建一套技能或装备结构再映射回去。

```
Build
 ├── name / author / link / description
 ├── ascendancy          升华 id，例如 Monk1
 ├── passives[]          PassiveSkills id，例如 dexterity46
 ├── skills[]            BaseItemTypes id；support_skills
 ├── inventory_slots[]   Inventories id，例如 Weapon1
 └── planner             游戏忽略
      ├── class          职业 id，例如 Monk
      └── stages[]       阶段名称、说明、等级区间
```

职业和升华用同一套 id。职业 id 是天赋树 `classes[].name`：`Monk`、`Witch`、`Warrior`、`Ranger`、`Sorceress`、`Huntress`、`Mercenary`、`Druid`、`Duelist`。升华 id 是职业名加序号，例如 `Monk1` 武圣、`Monk2` 祈求者、`Monk3` 夏乌拉追随者。序号是固定槽位，可以空号：游侠没有 `Ranger2`，追猎者是 `Ranger3`。还没选升华时，职业 id 记在 `planner.class`。界面中文随语言切换采用对应地区的官方译名（简体国服、繁体国际服繁中），由 GGPK 抽取到 `src/generated/labels.json`，`src/data/labels.ts` 只负责查表，存档里不写中文名。

第三武器组是决斗者·武器大师（`Duelist1`，Master at Arms）的专属机制：天赋页解锁「武器3」涂色模式（快捷键 R、紫色），点出的节点写 `weapon_set: 3`；装备页解锁武器 III 与副手 III 两个槽。其余职业或升华不显示这组入口，但文件里已有的 `weapon_set: 3` 会原样读写。这组判断统一在 `src/model/slots.ts` 的 `canUseThirdWeaponSet`。

`level_interval` 写在每一条天赋、技能、辅助宝石和物品槽上，取值是 `[最低等级, 最高等级]`，或一个等级（从该等级到 100）。省略表示不限等级。游戏按角色当前等级过滤显示：区间外的记录不显示。`[1,100]` 与 `[0,100]` 都能正常读取。辅助宝石的可见性跟随所属技能，不单独带区间。

新建文档默认三个阶段：开荒 `[1, 20]`、过渡 `[21, 60]`、终局成型 `[61, 100]`。同一个 id 允许出现在多个阶段，写入时不对跨阶段复用的天赋或技能做拦截。

规划器扩展字段挂在记录上：天赋、技能和物品槽的 `planner_stage_id`（阶段归属，见下），以及技能和辅助宝石的 `gem_level`（1 级省略），游戏都不读。旧文件里的 `gem_level` 会原样读回写出，界面不再编辑或显示它；槽位上的角标是按宝石 id 从目录查到的切割等阶，写成 I、III、VIII 这样的罗马数字，没有等阶的宝石不显示角标。

游戏不把升华技能后继槽位里的主动石当成辅助识别。导出时原技能组原样保留，再为其中每个主动石追加一条独立技能组，带上该技能组全部辅助宝石（复制，不拆分），并写 `planner_linked_from` 指向来源技能 id；游戏忽略这个字段，本工具重开文件时据此丢弃派生组，原技能组的串联关系完整保留。多个主动石生成多条派生组，辅助宝石的 `gem_level` 随复制写出。

`inventory_slots` 的 `slot_x`、`slot_y` 是官方字段（默认 0，用于多武器组或特殊槽位）。`unique_name` 存英文 UniqueName（Words 表，如 `Kalandra's Touch`），`additional_text` 支持 markup 富文本（`<red>{...}`、`<b>{...}`、`<silver>{...}` 等）。官方标注的 meta gems（元宝石）暂不支持，技能编辑器排除。

`planner` 只放没有官方落点的内容：职业 id、阶段 id、名称、说明和该阶段的 `level_interval`。

物品槽只写 Build 本身的字段。纸娃娃按角色栏摆：外侧小槽是另一套武器（`Weapon2`、`Offhand2`），内侧大槽是当前武器组（`Weapon1`、`Offhand1`）；决斗者·武器大师（`Duelist1`）在武器 II、副手 II 正下方各多一个同等大小的武器 III / 副手 III，写入 `Weapon3`、`Offhand3`，其余职业或升华不显示，写下的文字仍留在文件里。中间自上而下是 `Helm1`、`BodyArmour1`、`Belt1`。左侧是 `Ring1` 和 `Gloves1`，右侧是 `Amulet1`、`Ring2` 和 `Boots1`。女猎手的仪祭师（`Huntress3`）在护符另一侧多一枚戒指，写入 `Ring3`；职业或升华不是这一对时，这个槽不显示，已经写下的文字仍留在文件里。底部左侧药剂是 `Flask1`。每个能写入的槽有 `unique_name`（传奇名称）和 `additional_text`（补充文字）。右侧药剂和三枚护符饰品出现在角色栏上，但 `BuildPlannerInventories` 里没有它们的 id，改为纯占位：画出来对照角色栏，不可选中、不可激活，也不写入文件。

天赋树上的武器组写入 `passives[].weapon_set`，取 1、2 或 3；不写表示不属于任何武器组，即所有武器组共用。武器组 3 只在决斗者·武器大师下开放（R 键、紫色），其他职业读到 3 也原样读写。升华节点不写武器组，也不计入武器组点数。界面顶部点数区把普通天赋点按归属独立计数并分别显示：共用（未分组）、武器组 I 独占、武器组 II 独占、武器组 III 独占（仅武器大师显示）；`被动` 总数是四者相加（= 实际消耗的普通天赋点）。

宝石 id 用客户端 `BaseItemTypes.Id` 原文，不做单复数规范化：`Metadata/Items/Gem/`（559 条）、`Metadata/Items/Gems/`（510 条）和 `Metadata/items/Gems/`（2 条）都真实存在于游戏数据里，游戏按原文识别。

阶段归属靠每条天赋、技能、物品槽上的 `planner_stage_id`，与 `level_interval` 无关：等级区间只决定游戏里哪个等级显示这条记录，阶段标记决定规划器里它属于哪一阶段。因此区间相同的阶段也各管各的记录，切换阶段后技能、装备、天赋各自独立；同一个 id 可以在多个阶段各存一份。

新增阶段沿用最后一个阶段的区间，复制阶段克隆源阶段的记录并改为副本标记；这些操作都在状态更新内部完成，连续增删不会因状态被冻结而失效。删除阶段只删属于它的记录。改阶段的等级区间只改区间值，不搬运记录。阶段列表可拖拽排序，只改变阶段顺序，不改动各阶段归属的记录。导入没有阶段标记的旧文件时，按记录的 `level_interval` 匹配阶段；匹配不到的归到第一个阶段。导出保留标记，重新打开时归属不变。

天赋页右侧信息区有两个 card：默认「天赋效果」列出当前阶段所有已点亮节点（含升华）的效果词缀，把归一化后相同的词缀合并，数值相加，无数值的词缀去重；鼠标悬停显示提供该词缀的节点。「要点 / 核心」card 保留要点与核心节点列表，可定位或取消。词缀按职业与升华覆盖后的原文统计。每条词缀的英文原文与译文按同一条 stat 配对，合并时以英文模板分组，组内英文和译文各自累加自己的数值、再各自套回本语言的模板；译文数值顺序与英文不同也不会错位，译文结构不一致时退回英文。合并只影响列表呈现，不改动 `.build` 里的天赋记录。

天赋页的「复制至阶段」把当前阶段的天赋分配和顺序标签覆盖到勾选的其他阶段，一次提交完成。目标阶段的天赋和贴纸被替换，技能、装备、阶段名称与等级区间不变。复制时按目标阶段重写 `planner_stage_id` 与 `level_interval`，保留武器组和备注，丢弃导入合并产生的 shared 元数据；贴纸生成新 id，避免跨阶段共用同一条标签。

游戏对同一个天赋 id 的多条记录只认第一条，跨阶段共用的天赋在后续阶段会缺失；即使两阶段用了不同武器组，游戏也不会因此把它们当成两条。导出时按 **id** 把共用天赋合并为一条记录：`level_interval` 覆盖这些阶段，`planner_shared_stages` 记下来源阶段，`planner_shared_weapon_sets` 记下各阶段原本的武器组。导入时按这些字段展开回每阶段一条并还原各自区间与武器组，重新打开后仍可独立编辑。合并只作用于天赋记录。另一种导出方式「按阶段导出」不合并：每个阶段生成独立文件，文件中所有记录都不写 `level_interval`（不限等级，任意等级在游戏里都能看到该阶段全部内容），标题和 `planner.stages` 保留原阶段等级范围；MCP 侧 `build.export` 传 `mode: "stage"` 走同一份 `serializeStageBuilds`，可带 `dir` 写目录，缺省触发多文件下载。

下面是开荒阶段会写出的形状：

```jsonc
{
  "name": "电球女巫",
  "author": "何",
  "ascendancy": "Witch1",
  "passives": [
    { "id": "strength89", "planner_stage_id": "levelling-1-20", "level_interval": [1, 20], "weapon_set": 1 }
  ],
  "skills": [
    {
      "id": "Metadata/Items/Gems/SkillGemEarthquake",
      "planner_stage_id": "levelling-1-20",
      "level_interval": [1, 20],
      "gem_level": 20,
      "support_skills": [
        { "id": "Metadata/Items/Gems/SupportGemFastForward", "gem_level": 20 }
      ]
    }
  ],
  "inventory_slots": [
    {
      "inventory_id": "Weapon1",
      "planner_stage_id": "levelling-1-20",
      "level_interval": [1, 20],
      "unique_name": "某法杖",
      "additional_text": "开荒用法杖"
    }
  ],
  "planner": {
    "class": "Witch",
    "stages": [
      { "id": "levelling-1-20", "name": "开荒", "notes": "前期用 X 技能", "level_interval": [1, 20] }
    ]
  }
}
```

空的可选字段不写出。没填文本的物品槽不出现在文件里。

## 3. 天赋树

渲染使用 `@poe2-toolkit/tree-core` 和 `@poe2-toolkit/tree-react`。库里的节点是数字 `skill`。文档里的 id 是 `dexterity46` 这种 PassiveSkills 字符串。换算只发生在 `src/model/treeEdit.ts`：画布读的时候把当前阶段的 `passives` 换成数字，点选结果写回 `passives`。

升华传给库的是英文名，例如 `Martial Artist`。这个名字由 `Monk1` 在天赋树的 `ascendancies` 里查出来。

天赋树由 `npm run extract` 从本机 GGPK 重建，不依赖外部仓库。产出与 GGG 官方导出兼容的结构，经 `normalizeGggTree` 规范化。连线的弧心在提取阶段写入数据：带 orbit 的边按 `.psg` 的符号决定弯向，同组同 orbit 的相邻节点沿该 orbit 走短弧，其余画直线；屏幕与导出都直接用这份几何，不再按几何猜弯向，避免弧线反向和交叉。`.psg` 的二进制格式、坐标公式和 dat/CSD 语义映射见 [DATA-EXTRACTION.md](DATA-EXTRACTION.md#4-天赋树psg-格式与语义拼装)。

中心立绘和金环由本机客户端资源重建为本地图片，资源定位与拼图方式见 [DATA-EXTRACTION.md](DATA-EXTRACTION.md#5-中文宝石图标与立绘)。节点图标是从客户端提取的本地图片；还没有时节点是圆点。专精底板图案从客户端提取到图标缓存，节点带 `activeEffectImage`，由 tree-core 生成点亮标记；屏幕和导出共用同一段绘制，点亮态与未点亮态按透明度区分。节点中文来自静态缓存里的简体或繁体表。没有译文的名称和描述保持官方英文。

同一个节点在当前职业或升华下可能显示另一套名称、词缀和图标：数据从 GGPK 的覆盖表写入 `overridePairs`，覆盖目标作为不绘制的展示节点随树一起提取；tree-core 按当前职业 / 升华换图标，搜索、提示与效果统计用同一份覆盖后的名称与词缀。节点位置、分配记录和 `.build` 不受影响。

换阶段、职业或升华时重新取景。点节点不移动画面。

## 4. 数据

页面启动时只读 `src/generated/game-cache.json`。角色、天赋树、节点中文和宝石目录都在这份缓存里。图标从 `data/icons` 读取。

发布时执行 `npm run build`。它先重做下面的数据，再把页面打到 `dist/`。命令用法与断点续跑见 [meta.md](meta.md)，脚本职责、探测方法和版本更新流程见 [DATA-EXTRACTION.md](DATA-EXTRACTION.md)：

1. 本机客户端的 GGPK 重建天赋树，写入 `data/passive-tree.json`（见第 3 节）。
2. 从国际服客户端抽出天赋繁体、从国服客户端抽出天赋简体。
3. 本机客户端抽出技能宝石目录，写入 `data/gems.json`。
4. 规范化后写入 `src/generated/game-cache.json`。
5. 天赋和宝石图标、专精底板、中心立绘和金环都从本机客户端提取到 `data/icons`。

技能宝石由 `npm run gems` 从本机客户端写出 `data/gems.json`。id 是 `BaseItemTypes.Id`，和 `.build` 里的 `skills[].id` 相同。简体名称来自国服 `simplified chinese`、繁体名称来自国际服 `traditional chinese` 的 `BaseItemTypes.Name`，缺译文时退回英文。切割分类和等阶来自 `SkillGems` 的 `CraftingTypes`、`CraftingLevel`，分类名来自 `SkillCraftingData`。图标路径是 `BaseItemTypes.ItemVisualIdentity` 指向的 `ItemVisualIdentity.DDSFile`，由 `npm run icons` 解码成 PNG。还没生成这份目录时，概览会提示宝石名称还不完整。

技能编辑区右侧把主技能和最多 5 个后继槽位横向排成圆形槽位，样式沿用天赋页的圆形节点：未选中是暗色边框，填入后按宝石颜色描边，带罗马等阶角标。点击槽位添加或更换宝石，右上角 ✕ 移除；没有单独的主技能、辅助宝石表单。后继槽位默认只列辅助宝石；主技能 id 含 `SkillGemAscendancy` 时视为升华技能，后继槽位同时列出主技能石和辅助宝石，供命令其他技能使用，空位标签改为「链接 N」，弹窗标题改为「技能或辅助宝石」。宝石选择弹窗里每颗宝石也带同一份图标，搜索框聚焦时自动切到「所有宝石」分类，搜索匹配两类宝石。左侧技能组可拖拽排序，把一项拖到另一项上即移动到该位置；行首是拖拽手柄，不再用绿点表示。只重排当前阶段可见的技能，其他阶段的记录和选中项下标同步更新。右侧后继槽位之间可左右拖拽换序，宝石携带的 `gem_level` 一起移动；主技能槽和空槽位不可拖拽，也不参与排序。

## 5. 桌面程序

`npm run build:exe` 用 Tauri 打出一个 Windows 裸 exe。`dist/` 整体编进二进制，运行时只读嵌入的前端资源、缓存和图标，不需要附带 `icons/` 或其他外部文件；运行系统需要 WebView2。构建只做类型检查、Vite 打包和 Rust 编译，不重跑数据管线；每次构建前清空 `dist/`，避免旧资源混进产物，详见 [meta.md](meta.md#桌面-exe)。更新游戏数据仍走 `npm run build`。

图标源文件是 `src-tauri/icons/icon.svg`，导出多尺寸 PNG 和 `icon.ico`，同时用于窗口和 exe 文件图标。窗口标题、尺寸与图标配置在 `src-tauri/tauri.conf.json`。

Rust 依赖库把编译机的绝对路径写进 panic 文本，`strip` 去不掉这些字符串常量。`.cargo/config.toml` 用 `--remap-path-prefix` 在编译期把本机用户目录替换成占位符，产物里没有本机源码路径。PE 资源的 `CompanyName` 由 `src-tauri/tauri.conf.json` 的 `bundle.publisher` 指定为 `XePope`。`identifier` 为 `com.xepope.poe2-bd-planner`，WebView 数据目录按此标识隔离，旧标识下的草稿不沿用。



## 6. 多文档与 MCP 服务

页面可同时打开多份 BD，顶栏标签切换。`localStorage` 的 `poe2-bd-planner:registry` 保存 `{activeId, builds:[{id,doc,sourcePath,dirty,revision}]}`；旧的单草稿键 `poe2-bd-planner:document` 首次运行时迁移为首个标签。容器只是内存与草稿层，每份文档保存时各自调用 `serializeBuild()`，产出仍是标准的单份 `.build`，官方工具可直接打开。同一路径重复打开会复用已有标签，避免两个标签写同一文件；复用时以新文件内容整体替换该标签的文档并同步界面状态与版本号，不因标签已激活而跳过同步。

桌面版内嵌本机 MCP 服务：Rust 只绑 `127.0.0.1`，从端口段首开始取第一个可用端口（默认 17832–17842，可用 `MCP_PORT_START` / `MCP_PORT_END` 覆盖），端口显示在关于窗口，Web 版不启用。协议是 JSON-RPC over Streamable HTTP，提供 `tools/list`、`tools/call`、`prompts/list`、`prompts/get`。工具按域登记，固定七个：`build`、`info`、`stage`、`passive`、`skill`、`equipment`、`catalog`，域内用 `action` 选择操作；AI 不能注册新工具。Agent 不必按 MCP 客户端方式配置连接，可直接用 HTTP POST 发 JSON-RPC 请求调用；关于窗口的「复制启动指令」按钮把含实际端口的完整调用说明复制到剪贴板，便于粘贴给任意本机 Agent。

所有工具请求与响应走统一包装：请求含 `action`、`build_id`（缺省当前激活）、`expected_revision`（乐观锁）、`confirm`（破坏性操作）、`dry_run`（预演）、`args`；响应含 `ok`、`code`、`data`、`warnings`、`error{code,message,field,hint}`、`state{active_build_id,build_id,revision,dirty}`。

UI 与 MCP 是同一批编辑动作的两个表面，遵循 [One Action, Multiple Surfaces](One%20Action,%20Multiple%20Surfaces.md)：动作只定义一次，校验、业务逻辑与提交收口各有唯一出处，界面与服务只做参数映射。具体分层：文档变更只在 `document.ts` 与 `treeEdit.ts` 的纯函数里；前置校验只在 `guards.ts`（含升华技能后继槽位允许技能石的 `supportGemRole`）；提交收口只在 `store/buildStore.ts` 的 `commitEdit`，统一处理同步文档、标记 dirty、递增 revision 和按需落盘。UI 的 `editing` 与 MCP 的 `applyToBuild` 都走这条收口；校验失败时回调返回 false 中止提交，dirty 与 revision 都不变，避免失败操作污染乐观锁。激活文档由 DraftSaver 延时落盘，非激活文档提交时立即写 registry——这是两个表面在持久化时机上的唯一差别。

天赋对外只用字符串 passive id；宝石 id 必须通过 `catalog` 查询得到，不允许凭记忆生成。

三份内置提示词通过 `prompts/get` 暴露：`build-format-guide`（官方字段与阶段模型）、`tool-usage-guide`（工具参数与错误码）、`web-to-build-workflow`（网页攻略转 BD 的原则与流程）。转化提示词固化的原则：正文不全或信息在图片里时必须标注「需人工补」、不得猜 id；俗称繁简等阶后缀先用网页对照表归一再查 catalog，简繁名两侧都要试；攻略给出国际服/国服两张技能表时逐行对齐、交叉印证，只取一组不算完成；查不到或多候选时返回候选让用户选，gem id 与升华编码按 catalog 原文写入；技能登记顺序以表格行列为准——每行一个技能组、列为辅助，自上而下、自左而右即投入优先级，数组顺序就是 UI 顺序，禁止重排，表格显式数字写进 support 的 additional_text，Ⅰ/Ⅱ/Ⅲ 等阶选对应独立 gem id，二选一宝石做出选择并备注；按攻略的章节与等级节点划阶段并把过图思路写进 stage.notes，技能用各章自己的链接表、总体表用于终局，表格里无 gem 对应的行（如普攻）写进 notes 说明需手动补；武器/盾牌更新节点与词条要求按等级区间写进 equipment 槽位，只有传奇物品才填 unique_name；落盘后回读校验阶段、技能顺序、辅助顺序、装备是否完整。工具调用经 Tauri 事件转发前端，编辑逻辑仍只存在于 `document.ts` 与 `treeEdit.ts`。文件读写由 Rust command 承担并限定 `.build` 后缀。

天赋树可导出 PNG：UI 在天赋页提供「导出已分配图」「导出整树图」，MCP 提供 `passive.export_image`。渲染器在 `src/model/treeImage.ts`，用 2D canvas 独立于 TreeView 的 WebGL 画布，因此后台调用也能生成；`allocated` 范围只框已分配节点与中心头像，默认 1600×1000；`full` 框主树，默认 5200×3400——整树五千多个节点，低分辨率下图标只有几像素、连线小于 1px。出图场景按 `weapon_set` 标记节点与连线：已分配节点的外框、组内激活连线的芯按武器组着色（组 I 红、组 II 绿、组 III 紫），未在组内的节点与跨组连线保持金色，与屏幕显示一致。主树连线在屏幕与导出都走 `railArt`：底层 canvas 与导出画布共用同一段绘制，三层（铜底轨、黑缝、亮芯）各有独立线宽下限，低缩放下仍保留双轨层次。升华盘连线例外——它搬到中枢后必须压在 WebGL 的中心立绘之上、节点之下，因此由 TreeView 自己的图层绘制（补丁见 `scripts/patch-tree-react.mjs`），配色与 `railArt` 对齐。

## 7. 技术与目录

Vite、React 19、TypeScript、Zustand 和 immer。纯静态页面，运行时不请求天赋数据。

```
poe2-bd-planner/
├── docs/
│   ├── DESIGN.md
│   ├── BUILD_FORMAT.md
│   └── meta.md
├── scripts/                 发布打包，以及提取、语言、宝石目录、缓存、图标、中心立绘
├── data/                    天赋树原文、语言表、图标
├── src/
│   ├── model/
│   │   ├── document.ts      Build 与 planner，阶段过滤、导入导出
│   │   ├── treeEdit.ts      天赋树数字坐标与点选
│   │   ├── officialBuild.ts 打开（解析）与下载 .build
│   │   ├── fileIo.ts        打开/保存的文件策略（web 下载、桌面写回）
│   │   ├── buildRegistry.ts 多文档容器与旧草稿迁移
│   │   ├── guards.ts        MCP 统一校验与错误码
│   │   ├── treeImage.ts     天赋图 2D canvas 渲染
│   │   └── slots.ts         装备槽布局与 Inventories id
│   ├── mcp/
│   │   ├── toolRegistry.ts  七域 action 分发与 envelope
│   │   └── bridge.ts        Tauri 事件桥接
│   ├── store/buildStore.ts  多文档编辑状态
│   ├── data/                缓存读取、简繁双语、图标、目录、查询
│   ├── components/
│   │   ├── layout/
│   │   ├── overview/
│   │   ├── tree/
│   │   ├── skills/
│   │   └── equipment/
│   └── generated/
│       └── game-cache.json
├── src-tauri/src/
│   ├── lib.rs               Tauri 入口、MCP 服务
│   └── mcp.rs               MCP HTTP 协议、端口段、文件 command
├── src-tauri/                桌面 exe：Tauri 配置、应用图标
└── ...
```

类型定义在 `src/model/document.ts`。阶段列表、当前阶段的过滤和技能、装备的增删都在这个文件里完成。
