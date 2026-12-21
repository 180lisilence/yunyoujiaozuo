import type { LandmarkSubmapView } from './landmarks'
import { assetUrl, ASSET_DIRS } from '../config/assets'

export type SpotType = 'spot' | 'sandtable'

export interface SpotConfig {
  id: string
  name: string
  category: string
  type: SpotType
  desc: string
  /** 场景局部坐标 [x, z] */
  position: [number, number]
  /** 是否打卡点 */
  checkable: boolean
  /** 实景图片（public/spot-images 下相对路径） */
  image?: string
  /** 讲解音频（public/audio/narration 下相对路径，缺省回退提示音） */
  audio?: string
  /** 全景图 / 全景瓦片地址（预留接入位；当前无素材，查看页先按 3D 模型/展板呈现） */
  panorama?: string
  /** 子地图机位与独立模型落位（无瓦片场景可省略） */
  view?: LandmarkSubmapView
}

/**
 * 首批点位 + 城市沙盘模块。
 * 城市沙盘与景点/景观同级：同列表、可定位、可查看、可打卡。
 * 坐标为局部平面坐标，后续接入真实经纬度时在 map 层统一换算。
 */
export const SPOTS: SpotConfig[] = [
  {
    id: 'yuntaishan',
    name: '云台山',
    category: '山水景区',
    type: 'spot',
    desc: '代表性 5A 景区，峡谷、瀑布与山体景观集中，是本版图的核心山水名片。',
    position: [-60, 50],
    checkable: true,
    image: assetUrl(`${ASSET_DIRS.spotImages}/yuntaishan.jpg`),
  },
  {
    id: 'qingtianhe',
    name: '青天河',
    category: '山水景区',
    type: 'spot',
    desc: '河谷水面与沿岸山体，乘船游览可见两岸青山对峙、碧水蜿蜒。',
    position: [-40, -60],
    checkable: true,
    image: assetUrl(`${ASSET_DIRS.spotImages}/qingtianhe.jpg`),
  },
  {
    id: 'shennongshan',
    name: '神农山',
    category: '山水景区',
    type: 'spot',
    desc: '山地与植被景观，主峰视野开阔，可远眺太行山脉起伏。',
    position: [-70, -10],
    checkable: true,
    image: assetUrl(`${ASSET_DIRS.spotImages}/shennongshan.jpg`),
  },
  {
    id: 'longyuanhu',
    name: '龙源湖公园',
    category: '城市公园',
    type: 'spot',
    desc: '城市中心湖面公园，环湖步道、绿化与夜景灯光，是市民休闲好去处。',
    position: [30, 55],
    checkable: true,
    image: assetUrl(`${ASSET_DIRS.spotImages}/longyuanhu.jpg`),
  },
  {
    id: 'dashahe',
    name: '大沙河生态长廊',
    category: '城市公园',
    type: 'spot',
    desc: '沿河绿带与慢行系统，串联城市片区，适合步行与骑行游览。',
    position: [55, 20],
    checkable: true,
    image: assetUrl(`${ASSET_DIRS.spotImages}/dashahe.jpg`),
  },
  {
    id: 'fengshanzhen',
    name: '缝山针公园',
    category: '城市公园',
    type: 'spot',
    desc: '山体公园，可俯瞰城市背景，是城郊休闲登山点位。',
    position: [10, -55],
    checkable: true,
    image: assetUrl(`${ASSET_DIRS.spotImages}/fengshanzhen.jpg`),
  },
  {
    id: 'filmcity',
    name: '焦作影视城',
    category: '城市地标',
    type: 'spot',
    desc: '仿古建筑群，呈现古都风貌，是影视拍摄与文化游览地标。',
    position: [-15, 35],
    checkable: true,
    image: assetUrl(`${ASSET_DIRS.spotImages}/filmcity.jpg`),
  },
  {
    id: 'jiaozuostation',
    name: '焦作站',
    category: '交通节点',
    type: 'spot',
    desc: '城市交通门户，站前广场与站房体块，作为漫游出生片区参照。',
    position: [0, -20],
    checkable: false,
    image: assetUrl(`${ASSET_DIRS.spotImages}/jiaozuostation.jpg`),
  },
  {
    id: 'city-sandtable',
    name: '城市全景沙盘',
    category: '城市沙盘',
    type: 'sandtable',
    desc: '与景点同级的微缩城市全景模型，集中呈现本城主要片区、地标与水系的整体格局；沙盘内微缩地标可对应实景景点。',
    position: [60, -45],
    checkable: true,
    image: assetUrl(`${ASSET_DIRS.spotImages}/city-sandtable.jpg`),
  },
]


