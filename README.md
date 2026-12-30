# PoE2 BD 规划器

给《流放之路 2》玩家用的 BD 规划工具。一份 `.build` 覆盖从开荒到成型的完整路线：开荒前排好天赋，简繁一键切换，宝石按名字搜，装备词缀方向按阶段记；再把攻略链接贴给本机 AI，自动提取成能直接进游戏的文件。

提供网页版与 Windows 桌面版（Tauri，单文件 exe），两者共用同一套界面。

## 功能宣传图

![功能宣传长图](docs/promo/promo.jpg)

排版源文件和截图素材在 `docs/promo/source/`，改完后运行 `npm run promo` 重新生成 PNG 母版与 JPG 展示版。

## 你为什么需要他？

### 把攻略链接和启动指令贴给 AI，自动拆成 BD 直接进游戏

看到一篇网页攻略，不用再对着图片手动点天赋、查宝石 ID。桌面版「关于」窗口里点「复制启动指令」，连同攻略链接一起贴给本机 AI，它自动按章节把天赋、技能和装备生成官方 `.build`，导出后直接导入游戏，开荒快人一步。

### 开荒前就把天赋路线排好，还支持顺序标注、中途换过渡 BD

按剧情章节和等级拆成多个阶段，从 1 级到终局的天赋路线提前点好。给天赋加上顺序标注后，树上按 1、2、3 显示编号，照着一路点下去，开荒时不用对着攻略找下一个该点哪；拖一下侧栏列表就能改顺序。练到一半要换过渡 BD，把某个阶段复制出来改，后面的成型路线不受影响。

### 简体 / 繁体一键切换，技能宝石再也不会不知道叫啥名字

看繁体攻略时一键切到繁体，技能宝石、辅助宝石与天赋节点名称同步变化，再也不用对着两个客户端猜名字对应关系。

### 宝石搜索页：按名字、分类和切割等阶找宝石

加技能或换辅助宝石时打开宝石搜索页，按武器类型、元素分类和切割等阶筛选，直接搜中文名也能定位；已装备的宝石单独列出，选配时不容易漏或重复。

### 装备词缀方向记在格子里，开新 BD 不用来回切窗口

角色纸娃娃按实际槽位排布，把想用的传奇和要堆的词缀方向按阶段写进对应格子。开荒玩新 BD 时照着这张规划看就行，不必一边打图一边切窗口翻攻略。

## 技术底座

```mermaid
flowchart LR
  A[本机国际服 / 国服 GGPK] --> B[数据提取管线]
  B --> C[静态缓存与本地图标]
  C --> D[网页版 / 桌面 exe]
  E[官方 .build 文件] <--> D
  D --> F[本机 MCP 服务]
  F --> G[AI Agent]
```

- **官方格式兼容**：导出的 `.build` 可直接导入游戏；也支持按阶段拆分导出成多个独立 `.build`。
- **本机 MCP 服务**：桌面版内嵌只监听 `127.0.0.1` 的服务，提供 `build`、`info`、`stage`、`passive`、`skill`、`equipment`、`catalog` 七个域的工具，供本机 AI 提取与校验 BD。
- **武器组与槽位**：Q 共用 / W 武器 I / E 武器 II（武器大师另有 R 武器 III），各组点数独立计数；技能组与辅助宝石可拖拽排序，右侧自动合并已点亮节点的天赋效果。

## 快速开始

### 网页版

```bash
npm install
npm run dev
```

浏览器打开 `http://127.0.0.1:5174`。首次使用如果没有数据缓存，先执行 `npm run build` 生成本地数据。

发布到 GitHub Pages：

```bash
npm run publish:pages
```

它会编译网页版，更新 `gh-pages` 分支并推送。线上地址是 `https://xepope.github.io/poe2-bd-planner/`。只想先在本地更新 `gh-pages`、暂不推送时，加上 `-- --no-push`。

### 桌面版

仓库已内置静态数据缓存与图标，可直接编译：

```bash
npm install
npm run build:exe
```

产物在 `src-tauri/target/release/poe2-bd-planner.exe`。

### 从游戏客户端更新最新数据

客户端路径集中在 `scripts/ggpk-path.mjs`（国际服独立客户端 + 国服 WeGame 客户端，`CN_ENABLED` 控制简体抽取开关）。换机器或重装后只改这个文件，然后：

```bash
npm run build            # 全量重建数据并编译页面
npm run build -- --force # 含图标、立绘在内的完整重建
```

中途中断可直接重跑，已完成的步骤会跳过。各步骤独立命令与抽取格式见 [docs/meta.md](docs/meta.md) 和 [docs/DATA-EXTRACTION.md](docs/DATA-EXTRACTION.md)。

## 文件格式

`.build` 就是游戏官方 Build Planner 使用的 JSON，规划器扩展字段挂在记录上或 `planner` 对象里，游戏会忽略这些扩展，因此导出的文件可以直接导入游戏。字段定义与阶段归属规则见 [docs/BUILD_FORMAT.md](docs/BUILD_FORMAT.md)，完整数据模型见 [docs/DESIGN.md](docs/DESIGN.md)。

## 文档

- [DESIGN.md](docs/DESIGN.md) — 产品范围、数据模型、天赋树、多文档与 MCP 服务设计
- [BUILD_FORMAT.md](docs/BUILD_FORMAT.md) — `.build` 字段格式与扩展约定
- [meta.md](docs/meta.md) — 数据维护与打包命令手册
- [DATA-EXTRACTION.md](docs/DATA-EXTRACTION.md) — GGPK 解包、`.psg` 布局与语义映射
- [One Action, Multiple Surfaces.md](docs/One%20Action,%20Multiple%20Surfaces.md) — 人类界面与智能体接口共用业务逻辑的设计说明

## 交流

作者：XePope · QQ 群：1031411700
