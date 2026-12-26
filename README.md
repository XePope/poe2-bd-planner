# PoE2 BD 规划器

给《流放之路 2》玩家用的本地 BD 规划工具。一份 `.build` 文件覆盖从开荒到成型的完整路线：天赋、技能、装备按阶段归属，简繁双语，数据和图标全部来自本机游戏客户端，不依赖外部数据仓库。

提供网页版与 Windows 桌面版（Tauri，单文件 exe），两者共用同一套界面和数据。

## 核心功能

| 页面 / 能力 | 说明 |
|---|---|
| 概览 | 标题、作者、链接、简介、职业与升华；阶段列表可拖拽排序、增删和复制 |
| 天赋 | 官方天赋树点选、搜索、简繁切换；武器组 Q 共用 / W 武器 I / E 武器 II（武器大师另有 R 武器 III），各组点数独立计数；右侧自动合并已点亮节点的天赋效果词缀，支持「复制至阶段」 |
| 技能 | 主动 / 精神技能与最多 5 个后继槽位，按武器类型和切割等阶挑选；技能组与后继槽位均可拖拽排序；升华主技能后继槽位支持串联主动石 |
| 装备 | 角色纸娃娃点选槽位，填写传奇名称与补充文字；武器大师解锁武器 III / 副手 III，仪祭师多一枚戒指 |
| 导入导出 | 与游戏官方 Build Planner 的 `.build` 格式兼容；支持按阶段拆分导出为多个独立 `.build`；网页端走下载，桌面端可直接写回原文件 |
| 本机 MCP 服务 | 桌面版内嵌 JSON-RPC over HTTP 的 MCP 服务（仅监听 `127.0.0.1`），提供 `build`、`info`、`stage`、`passive`、`skill`、`equipment`、`catalog` 七个域的工具，便于本机 AI Agent 把网页攻略直接转成 `.build` |

```mermaid
flowchart LR
  A[本机国际服 / 国服 GGPK] --> B[数据提取管线]
  B --> C[静态缓存与本地图标]
  C --> D[网页版 / 桌面 exe]
  E[官方 .build 文件] <--> D
  D --> F[本机 MCP 服务]
  F --> G[AI Agent]
```

## 快速开始

### 网页版

```bash
npm install
npm run dev
```

浏览器打开 `http://127.0.0.1:5174`。首次使用如果没有数据缓存，先执行 `npm run build` 生成本地数据。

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
