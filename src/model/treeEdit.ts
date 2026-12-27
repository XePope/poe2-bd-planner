import {
  ascendancyStartNode,
  buildAscendancyGraph,
  buildTreeGraph,
  pathToNode,
  removalSet,
  toggleAllocationInMode,
  toggleAscendancyAllocation,
  type ClassDef,
  type TreeData,
  type TreeGraph,
} from '@poe2-toolkit/tree-core'
import type { AllocationPreview } from '@poe2-toolkit/tree-react'
import {
  replaceStagePassives,
  stageEntries,
  type BuildDocument,
  type BuildLookup,
  type BuildPassive,
  type LevelInterval,
  type WeaponSet,
} from './document'
import { isWarbandPlaceholder, nodeUnlockSatisfied, reconcileVariants } from './warband'

/** 天赋树库用的点亮集合。数字是节点 skill，由 PassiveSkills id 换算。 */
export interface PassiveTreeState {
  allocatedNodes: number[]
  ascendancyNodes: number[]
  weaponSets: Record<number, WeaponSet>
  /** 变体父节点 skill → 所选选项 skill。战争之课的战团选择记在这里。 */
  variantPicks: Record<number, number>
}

export function emptyTree(): PassiveTreeState {
  return { allocatedNodes: [], ascendancyNodes: [], weaponSets: {}, variantPicks: {} }
}

export function allocationFromPassives(
  passives: readonly BuildPassive[],
  lookup: BuildLookup,
  data?: TreeData,
): PassiveTreeState {
  const tree = emptyTree()
  for (const passive of passives) {
    const skill = lookup.skillByPassiveId[passive.id]
    if (skill == null) {
      continue
    }
    if (passive.id.startsWith('Ascendancy')) {
      tree.ascendancyNodes.push(skill)
    } else {
      tree.allocatedNodes.push(skill)
      if (passive.weapon_set) {
        tree.weaponSets[skill] = passive.weapon_set
      }
    }
    if (typeof passive.planner_variant === 'number' && Number.isFinite(passive.planner_variant)) {
      tree.variantPicks[skill] = passive.planner_variant
    }
  }
  return data ? reconcileVariants(data, tree) : tree
}

/**
 * 把天赋树库算出的点亮结果写回当前阶段的 passives。
 * 同一个节点可以出现在多个阶段——这正是多阶段 BD 的用法，不做跨阶段拦截。
 */
export function applyAllocation(
  doc: BuildDocument,
  stageId: string,
  tree: PassiveTreeState,
  lookup: BuildLookup,
): void {
  const entries = stageEntries(doc, stageId)
  if (!entries) {
    return
  }
  const single = doc.planner.stages.length === 1
  const previousById = new Map(entries.passives.map((passive) => [passive.id, passive]))
  const interval: LevelInterval | undefined = single ? undefined : entries.stage.level_interval
  const written: BuildPassive[] = []
  const seen = new Set<string>()
  for (const skill of [...tree.allocatedNodes, ...tree.ascendancyNodes]) {
    const id = lookup.passiveIdBySkill[skill]
    if (!id || seen.has(id)) {
      continue
    }
    seen.add(id)
    const prior = previousById.get(id)
    const passive: BuildPassive = { id, planner_stage_id: stageId }
    if (interval) {
      passive.level_interval = interval
    }
    const weapon = tree.weaponSets[skill]
    if (weapon && !id.startsWith('Ascendancy')) {
      passive.weapon_set = weapon
    }
    if (prior?.additional_text) {
      passive.additional_text = prior.additional_text
    }
    const pick = tree.variantPicks?.[skill]
    if (typeof pick === 'number') {
      passive.planner_variant = pick
    } else if (!tree.variantPicks && prior?.planner_variant) {
      passive.planner_variant = prior.planner_variant
    }
    written.push(passive)
  }
  for (const passive of entries.passives) {
    if (lookup.skillByPassiveId[passive.id] == null && !seen.has(passive.id)) {
      const copy = { ...passive }
      if (single) {
        delete copy.level_interval
      } else {
        copy.level_interval = entries.stage.level_interval
      }
      written.push(copy)
    }
  }
  replaceStagePassives(doc, stageId, written)
}

export type PaintMode = 0 | 1 | 2 | 3

const mainGraphCache = new WeakMap<TreeData, Map<number, TreeGraph>>()
const ascendGraphCache = new WeakMap<TreeData, Map<string, TreeGraph>>()

function mainGraph(data: TreeData, start: number): TreeGraph {
  let byStart = mainGraphCache.get(data)
  if (!byStart) {
    byStart = new Map()
    mainGraphCache.set(data, byStart)
  }
  let graph = byStart.get(start)
  if (!graph) {
    graph = buildTreeGraph(data, start)
    byStart.set(start, graph)
  }
  return graph
}

function ascendGraph(data: TreeData, ascendancy: string): TreeGraph {
  let byName = ascendGraphCache.get(data)
  if (!byName) {
    byName = new Map()
    ascendGraphCache.set(data, byName)
  }
  let graph = byName.get(ascendancy)
  if (!graph) {
    graph = buildAscendancyGraph(data, ascendancy)
    byName.set(ascendancy, graph)
  }
  return graph
}

function edgeKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`
}

function edgesAlong(path: readonly number[], graph: TreeGraph, sources: ReadonlySet<number>): Set<string> {
  const edges = new Set<string>()
  for (let i = 1; i < path.length; i++) {
    edges.add(edgeKey(path[i - 1], path[i]))
  }
  if (path.length > 0) {
    const neighbors = graph.get(path[0])
    if (neighbors) {
      for (const id of neighbors) {
        if (sources.has(id)) {
          edges.add(edgeKey(path[0], id))
        }
      }
    }
  }
  return edges
}

function edgesInside(graph: TreeGraph, ids: ReadonlySet<number>): Set<string> {
  const edges = new Set<string>()
  for (const id of ids) {
    const neighbors = graph.get(id)
    if (!neighbors) {
      continue
    }
    for (const next of neighbors) {
      if (ids.has(next) && id < next) {
        edges.add(edgeKey(id, next))
      }
    }
  }
  return edges
}

function splitAllocated(
  data: TreeData,
  ids: readonly number[],
  weaponSets: Record<number, WeaponSet>,
): Pick<PassiveTreeState, 'allocatedNodes' | 'ascendancyNodes' | 'weaponSets'> {
  const allocatedNodes: number[] = []
  const ascendancyNodes: number[] = []
  const kept = new Set<number>()
  for (const id of ids) {
    const node = data.nodes[id]
    if (!node || node.isMastery || node.classesStart?.length) {
      continue
    }
    if (node.ascendancyName) {
      ascendancyNodes.push(id)
    } else {
      allocatedNodes.push(id)
      kept.add(id)
    }
  }
  const nextSets: Record<number, WeaponSet> = {}
  for (const [key, value] of Object.entries(weaponSets)) {
    const id = Number(key)
    if (kept.has(id) && (value === 1 || value === 2 || value === 3)) {
      nextSets[id] = value
    }
  }
  return { allocatedNodes, ascendancyNodes, weaponSets: nextSets }
}

export interface PointCounts {
  /** 已点普通天赋点总数 = shared + weaponSet1 + weaponSet2 + weaponSet3。 */
  passive: number
  /** 已点升华点总数。 */
  ascendancy: number
  /** 未分组的共用节点：在所有武器组里都生效。 */
  shared: number
  /** 武器组 I 独占的节点。 */
  weaponSet1: number
  /** 武器组 II 独占的节点。 */
  weaponSet2: number
  /** 武器组 III 独占的节点（仅武器大师升华可点）。 */
  weaponSet3: number
}

export function countPoints(data: TreeData, tree: PassiveTreeState): PointCounts {
  let passive = 0
  let shared = 0
  let weaponSet1 = 0
  let weaponSet2 = 0
  let weaponSet3 = 0
  for (const id of tree.allocatedNodes) {
    const node = data.nodes[id]
    if (!node || node.isFreeAllocate || node.isMastery || node.classesStart?.length) {
      continue
    }
    passive += 1
    const weapon = tree.weaponSets[id]
    if (weapon === 1) {
      weaponSet1 += 1
    } else if (weapon === 2) {
      weaponSet2 += 1
    } else if (weapon === 3) {
      weaponSet3 += 1
    } else {
      shared += 1
    }
  }
  let ascendancy = 0
  for (const id of tree.ascendancyNodes) {
    const node = data.nodes[id]
    if (!node || node.isAscendancyStart || node.isMultipleChoiceOption || node.isFreeAllocate) {
      continue
    }
    ascendancy += 1
  }
  return { passive, ascendancy, shared, weaponSet1, weaponSet2, weaponSet3 }
}

export function toggleNode(
  data: TreeData,
  classDef: ClassDef,
  ascendancy: string,
  tree: PassiveTreeState,
  skill: number,
  mode: PaintMode,
): PassiveTreeState {
  const node = data.nodes[skill]
  if (!node || node.isMastery || node.classesStart?.length || isWarbandPlaceholder(node) || !nodeUnlockSatisfied(node, tree)) {
    return tree
  }
  if (node.ascendancyName) {
    if (!ascendancy || node.ascendancyName !== ascendancy) {
      return tree
    }
    const combined = new Set([...tree.allocatedNodes, ...tree.ascendancyNodes])
    const next = toggleAscendancyAllocation(
      data,
      ascendancy,
      combined,
      skill,
      ascendGraph(data, ascendancy),
    )
    return reconcileVariants(data, { ...tree, ...splitAllocated(data, next, tree.weaponSets) })
  }
  const next = toggleAllocationInMode(
    data,
    classDef.startNode,
    { allocated: tree.allocatedNodes, weaponSets: tree.weaponSets },
    skill,
    mode,
    mainGraph(data, classDef.startNode),
  )
  return reconcileVariants(data, { ...tree, ...splitAllocated(data, next.allocated, next.weaponSets) })
}

export function previewNode(
  data: TreeData,
  classDef: ClassDef,
  ascendancy: string,
  tree: PassiveTreeState,
  skill: number,
  mode: PaintMode,
): AllocationPreview | null {
  const node = data.nodes[skill]
  if (!node || node.isMastery || node.classesStart?.length || isWarbandPlaceholder(node) || !nodeUnlockSatisfied(node, tree)) {
    return null
  }
  if (node.ascendancyName) {
    if (!ascendancy || node.ascendancyName !== ascendancy) {
      return null
    }
    const start = ascendancyStartNode(data, ascendancy)
    if (start == null) {
      return null
    }
    const graph = ascendGraph(data, ascendancy)
    const allocated = new Set(tree.ascendancyNodes)
    if (allocated.has(skill)) {
      const removed = removalSet(graph, start, allocated, skill)
      return { kind: 'remove', nodes: removed, edges: edgesInside(graph, removed) }
    }
    const sources = new Set<number>([start, ...allocated])
    const path = pathToNode(graph, sources, skill)
    if (!path) {
      return null
    }
    return { kind: 'add', nodes: new Set(path), edges: edgesAlong(path, graph, sources) }
  }
  const graph = mainGraph(data, classDef.startNode)
  const allocated = new Set(tree.allocatedNodes)
  if (allocated.has(skill)) {
    const removed = removalSet(graph, classDef.startNode, allocated, skill)
    return { kind: 'remove', nodes: removed, edges: edgesInside(graph, removed) }
  }
  const sources = new Set<number>([classDef.startNode, ...allocated])
  const path = pathToNode(graph, sources, skill)
  if (!path) {
    return null
  }
  return {
    kind: 'add',
    nodes: new Set(path),
    edges: edgesAlong(path, graph, sources),
    weaponSet: mode === 0 ? undefined : mode,
  }
}
