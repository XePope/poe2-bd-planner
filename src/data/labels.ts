// 职业名与升华名由 scripts/build-official-locale.mjs 从客户端 GGPK 抽取：
// 简体取国服 data/balance/simplified chinese/{characters,ascendancy}.datc64，
// 繁体取国际服 data/balance/traditional chinese/{characters,ascendancy}.datc64。
// 简体与繁体是两套独立译名，不是字形转换；新增条目缺失时繁体回退简体。
import labels from '../generated/labels.json'

const CLASS_ZH = labels['zh-Hans'].classes
const ASCENDANCY_ZH = labels['zh-Hans'].ascendancies
const CLASS_HANT_FULL = { ...CLASS_ZH, ...labels['zh-Hant'].classes }
const ASCENDANCY_HANT_FULL = { ...ASCENDANCY_ZH, ...labels['zh-Hant'].ascendancies }

export type LabelLanguage = 'zh-Hans' | 'zh-Hant'

export function bilingual(name: string, dict: Record<string, string>): string {
  const zh = dict[name]
  return zh ? `${zh} ${name}` : name
}

export function classLabel(name: string, language: LabelLanguage = 'zh-Hans'): string {
  return bilingual(name, language === 'zh-Hant' ? CLASS_HANT_FULL : CLASS_ZH)
}

export function ascendancyLabel(name: string, language: LabelLanguage = 'zh-Hans'): string {
  return bilingual(name, language === 'zh-Hant' ? ASCENDANCY_HANT_FULL : ASCENDANCY_ZH)
}
