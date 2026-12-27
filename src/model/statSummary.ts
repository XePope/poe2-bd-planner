import { classOverrideNode, type TreeData } from '@poe2-toolkit/tree-core'
import { applyLocale, type TreeLocale } from '../data/locale'
import type { PassiveTreeState } from './treeEdit'
import { overlayWarbandNode } from './warband'

/** 一条待合并的词缀：raw 为英文原文，localized 为同序的译文。两者来自同一条 stat 的查表结果。 */
export interface StatEntry {
  skill: number
  name: string
  raw: string[]
  localized: string[]
}

export interface StatSource {
  skill: number
  name: string
}

export interface MergedStat {
  /** 归一化后的英文模板，用作分组与 React key。 */
  key: string
  /** 合并数值后的显示文本。 */
  text: string
  /** 合并了多少条词缀。 */
  count: number
  /** 显示文本里的数值，顺序与该文本中数值出现顺序一致。 */
  values: number[]
  /** 提供该词缀的节点。 */
  sources: StatSource[]
}

const NUMBER = /-?\d+(?:\.\d+)?/g
const SLOT = /#(\d+)/g

interface Slots {
  template: string
  values: number[]
}

/** 把文本里的数值换成带序号的槽位，保留每个数值。 */
function slotsOf(line: string): Slots {
  let slot = 0
  const values: number[] = []
  const template = line.replace(NUMBER, (value) => {
    values.push(Number(value))
    return `#${slot++}`
  })
  return { template, values }
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)))
}

function render(slots: Slots, values: number[]): string {
  return slots.template.replace(SLOT, (_, index) => formatNumber(values[Number(index)] ?? 0))
}

interface Bucket {
  key: string
  english: Slots
  chinese: Slots | null
  chineseValues: number[]
  mixedChinese: boolean
  count: number
  sources: StatSource[]
}

/**
 * 同类词缀按英文模板分组；组内每种语言各自累加自己的数值，再用该语言的模板渲染。
 * 译文数值的位置可能与英文不同，只在译文内部合并就不会错位；译文结构不一致时退回英文。
 */
export function mergeStats(entries: StatEntry[]): MergedStat[] {
  const buckets = new Map<string, Bucket>()

  for (const entry of entries) {
    const length = Math.min(entry.raw.length, entry.localized.length)
    for (let index = 0; index < length; index += 1) {
      const english = slotsOf(entry.raw[index])
      const key = english.template
      const translated = entry.localized[index]
      const chinese = translated && translated !== entry.raw[index] ? slotsOf(translated) : null
      let bucket = buckets.get(key)

      if (!bucket) {
        bucket = {
          key,
          english,
          chinese,
          chineseValues: chinese ? [...chinese.values] : [],
          mixedChinese: false,
          count: 0,
          sources: [],
        }
        buckets.set(key, bucket)
      } else {
        for (let at = 0; at < english.values.length; at += 1) {
          bucket.english.values[at] += english.values[at] ?? 0
        }
        if (chinese && bucket.chinese) {
          if (chinese.template === bucket.chinese.template) {
            for (let at = 0; at < chinese.values.length; at += 1) {
              bucket.chineseValues[at] += chinese.values[at]
            }
          } else {
            bucket.mixedChinese = true
          }
        }
      }

      bucket.count += 1
      if (!bucket.sources.some((source) => source.skill === entry.skill)) {
        bucket.sources.push({ skill: entry.skill, name: entry.name })
      }
    }
  }

  return [...buckets.values()].map((bucket) => {
    const useChinese = Boolean(bucket.chinese) && !bucket.mixedChinese
    const slots = useChinese ? bucket.chinese! : bucket.english
    const values = useChinese ? bucket.chineseValues : bucket.english.values
    return {
      key: bucket.key,
      text: render(slots, values),
      count: bucket.count,
      values,
      sources: bucket.sources,
    }
  })
}

/** 收集当前分配（含升华）的全部词缀并合并，用于天赋效果列表。 */
export function collectActiveStats(
  data: TreeData,
  classId: number | null | undefined,
  ascendancy: string,
  allocation: PassiveTreeState,
  locale: TreeLocale | null,
): MergedStat[] {
  const entries: StatEntry[] = []
  for (const skill of [...allocation.allocatedNodes, ...allocation.ascendancyNodes]) {
    const node = data.nodes[skill]
    if (!node) {
      continue
    }
    const chosen = overlayWarbandNode(data, node, allocation.variantPicks)
    const shown = classId != null
      ? classOverrideNode(data, classId, chosen, ascendancy || null)
      : chosen
    const localized = applyLocale(shown, locale)
    entries.push({
      skill,
      name: localized.name || shown.name,
      raw: shown.stats,
      localized: localized.stats,
    })
  }
  return mergeStats(entries)
}
