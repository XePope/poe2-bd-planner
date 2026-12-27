import { nodeTargetSize, type PlacedConnection, type PlacedNode, type Scene, type TreeData, type TreeNode } from '@poe2-toolkit/tree-core'
import { applyLocale, presentNode, type TreeLocale } from '../data/locale'
import type { PassiveTreeState } from './treeEdit'

/** 变体选项：不在天赋图上，选中后用来替换父节点的显示，并解开对应的 unlockNodes。 */
export interface VariantChoice {
  id: number
  name: string
  icon: string
  stats: string[]
  grantedSkill?: { typeLine?: string }
  flavourText?: string[] | string
}

/** tree-core 规范化会丢掉的变体字段，缓存构建时补回。 */
export interface VariantNode extends TreeNode {
  isMultipleChoiceVariant?: boolean
  variantEffects?: Array<{ effect: number; stats: string[]; grantedSkill?: { typeLine?: string } }>
  variantChoices?: VariantChoice[]
  warbandPlaceholder?: boolean
}

export function asVariantNode(node: TreeNode | undefined): VariantNode | undefined {
  return node as VariantNode | undefined
}

export function isWarbandPlaceholder(node: TreeNode | undefined): boolean {
  return Boolean(asVariantNode(node)?.warbandPlaceholder)
}

/** 选项 id 出现在其他节点 unlockNodes 里的变体父节点。当前只有战争之课。 */
export function warbandParents(tree: TreeData): VariantNode[] {
  const unlockIds = new Set<number>()
  for (const node of Object.values(tree.nodes)) {
    for (const id of node.unlockNodes ?? []) {
      unlockIds.add(id)
    }
  }
  return Object.values(tree.nodes)
    .map((node) => asVariantNode(node)!)
    .filter((node) => node.isMultipleChoiceVariant && (node.variantEffects ?? []).some((effect) => unlockIds.has(effect.effect)))
}

export function choiceIdsOf(parent: VariantNode): Set<number> {
  return new Set((parent.variantEffects ?? []).map((effect) => effect.effect))
}

export function chosenWarband(tree: TreeData, parentSkill: number, choiceId: number | undefined): VariantChoice | undefined {
  if (choiceId == null) {
    return undefined
  }
  return asVariantNode(tree.nodes[parentSkill])?.variantChoices?.find((choice) => choice.id === choiceId)
}

/** 场景点亮集合：已分配节点，加上已选战团的选项 id，tree-core 据此显示对应要点。 */
export function sceneAllocatedIds(tree: PassiveTreeState): number[] {
  return [...tree.allocatedNodes, ...tree.ascendancyNodes, ...Object.values(tree.variantPicks ?? {})]
}

function allocatedSet(tree: PassiveTreeState): Set<number> {
  return new Set(sceneAllocatedIds(tree))
}

/** 条件节点要等解锁 id 全部点亮（战团选项 id 也算）才可点。 */
export function nodeUnlockSatisfied(node: TreeNode, tree: PassiveTreeState): boolean {
  if (!node.conditional || !node.unlockNodes?.length) {
    return true
  }
  const allocated = allocatedSet(tree)
  return node.unlockNodes.every((id) => allocated.has(id))
}

/**
 * 战争之课取消后清掉选择，并丢掉不再满足解锁条件的战团要点。
 * 空白占位不能留在分配里。若存档只有要点没有选择，按要点的解锁 id 补回选择。
 */
export function reconcileVariants(data: TreeData, tree: PassiveTreeState): PassiveTreeState {
  const parents = warbandParents(data)
  if (!parents.length) {
    return { ...tree, variantPicks: tree.variantPicks ?? {} }
  }
  const picks = { ...(tree.variantPicks ?? {}) }
  const allocatedAsc = new Set(tree.ascendancyNodes)
  let ascendancyNodes = tree.ascendancyNodes.filter((skill) => !isWarbandPlaceholder(data.nodes[skill]))

  for (const parent of parents) {
    const choices = choiceIdsOf(parent)
    if (!allocatedAsc.has(parent.skill)) {
      delete picks[parent.skill]
    } else if (picks[parent.skill] != null && !choices.has(picks[parent.skill])) {
      delete picks[parent.skill]
    }
    if (allocatedAsc.has(parent.skill) && picks[parent.skill] == null) {
      const inferred = new Set<number>()
      for (const skill of ascendancyNodes) {
        const unlocks = data.nodes[skill]?.unlockNodes ?? []
        for (const id of unlocks) {
          if (choices.has(id)) {
            inferred.add(id)
          }
        }
      }
      if (inferred.size === 1) {
        picks[parent.skill] = [...inferred][0]
      }
    }
    const pick = picks[parent.skill]
    ascendancyNodes = ascendancyNodes.filter((skill) => {
      const node = data.nodes[skill]
      if (!node) {
        return false
      }
      const unlocks = (node.unlockNodes ?? []).filter((id) => choices.has(id))
      if (!unlocks.length) {
        return true
      }
      return pick != null && unlocks.every((id) => id === pick)
    })
  }

  return { ...tree, ascendancyNodes, variantPicks: picks }
}

export function chooseWarband(
  data: TreeData,
  tree: PassiveTreeState,
  parentSkill: number,
  choiceId: number,
): PassiveTreeState {
  const parent = asVariantNode(data.nodes[parentSkill])
  if (!parent?.isMultipleChoiceVariant || !tree.ascendancyNodes.includes(parentSkill)) {
    return tree
  }
  if (!choiceIdsOf(parent).has(choiceId)) {
    return tree
  }
  return reconcileVariants(data, {
    ...tree,
    variantPicks: { ...(tree.variantPicks ?? {}), [parentSkill]: choiceId },
  })
}

/** 选中战团后，战争之课改显示该战团的名字、图标和授予技能。 */
export function overlayWarbandNode(tree: TreeData, node: TreeNode, picks: Record<number, number> | undefined): TreeNode {
  const choice = chosenWarband(tree, node.skill, picks?.[node.skill])
  if (!choice) {
    return node
  }
  return {
    ...node,
    name: choice.name || node.name,
    icon: choice.icon || node.icon,
    stats: choice.stats.length ? choice.stats : node.stats,
    ...(choice.flavourText
      ? { flavourText: Array.isArray(choice.flavourText) ? choice.flavourText.join('\n') : choice.flavourText }
      : {}),
  }
}

export function presentTreeNode(
  data: TreeData,
  classId: number | null | undefined,
  ascendancy: string,
  node: TreeNode,
  locale: TreeLocale | null,
  picks?: Record<number, number>,
): TreeNode {
  const shown = presentNode(data, classId, ascendancy, node, locale)
  return applyLocale(overlayWarbandNode(data, shown, picks), locale)
}

export function warbandHaystack(
  data: TreeData,
  classId: number | null | undefined,
  ascendancy: string,
  node: TreeNode,
  locale: TreeLocale | null,
  picks?: Record<number, number>,
): string {
  const shown = presentTreeNode(data, classId, ascendancy, node, locale, picks)
  const chinese = locale?.names[shown.name] ?? ''
  const choices = asVariantNode(node)?.variantChoices ?? []
  const extra = choices.flatMap((choice) => [choice.name, locale?.names[choice.name] ?? ''])
  return `${shown.name}\n${chinese}\n${node.name}\n${extra.join('\n')}`
}

/** 选中战团后藏起四个空白占位及其连线，并把父节点图标换成所选战团。 */
export function applyWarbandScene(scene: Scene, tree: TreeData, picks: Record<number, number> | undefined): Scene {
  const parents = warbandParents(tree)
  const hidePlaceholders = parents.some((parent) => picks?.[parent.skill] != null)
  const hidden = new Set<number>()
  if (hidePlaceholders) {
    for (const node of Object.values(tree.nodes)) {
      if (isWarbandPlaceholder(node)) {
        hidden.add(node.skill)
      }
    }
  }
  const nodes = scene.nodes
    .filter((node) => !hidden.has(node.skill))
    .map((node) => {
      const choice = chosenWarband(tree, node.skill, picks?.[node.skill])
      return choice?.icon ? { ...node, icon: choice.icon } : node
    })
  const connections = hidden.size
    ? scene.connections.filter((edge) => !hidden.has(edge.from) && !hidden.has(edge.to))
    : scene.connections
  return { ...scene, nodes, connections }
}

/**
 * 战团选项相对战争之课的世界坐标偏移。
 * 上方是四个要点的连线，正下方偏右是进来的连线，所以选项摆在左侧、左下和右侧。
 */
const CHOICE_RADIUS = 185
const CHOICE_OFFSETS = [170, 115, 15].map((degrees) => {
  const angle = (degrees * Math.PI) / 180
  return { x: Math.cos(angle) * CHOICE_RADIUS, y: Math.sin(angle) * CHOICE_RADIUS }
})

/**
 * 点亮战争之课后，把三个战团选项作为普通升华节点放进场景。
 * 交给 TreeView 绘制，外框、尺寸和缩放就和其他升华点一致。只用于交互界面，不进导出图。
 */
export function withWarbandChoices(scene: Scene, tree: TreeData, picks: Record<number, number> | undefined): Scene {
  const nodes: PlacedNode[] = []
  const connections: PlacedConnection[] = []
  for (const parent of warbandParents(tree)) {
    const placed = scene.nodes.find((node) => node.skill === parent.skill)
    if (!placed?.allocated) {
      continue
    }
    const size = nodeTargetSize({ ...parent, isNotable: false, isAscendancyStart: false })
    for (const [index, choice] of (parent.variantChoices ?? []).entries()) {
      const offset = CHOICE_OFFSETS[index]
      if (!offset) {
        continue
      }
      const x = placed.x + offset.x
      const y = placed.y + offset.y
      const allocated = picks?.[parent.skill] === choice.id
      nodes.push({
        skill: choice.id,
        x,
        y,
        kind: 'ascendancyNormal',
        icon: choice.icon,
        iconSize: size.icon * 2,
        frameSize: size.overlay * 2,
        radius: Math.max(size.icon, size.overlay),
        allocated,
        ascendancy: placed.ascendancy,
      })
      connections.push({
        from: placed.skill,
        to: choice.id,
        kind: 'line',
        a: { x: placed.x, y: placed.y },
        b: { x, y },
        active: allocated,
        ascendancy: placed.ascendancy,
      })
    }
  }
  if (!nodes.length) {
    return scene
  }
  return { ...scene, nodes: [...scene.nodes, ...nodes], connections: [...scene.connections, ...connections] }
}

/** 场景里的战团选项节点：选项 id → 父节点与选项。 */
export function warbandChoiceIndex(tree: TreeData): Map<number, { parent: VariantNode; choice: VariantChoice }> {
  const index = new Map<number, { parent: VariantNode; choice: VariantChoice }>()
  for (const parent of warbandParents(tree)) {
    for (const choice of parent.variantChoices ?? []) {
      index.set(choice.id, { parent, choice })
    }
  }
  return index
}

export function presentChoice(
  choice: VariantChoice,
  locale: TreeLocale | null,
): { name: string; stats: string[] } {
  const shown = applyLocale({
    skill: choice.id,
    name: choice.name,
    stats: choice.stats,
    icon: choice.icon,
  } as TreeNode, locale)
  return { name: shown.name, stats: shown.stats }
}
