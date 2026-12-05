export interface CharacterConfig {
  id: string
  name: string
  desc: string
  /** 占位角色主体颜色（后续替换为 GLB 模型） */
  color: number
  accent: number
}

export const CHARACTERS: CharacterConfig[] = [
  {
    id: 'student',
    name: '学生游客',
    desc: '初次出门游历，背着休闲背包。',
    color: 0x4ea1ff,
    accent: 0xffd166,
  },
  {
    id: 'guide',
    name: '本地向导',
    desc: '熟悉城市与景点，带你逛遍各处风物。',
    color: 0x52d98a,
    accent: 0xffffff,
  },
  {
    id: 'traveler',
    name: '背包旅行者',
    desc: '长途游历，一身户外装束。',
    color: 0xff8c42,
    accent: 0x2b2b2b,
  },
]
