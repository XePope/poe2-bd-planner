import { describe, expect, it } from 'vitest'
import cache from '../generated/game-cache.json'
import labels from '../generated/labels.json'
import { ascendancyLabel, classLabel } from './labels'

const ascendancyNames = cache.tree.classes.flatMap((klass) =>
  klass.ascendancies.map((ascendancy) => ascendancy.name),
)

// 国服官方简体译名。来源：国服客户端 GGPK 的
// data/balance/simplified chinese/ascendancy.datc64。
const officialZh: Record<string, string> = {
  Infernalist: '驱炎使',
  'Blood Mage': '命源法师',
  Lich: '巫妖',
  'Abyssal Lich': '深渊巫妖',
  Deadeye: '锐眼',
  Pathfinder: '追猎者',
  Titan: '泰坦',
  Warbringer: '战争使者',
  'Smith of Kitava': '奇塔弗匠师',
  Stormweaver: '风暴编织者',
  Chronomancer: '塑时术师',
  'Disciple of Varashta': '瓦拉煞的门徒',
  Amazon: '亚马逊',
  'Spirit Walker': '灵魂行者',
  Ritualist: '仪祭师',
  Tactician: '战术家',
  Witchhunter: '猎巫人',
  'Gemling Legionnaire': '古灵使徒斗士',
  'Martial Artist': '武圣',
  Invoker: '祈求者',
  'Acolyte of Chayula': '夏乌拉追随者',
  Oracle: '神谕者',
  Shaman: '萨满',
  'Master at Arms': '武器大师',
  Knight: '骑士',
  Assassin: '刺客',
  Infiltrator: '潜行者',
}

// 国服官方简体职业名，来源：国服客户端 GGPK 的
// data/balance/simplified chinese/characters.datc64。
const officialClassZh: Record<string, string> = {
  Witch: '女巫',
  Ranger: '游侠',
  Warrior: '战士',
  Sorceress: '魔巫',
  Huntress: '女猎手',
  Mercenary: '佣兵',
  Monk: '行者',
  Druid: '德鲁伊',
  Duelist: '决斗者',
  Shadow: '暗影',
}

// 国际服繁中升华名。来源：国际服客户端 GGPK 的
// data/balance/traditional chinese/ascendancy.datc64。
const officialHant: Record<string, string> = {
  Infernalist: '獄火師',
  'Blood Mage': '血法師',
  Lich: '巫妖',
  'Abyssal Lich': '深淵妖巫',
  Deadeye: '銳眼',
  Pathfinder: '追獵者',
  Titan: '泰坦',
  Warbringer: '戰爭使者',
  'Smith of Kitava': '奇塔弗工匠',
  Stormweaver: '風暴編織者',
  Chronomancer: '時空幻術師',
  'Disciple of Varashta': '瓦拉什塔門徒',
  Amazon: '亞馬遜',
  'Spirit Walker': '魂靈行者',
  Ritualist: '儀式行者',
  Tactician: '智勇軍師',
  Witchhunter: '女巫獵人',
  'Gemling Legionnaire': '古靈軍團',
  'Martial Artist': '武聖',
  Invoker: '祈靈者',
  'Acolyte of Chayula': '夏烏拉侍僧',
  Oracle: '天啟先知',
  Shaman: '狂徒薩滿',
  'Master at Arms': '萬兵之主',
  Knight: '斷罪驍騎',
  Assassin: '刺客',
  Infiltrator: '潛伏者',
}

const officialClassHant: Record<string, string> = {
  Witch: '女巫',
  Ranger: '遊俠',
  Warrior: '戰士',
  Sorceress: '女術者',
  Huntress: '女獵人',
  Mercenary: '傭兵',
  Monk: '僧侶',
  Druid: '德魯伊',
  Duelist: '決鬥者',
  Shadow: '暗影刺客',
}

describe('职业中文译名', () => {
  it('标签数据来自客户端 GGPK', () => {
    expect(labels.source).toBe('ggpk localized characters + ascendancy tables')
  })

  it('已开放职业都有中文映射', () => {
    const opened = cache.tree.classes
      .filter((klass) => klass.ascendancies.length > 0)
      .map((klass) => klass.name)
    const missing = opened.filter((name) => classLabel(name) === name)
    expect(missing).toEqual([])
  })

  it('使用国服官方简体职业名', () => {
    for (const [name, zh] of Object.entries(officialClassZh)) {
      expect(classLabel(name), name).toBe(`${zh} ${name}`)
    }
  })

  it('切到繁体时用台服官方职业名', () => {
    for (const [name, zh] of Object.entries(officialClassHant)) {
      expect(classLabel(name, 'zh-Hant'), name).toBe(`${zh} ${name}`)
    }
  })
})

describe('升华中文译名', () => {
  it('缓存中的每个升华都有中文映射', () => {
    const missing = ascendancyNames.filter((name) => ascendancyLabel(name) === name)
    expect(missing).toEqual([])
  })

  it('使用国服官方简体译名', () => {
    for (const [name, zh] of Object.entries(officialZh)) {
      expect(ascendancyLabel(name), name).toBe(`${zh} ${name}`)
    }
  })

  it('切到繁体时用台服官方升华名', () => {
    const missing = ascendancyNames.filter(
      (name) => ascendancyLabel(name, 'zh-Hant') === name,
    )
    expect(missing).toEqual([])
    for (const [name, zh] of Object.entries(officialHant)) {
      expect(ascendancyLabel(name, 'zh-Hant'), name).toBe(`${zh} ${name}`)
    }
  })

  it('简繁是两套译名而不是字形转换', () => {
    expect(ascendancyLabel('Master at Arms')).toBe('武器大师 Master at Arms')
    expect(ascendancyLabel('Master at Arms', 'zh-Hant')).toBe('萬兵之主 Master at Arms')
    expect(ascendancyLabel('Martial Artist', 'zh-Hant')).toBe('武聖 Martial Artist')
  })
})
