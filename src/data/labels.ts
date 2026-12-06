const CLASS_ZH: Record<string, string> = {
  Witch: '女巫',
  Ranger: '游侠',
  Warrior: '战士',
  Sorceress: '术士',
  Huntress: '女猎',
  Mercenary: '佣兵',
  Monk: '武僧',
  Druid: '德鲁伊',
}

const ASCENDANCY_ZH: Record<string, string> = {
  Infernalist: '狱火师',
  'Blood Mage': '血法师',
  Lich: '巫妖',
  Deadeye: '锐眼',
  Pathfinder: '探路者',
  Titan: '泰坦',
  Warbringer: '战争使者',
  'Smith of Kitava': '奇塔弗工匠',
  Stormweaver: '风暴编织者',
  Chronomancer: '时空法师',
  'Disciple of Varashta': '瓦拉什塔门徒',
  Amazon: '亚马逊',
  'Spirit Walker': '灵行者',
  Ritualist: '仪祭师',
  Tactician: '战术家',
  Witchhunter: '猎巫人',
  'Gemling Legionnaire': '宝石军团',
  'Martial Artist': '武道家',
  Invoker: '祈愿使',
  'Acolyte of Chayula': '夏乌拉侍僧',
  Oracle: '先知',
  Shaman: '萨满',
}

export function bilingual(name: string, dict: Record<string, string>): string {
  const zh = dict[name]
  return zh ? `${zh} ${name}` : name
}

export function classLabel(name: string): string {
  return bilingual(name, CLASS_ZH)
}

export function ascendancyLabel(name: string): string {
  return bilingual(name, ASCENDANCY_ZH)
}
