export interface EquipmentSlot {
  id: string
  label: string
  /**
   * Inventories 表的 id，并且出现在 BuildPlannerInventories 里。
   * 空字符串表示画面上有这个位置，但 Build Planner 的物品栏表里没有对应 id，填写不写入文件。
   */
  inventoryId: string
  /** 纸娃娃上的定位类名。 */
  place: string
  /** 只有这个职业和升华同时选中时才画出来。 */
  when?: { className: string; ascendancy: string }
  /** 纯占位：画在角色栏上对照用，不可选中、不可激活，也不写入文件。 */
  placeholder?: boolean
}

/**
 * 第三武器组只在决斗者（Duelist）的武器大师（Master at Arms，internalId Duelist1）升华下开放；
 * 天赋页涂色与装备槽共用这一处判断。ID 来自 GGPK 抽取，与 game-cache 的对齐由 slots.test.ts 校验。
 */
export const THIRD_SET_WHEN = { className: 'Duelist', ascendancy: 'Duelist1' } as const

/** 当前文档是否解锁第三武器组（决斗者 + 武器大师）。 */
export function canUseThirdWeaponSet(doc: { ascendancy?: string; planner: { class: string } }): boolean {
  return doc.planner.class === THIRD_SET_WHEN.className && doc.ascendancy === THIRD_SET_WHEN.ascendancy
}

/**
 * 位置对照游戏角色栏：外侧小槽是另一套武器，内侧大槽是当前武器组。
 * 能写入文件的 id 来自国服 BuildPlannerInventories。
 * 右侧药剂和三枚饰品在那张表里没有 id。
 */
export const EQUIPMENT_SLOTS: EquipmentSlot[] = [
  { id: 'weapon2', label: '武器 II', inventoryId: 'Weapon2', place: 'weapon-idle' },
  { id: 'weapon3', label: '武器 III', inventoryId: 'Weapon3', place: 'weapon-third', when: THIRD_SET_WHEN },
  { id: 'weapon1', label: '武器 I', inventoryId: 'Weapon1', place: 'weapon-live' },
  { id: 'offhand1', label: '副手 I', inventoryId: 'Offhand1', place: 'offhand-live' },
  { id: 'offhand2', label: '副手 II', inventoryId: 'Offhand2', place: 'offhand-idle' },
  { id: 'offhand3', label: '副手 III', inventoryId: 'Offhand3', place: 'offhand-third', when: THIRD_SET_WHEN },
  { id: 'helm', label: '头部', inventoryId: 'Helm1', place: 'helm' },
  { id: 'body', label: '身体', inventoryId: 'BodyArmour1', place: 'body' },
  { id: 'belt', label: '腰带', inventoryId: 'Belt1', place: 'belt' },
  { id: 'ring1', label: '戒指', inventoryId: 'Ring1', place: 'ring-left' },
  { id: 'gloves', label: '手套', inventoryId: 'Gloves1', place: 'gloves' },
  { id: 'amulet', label: '护符', inventoryId: 'Amulet1', place: 'amulet' },
  { id: 'ring3', label: '戒指', inventoryId: 'Ring3', place: 'ring-extra', when: { className: 'Huntress', ascendancy: 'Huntress3' } },
  { id: 'ring2', label: '戒指', inventoryId: 'Ring2', place: 'ring-right' },
  { id: 'boots', label: '鞋子', inventoryId: 'Boots1', place: 'boots' },
  { id: 'flask1', label: '药剂', inventoryId: 'Flask1', place: 'flask-left' },
  { id: 'flask2', label: '药剂', inventoryId: '', place: 'flask-right', placeholder: true },
  { id: 'charm1', label: '饰品', inventoryId: '', place: 'charm-1', placeholder: true },
  { id: 'charm2', label: '饰品', inventoryId: '', place: 'charm-2', placeholder: true },
  { id: 'charm3', label: '饰品', inventoryId: '', place: 'charm-3', placeholder: true },
]

export function slotById(id: string): EquipmentSlot | undefined {
  return EQUIPMENT_SLOTS.find((slot) => slot.id === id)
}

/** 女猎手的仪祭师（Huntress3）多一枚戒指，其余职业不画这个槽。已写入的文字仍留在文件里。 */
export function slotShown(slot: EquipmentSlot, doc: { ascendancy?: string; planner: { class: string } }): boolean {
  if (!slot.when) {
    return true
  }
  return doc.planner.class === slot.when.className && doc.ascendancy === slot.when.ascendancy
}

export const MAX_GEM_LEVEL = 20
export const MAX_SUPPORTS = 5
