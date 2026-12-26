# PoE2 `.build` 文件格式

游戏 Build Planner 的文件格式。字段依据两份游戏可读的 `.build` 文件、开源实现 Srlimao/Poe2Builder 的 `buildSerializer.js` 与 poe.ninja 导出工具交叉核对。GGG 官方 Developer Docs 未公开完整的 Build JSON schema，格式标注为 "Version 1 (Experimental)"，字段可能随补丁变动。

## 1. 顶层字段

```jsonc
{
  "name": "string",          // 必填，游戏列表里显示的名字
  "author": "string",        // 可选
  "link": "string",          // 可选
  "description": "string",   // 可选
  "ascendancy": "string",    // 可选，升华内部 id，如 "Monk1" / "Witch1"（见第 5 节）
  "passives": [],            // 可选，天赋点数组
  "skills": [],              // 可选，技能/辅助宝石数组
  "inventory_slots": []      // 可选，装备槽备注数组
}
```

游戏读取的字段都在顶层，没有 `stages` 包裹层。规划器导出的文件额外带一个 `planner` 字段保存职业和阶段名称，游戏忽略这个字段。多阶段由各条目上的 `level_interval` 表达（见第 6 节）。

## 2. `passives`（天赋点）

```jsonc
"passives": [
  "dexterity46",                              // 最简形式：纯字符串 id
  { "id": "area_attacks58" },                 // 对象形式
  {
    "id": "AscendancyMonk1Notable7",          // 升华节点
    "level_interval": [1, 20],                // 可选，等级区间（多阶段用，见第 6 节）
    "weapon_set": 1,                          // 可选，武器组 1 或 2
    "additional_text": "可选提示文字"          // 可选，悬停显示
  }
]
```

### id 命名规则

字符串 id，不是数字 hash，不是技能名。来源是客户端 `PassiveSkills` 表的 id 和官方天赋树导出的节点名称：

- 属性：`dexterity46`、`intelligence68`、`attributes24`
- 攻击：`attack8`、`area_attacks58`、`attack_speed25`
- 防御：`evasion26`、`evasion_and_energy_shield33`
- 升华：`AscendancyMonk1Notable7`、`AscendancyMonk1Start`、`AscendancyMonk1Small7`
- 珠宝槽：`jewel_slot1979`

命名里的下划线后缀（`dexterity12_`、`attack41__`）是数据里真实存在的重名区分，原样保留。

### `weapon_set`

取 1、2 或 3，不写表示不属于任何武器组。升华节点不写武器组。武器组 3 是决斗者的武器大师升华（第三武器组）专属；其他职业或升华的文件里不会出现 3，工具读到 3 也会原样读写。

## 3. `skills`（技能 + 辅助宝石）

```jsonc
"skills": [
  {
    "id": "Metadata/Items/Gems/SkillGemShockwaveTotem",   // 主动技能
    "level_interval": [1, 20],                             // 可选
    "additional_text": "可选提示",                          // 可选
    "support_skills": [                                    // 可选，辅助宝石
      "Metadata/Items/Gems/SupportGemPersistenceTwo",      // 最简：字符串
      { "id": "Metadata/Items/Gem/SupportGemUhtredsConstellation" }  // 对象形式
    ]
  }
]
```

### gem id 格式

完整 Metadata 路径，不是短名。客户端 `BaseItemTypes.Id` 里存在三种目录形式：`Metadata/Items/Gem/...`（559 条）、`Metadata/Items/Gems/...`（510 条）、`Metadata/items/Gems/...`（2 条，小写 items）。游戏按原文识别，不规范化成统一形式。主动技能前缀 `SkillGem`，辅助前缀 `SupportGem`。辅助宝石的 `Two`/`Three` 后缀（如 `SupportGemMartialTempoTwo`）表示辅助宝石等级分层。少数辅助 id 以 `Support` 开头但不含 `SupportGem`（`SupportOlrothsConviction`、`SupportEnervation`），规划器按末段 `Support` 前缀识别。

**升华技能串联主动石**：游戏不识别 `support_skills` 里的主动石。规划器导出时保留原技能组，并为每个主动石追加一条技能组，带上原组全部辅助石，附 `planner_linked_from`（来源技能 id）字段。游戏忽略该字段；规划器重开文件时丢弃带此字段的记录，原始技能组不受影响。

## 4. `inventory_slots`（装备槽备注）

```jsonc
"inventory_slots": [
  {
    "inventory_id": "Weapon1",       // 槽位 id
    "slot_x": 0,                     // 可选，默认 0
    "slot_y": 0,                     // 可选，默认 0
    "level_interval": [1, 20],       // 可选
    "unique_name": "Headhunter",     // 可选，传奇物品的 UniqueName
    "additional_text": "谐律法杖\n最大生命"   // 可选，备注，\n 换行，支持 markup
  }
]
```

标准 10 槽：

| inventory_id | 槽位 |
|---|---|
| `Helm1` | 头部 |
| `Amulet1` | 护符 |
| `Weapon1` | 主手 |
| `BodyArmour1` | 身体 |
| `Offhand1` | 副手/盾 |
| `Gloves1` | 手套 |
| `Ring1` | 戒指左 |
| `Ring2` | 戒指右 |
| `Belt1` | 腰带 |
| `Boots1` | 靴子 |

`charms` 等槽位不在 `BuildPlannerInventories` 里，不写入文件。

## 5. `ascendancy` 编码

格式 `{ClassName}{序号}`。序号是职业内升华分支的固定槽位，可取空号；取自天赋树数据的 `classes[].ascendancies[].internalId`。文件只在顶层写一个 `ascendancy` 值。

职业名与升华名随界面语言切换，两套译名都由 `npm run locale` 从客户端 GGPK 抽取：简体取国服 `data/balance/simplified chinese/{characters,ascendancy}.datc64`，繁体取国际服 `data/balance/traditional chinese/{characters,ascendancy}.datc64`，再经 `npm run cache` 写入 `src/generated/labels.json`。两者是独立译名，不是字形转换——例如 Master at Arms 简体「武器大师」、繁体「萬兵之主」。下表以简体列出，繁体对照见生成文件。存档只写英文 id / 英文名，不写中文。

| 职业 | 编码 | 升华 |
|---|---|---|
| 行者 Monk | `Monk1` | Martial Artist 武圣 |
| 行者 Monk | `Monk2` | Invoker 祈求者 |
| 行者 Monk | `Monk3` | Acolyte of Chayula 夏乌拉追随者 |
| 女巫 Witch | `Witch1` | Infernalist 驱炎使 |
| 女巫 Witch | `Witch2` | Blood Mage 命源法师 |
| 女巫 Witch | `Witch3` | Lich 巫妖 |
| 女巫 Witch | `Witch3b` | Abyssal Lich 深渊巫妖 |
| 游侠 Ranger | `Ranger1` | Deadeye 锐眼 |
| 游侠 Ranger | `Ranger3` | Pathfinder 追猎者（`Ranger2` 为空号） |
| 战士 Warrior | `Warrior1` | Titan 泰坦 |
| 战士 Warrior | `Warrior2` | Warbringer 战争使者 |
| 战士 Warrior | `Warrior3` | Smith of Kitava 奇塔弗匠师 |
| 魔巫 Sorceress | `Sorceress1` | Stormweaver 风暴编织者 |
| 魔巫 Sorceress | `Sorceress2` | Chronomancer 塑时术师 |
| 魔巫 Sorceress | `Sorceress3` | Disciple of Varashta 瓦拉煞的门徒 |
| 女猎手 Huntress | `Huntress1` | Amazon 亚马逊 |
| 女猎手 Huntress | `Huntress2` | Spirit Walker 灵魂行者 |
| 女猎手 Huntress | `Huntress3` | Ritualist 仪祭师 |
| 佣兵 Mercenary | `Mercenary1` | Tactician 战术家 |
| 佣兵 Mercenary | `Mercenary2` | Witchhunter 猎巫人 |
| 佣兵 Mercenary | `Mercenary3` | Gemling Legionnaire 古灵使徒斗士 |
| 决斗者 Duelist | `Duelist1` | Master at Arms 武器大师（第三武器组） |
| 决斗者 Duelist | `Duelist2` | Knight 骑士 |
| 暗影 Shadow | `Shadow1` | Assassin 刺客 |
| 暗影 Shadow | `Shadow2` | Infiltrator 潜行者 |
| 德鲁伊 Druid | `Druid1` | Oracle 神谕者 |
| 德鲁伊 Druid | `Druid2` | Shaman 萨满 |

## 6. 多阶段与等级区间

官方没有 stage 对象。多阶段 = 同一份 build 里，每条天赋、技能、辅助宝石、装备槽各带一个 `level_interval`：

```jsonc
{
  "passives": [
    { "id": "dexterity46", "level_interval": [1, 20] },
    { "id": "attack8", "level_interval": [21, 60] }
  ],
  "skills": [
    { "id": "Metadata/Items/Gems/SkillGemSpark", "level_interval": [1, 20] }
  ],
  "inventory_slots": [
    { "inventory_id": "Weapon1", "level_interval": [1, 20], "additional_text": "..." }
  ]
}
```

`level_interval` 取值是 `[最低等级, 最高等级]`，也接受单个数字（从该等级到 100）。省略表示不限等级。

游戏按角色当前等级过滤显示：区间外的记录不显示。实测 `[1,100]` 与 `[0,100]` 都可正常读取，区间下限从 1 起不会导致文件读不出。阶段名称和说明由规划器写在 `planner.stages` 里，游戏不使用。

游戏对同一天赋 id 的多条记录只认第一条，因此规划器把跨阶段共用、但 id 相同的天赋合并为一条，`level_interval` 覆盖这些阶段。`planner_shared_stages` 记录来源阶段 id，`planner_shared_weapon_sets` 记录各阶段原本的武器组（`{ "阶段 id": 1 | 2 }`）；两者都是规划器扩展字段，游戏忽略，只在本工具重新打开时用来还原每阶段各自的记录。

### 按阶段导出

除了上面这种合并成一份 `.build` 的导出方式，规划器还支持按阶段拆成 N 份单阶段文件：

- 每个文件都是完整的 `.build`，标题和文件名形如 `<BD 标题> - <阶段名> Lv<下限>-<上限>`，同名阶段自动追加序号避免覆盖。
- 文件只包含该阶段可见的天赋、技能和装备槽；每条天赋、技能、辅助宝石和装备槽都不写 `level_interval`（省略即不限等级），不做跨阶段合并，也不写 `planner_shared_stages`。
- 游戏内按角色当前等级过滤显示；由于记录不带等级区间，任意等级打开该阶段文件都能看到这一阶段的全部内容。
- `planner.stages` 只保留该阶段并保留其原始等级区间（用于标题和重新打开时辨认阶段），游戏忽略这个字段。

## 7. 最小可用示例

```json
{
  "name": "Lightning Sorceress Starter",
  "author": "Player",
  "ascendancy": "Witch1"
}
```

`ascendancy` 用第 5 节的序号编码，不写中文名或分支全名。

---

*游戏数据 © Grinding Gear Games。*
