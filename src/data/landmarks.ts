import { assetUrl, ASSET_DIRS } from '../config/assets'

export type LandmarkCategory = '山水景区' | '城市地标' | '人文古建' | '红色工业' | '文旅园区'

export interface LandmarkSubmapView {
  /** 子地图相机位置 [x, y, z] */
  camera: [number, number, number]
  /** 相机看向的目标点 [x, y, z] */
  target: [number, number, number]
  /** 瓦片外层 yaw，默认 -0.35 */
  yaw?: number
  /** 独立地标模型落地抬升高度 */
  modelHeight?: number
  /** 独立模型在瓦片加载后是否保留（默认：由瓦片替换） */
  keepModel?: boolean
}

export interface LandmarkSubmap {
  /** 子地图取景中心真实纬度 */
  lat: number
  /** 子地图取景中心真实经度 */
  lon: number
  /** 取景半径（公里） */
  radiusKm: number
  /** 子地图机位与独立模型落位 */
  view?: LandmarkSubmapView
}

export interface LandmarkConfig {
  id: string
  name: string
  category: LandmarkCategory
  /** 主地图示意坐标 [x, z] */
  position: [number, number]
  desc: string
  /** 等级/身份标签，用于图鉴列表 */
  badge?: string
  /** 地标实景图 */
  image?: string
  /** 已接入实景子地图的点位 id（复用现有景点瓦片） */
  spotId?: string
  /** 独立实景子地图取景参数 */
  submap?: LandmarkSubmap
  /** 讲解音频地址（缺失或加载失败时回退提示音） */
  audio?: string
  /** 全景图 / 全景瓦片地址（预留接入位；当前无素材，查看页先按 3D 模型/展板呈现） */
  panorama?: string
}

/**
 * 全域地标图层。
 * 位置为 220×220 主地图内的示意坐标，用于空间分布与快速定位，不代表精确经纬度。
 * 已有实景子地图的 9 个点位不在这里重复，通过 spotId 关联。
 */
export const LANDMARKS: LandmarkConfig[] = [
  /* ---------- 城市地标 ---------- */
  {
    id: 'datongma',
    name: '大铜马·腾飞',
    category: '城市地标',
    position: [4, 4],
    badge: '1985',
    desc: '焦作最认得的城市符号。骑士驾骏马腾空而起，长 12 米、高 13 米，立在民主路与建设路口。',
  },
  {
    id: 'renminjinianta',
    name: '人民英雄纪念塔',
    category: '城市地标',
    position: [12, 10],
    badge: '东方红广场',
    desc: '原太行四分区抗日烈士纪念碑，1959 年移建东方红广场并改称纪念塔，五面塔身镌刻“人民英雄永垂不朽”。',
  },
  {
    id: 'guangbodianshita',
    name: '焦作广播电视塔',
    category: '城市地标',
    position: [24, 48],
    badge: '238 米',
    desc: '龙源湖公园内的“焦作之眼”，塔高 238 米，丫字形三轴对称塔身，1997 年投入使用。',
    spotId: 'longyuanhu',
  },
  {
    id: 'kuafuzhuri',
    name: '夸父逐日雕塑',
    category: '城市地标',
    position: [36, 62],
    badge: '25 米',
    desc: '龙源湖北广场的大型主题雕塑，总高 25 米，缎铜主体，是新城区的标志性景观。',
    spotId: 'longyuanhu',
  },
  {
    id: 'jiaozuomuseum',
    name: '焦作市博物馆',
    category: '城市地标',
    position: [24, 30],
    badge: '文化场馆',
    desc: '郭沫若题写馆名，馆藏覆盖焦作六千年文明史，汉代陶仓楼与彩塑俑阵是常设看点。',
  },
  {
    id: 'kejiguan',
    name: '焦作市科技馆',
    category: '城市地标',
    position: [32, 36],
    badge: '3A',
    desc: '面向公众的科普场馆，互动展项与青少年研学活动集中，是城区亲子游的重要节点。',
  },
  {
    id: 'taijisports',
    name: '太极体育中心',
    category: '城市地标',
    position: [44, 46],
    badge: '3A',
    desc: '国内以太极文化为主题的体育场馆群，包含体育场、太极馆、游泳馆与健身馆，占地 866 亩。',
  },
  {
    id: 'renmingongyuan',
    name: '人民公园',
    category: '城市地标',
    position: [4, 24],
    badge: '1957',
    desc: '焦作建园最早的综合性公园，吊桥、景观湖与假日雕塑承载了几代市民的休闲记忆。',
  },
  {
    id: 'yuejigongyuan',
    name: '月季公园',
    category: '城市地标',
    position: [16, 32],
    badge: '市花公园',
    desc: '拥有河南省最大的月季品种资源圃，五百多个品种，九曲桥与翠绿湖是园内经典取景处。',
  },
  {
    id: 'nanshuibeidiao',
    name: '南水北调天河公园',
    category: '城市地标',
    position: [18, 10],
    badge: '4A',
    desc: '南水北调中线穿城而过的带状生态公园，绿化带、慢行道与跨河桥梁构成城市新轴线。',
  },
  {
    id: 'youdianlou',
    name: '邮电大楼大钟',
    category: '城市地标',
    position: [-4, 2],
    badge: '城市记忆',
    desc: '解放路与民主路交叉口的老邮电大楼，1985 年装上的大钟曾是全城的“时间准绳”。',
  },
  {
    id: 'wanfangqiao',
    name: '万方桥',
    category: '城市地标',
    position: [-14, 6],
    badge: '老城节点',
    desc: '焦作老城重要交通节点，与“开拓”雕塑一同构成上世纪八十年代的城市记忆。',
  },
  {
    id: 'wangfujing',
    name: '王府井百货',
    category: '城市地标',
    position: [22, 20],
    badge: '商业地标',
    desc: '焦作城区代表性商业综合体之一，串联起新老城区的消费与夜生活。',
  },
  {
    id: 'wanda',
    name: '万达广场',
    category: '城市地标',
    position: [42, 16],
    badge: '商业地标',
    desc: '城区东部的商业综合体，影院、餐饮与购物集中，是年轻人和家庭客群的日常目的地。',
  },
  {
    id: 'senlindongwuyuan',
    name: '焦作市森林动物园',
    category: '城市地标',
    position: [-22, -26],
    badge: '4A',
    desc: '市区面积最大、生态功能完整的城市森林，集动物观赏、亲子互动与自然教育于一体。',
  },
  {
    id: 'ligongda',
    name: '河南理工大学',
    category: '城市地标',
    position: [20, 6],
    badge: '高校',
    desc: '焦作的高校名片，校园湖景与红砖建筑群构成城区里少见的学院气质。',
  },
  {
    id: 'tushuguan',
    name: '焦作市图书馆',
    category: '城市地标',
    position: [38, 54],
    badge: '文化场馆',
    desc: '龙源湖片区的重要文化设施，与电视塔、博物馆共同构成新城文化带。',
  },
  {
    id: 'renminguangchang',
    name: '人民广场',
    category: '城市地标',
    position: [8, -2],
    badge: '城市客厅',
    desc: '老城中心的开放广场，节庆活动、市民集会和日常休闲都在这里发生。',
  },

  /* ---------- 山水景区 ---------- */
  {
    id: 'fenglinxia',
    name: '峰林峡',
    category: '山水景区',
    position: [-74, 28],
    badge: '翡翠湖',
    desc: '太行山中的高峡平湖，翡翠色湖面被赤壁丹崖环抱，游船、索道与天空之恋玻璃廊桥是核心玩法。',
    image: assetUrl(`${ASSET_DIRS.landmarkImages}/fenglinxia.jpg`),
    audio: assetUrl(`${ASSET_DIRS.narration}/fenglinxia.wav`),
    submap: {
      lat: 35.3710,
      lon: 113.1480,
      radiusKm: 1.0,
      view: { camera: [3, 14, 17], target: [0, 3.6, 0], yaw: -0.2, modelHeight: 3.42, keepModel: true },
    },
  },
  {
    id: 'qinglongxia',
    name: '青龙峡',
    category: '山水景区',
    position: [-56, -16],
    badge: '峡谷',
    desc: '峡长谷幽、潭泉溪瀑遍布，和云台山主景区形成山水互补，适合徒步与避暑。',
    image: assetUrl(`${ASSET_DIRS.landmarkImages}/qinglongxia.jpg`),
    audio: assetUrl(`${ASSET_DIRS.narration}/qinglongxia.wav`),
    submap: {
      lat: 35.4110,
      lon: 113.2435,
      radiusKm: 1.3,
      view: { camera: [3, 9, 17], target: [0, 3.2, 0], yaw: -0.35, modelHeight: 3.7, keepModel: true },
    },
  },
  {
    id: 'yuntaiguzhen',
    name: '云台古镇',
    category: '山水景区',
    position: [-36, 64],
    badge: '文旅小镇',
    desc: '云台山脚下的仿古小镇，承担住宿、餐饮与夜游集散，是上山前后的缓冲站。',
  },
  {
    id: 'anshangxiaozhen',
    name: '岸上小镇',
    category: '山水景区',
    position: [-30, 58],
    badge: '民宿集群',
    desc: '云台山景区服务村，民宿、咖啡馆与山野餐食集中，适合作为两日游的落脚点。',
  },

  /* ---------- 人文古建 ---------- */
  {
    id: 'chenjiagou',
    name: '陈家沟',
    category: '人文古建',
    position: [50, -58],
    badge: '4A · 太极发源地',
    desc: '太极拳发源地，陈氏太极拳祖祠、太极拳博物馆与拳师展演构成完整的太极文化现场。',
    image: assetUrl(`${ASSET_DIRS.landmarkImages}/chenjiagou.jpg`),
    audio: assetUrl(`${ASSET_DIRS.narration}/chenjiagou.wav`),
    submap: {
      lat: 34.942098,
      lon: 113.151004,
      radiusKm: 0.7,
      view: { camera: [3, 5.5, 14], target: [0, 1.7, 0], yaw: -0.35, modelHeight: 0.75, keepModel: true },
    },
  },
  {
    id: 'jiayingguan',
    name: '嘉应观',
    category: '人文古建',
    position: [72, -24],
    badge: '4A · 黄河故宫',
    desc: '清代皇家治水建筑群，红墙黄瓦、铜皮铁身碑与治水史料集中，被称为“黄河故宫”。',
    image: assetUrl(`${ASSET_DIRS.landmarkImages}/jiayingguan.jpg`),
    audio: assetUrl(`${ASSET_DIRS.narration}/jiayingguan.wav`),
    submap: {
      lat: 35.0390,
      lon: 113.5032,
      radiusKm: 0.45,
      view: { camera: [3, 5.5, 14], target: [0, 1.5, 0], yaw: -0.35, modelHeight: 0.3, keepModel: true },
    },
  },
  {
    id: 'rongrongsi',
    name: '圆融无碍禅寺',
    category: '人文古建',
    position: [-48, 22],
    badge: '4A',
    desc: '国内唯一以“圆融”思想命名的佛教寺院，依山而建，窑洞罗汉洞与明清建筑群是看点。',
  },
  {
    id: 'yueshansi',
    name: '月山寺',
    category: '人文古建',
    position: [-52, -32],
    badge: '3A · 八极拳',
    desc: '八极拳发源地，七星塔林按北斗布局，乾隆曾在此题诗，是豫北少见的古寺与塔林组合。',
  },
  {
    id: 'xidajing',
    name: '西大井1919',
    category: '红色工业',
    position: [-34, 4],
    badge: '4A',
    desc: '百年王封矿工业遗存，英式井架、坑口电厂与反帝大罢工陈列馆组成红色工业文旅地标。',
    image: assetUrl(`${ASSET_DIRS.landmarkImages}/xidajing.jpg`),
    audio: assetUrl(`${ASSET_DIRS.narration}/xidajing.wav`),
    submap: {
      lat: 35.238210,
      lon: 113.164237,
      radiusKm: 0.45,
      view: { camera: [3, 6.5, 15], target: [0, 2.0, 0], yaw: -0.35, modelHeight: 0.7, keepModel: true },
    },
  },
  {
    id: 'hanyulingyuan',
    name: '韩愈陵园',
    category: '人文古建',
    position: [-4, -82],
    badge: '韩文公',
    desc: '唐宋八大家之首韩愈的墓园与祠庙，古柏、碑刻与韩文公祠构成孟州最重要的文脉地标。',
  },
  {
    id: 'zhuzaiyu',
    name: '朱载堉纪念馆',
    category: '人文古建',
    position: [-88, -16],
    badge: '十二平均律',
    desc: '明代乐律学家朱载堉的纪念馆，古乐复原、律管与乐器模型展示“十二平均律”的诞生。',
  },
  {
    id: 'lishangyin',
    name: '李商隐纪念馆',
    category: '人文古建',
    position: [-86, -28],
    badge: '商隐故里',
    desc: '晚唐诗人李商隐故里的专题纪念馆，用诗文、碑刻与场景复原讲述“商隐故里”的文脉。',
  },
  {
    id: 'sanshengta',
    name: '三圣塔',
    category: '人文古建',
    position: [-82, -36],
    badge: '国保',
    desc: '沁阳博物馆内的全国重点文物保护单位，塔身秀丽挺拔，被称为“中天一柱”。',
  },
  {
    id: 'xuhengmu',
    name: '许衡墓',
    category: '人文古建',
    position: [-90, 0],
    badge: '元初大儒',
    desc: '元初教育家许衡的墓园，许衡与许衡公园共同构成焦作西部的名人文化节点。',
  },
  {
    id: 'simayiguli',
    name: '司马懿故里',
    category: '人文古建',
    position: [44, -40],
    badge: '三国文化',
    desc: '西晋王朝奠基人司马懿的故里纪念地，与温县三国文化线路相连。',
  },
  {
    id: 'qinglonggong',
    name: '青龙宫',
    category: '人文古建',
    position: [62, -6],
    badge: '龙纹古建',
    desc: '以龙纹雕刻密集著称的明清宫庙，屋顶、梁枋到窗棂布满不同形态的龙，被称为“龙文化建筑博物馆”。',
  },
  {
    id: 'enzhouyi',
    name: '恩州驿',
    category: '人文古建',
    position: [56, 4],
    badge: '古街夜游',
    desc: '复建的怀庆府古驿街，青石板、红灯笼与小吃铺子集中，夜晚是城区最有烟火气的打卡地。',
  },
  {
    id: 'dangyangyu',
    name: '当阳峪绞胎瓷小镇',
    category: '人文古建',
    position: [-44, 10],
    badge: '绞胎瓷',
    desc: '宋代当阳峪窑遗址所在，绞胎瓷“表里如一”的独特工艺在这里延续，可看窑址与制瓷体验。',
  },
  {
    id: 'laojiamogou',
    name: '老家莫沟',
    category: '人文古建',
    position: [-16, -76],
    badge: '4A · 古村落',
    desc: '孟州窑洞古村落，黄土窑洞、老祠堂与乡村民宿结合，是豫北乡愁体验的代表。',
  },
  {
    id: 'yidoushuicun',
    name: '一斗水村',
    category: '人文古建',
    position: [-76, 56],
    badge: '太行古村',
    desc: '云台山深处的石头古村，因一眼只取一斗水的古井得名，石屋、石板路与太行梯田保存完整。',
  },
  {
    id: 'yunshangyuanzi',
    name: '云上院子',
    category: '文旅园区',
    position: [-80, 44],
    badge: '山野民宿',
    desc: '太行山腰的乡村民宿与艺术空间，石墙、露台与山景结合，是云台山片区的高端住宿代表。',
  },
  {
    id: 'huaifukonglong',
    name: '怀府恐龙园',
    category: '文旅园区',
    position: [-90, -50],
    badge: '亲子乐园',
    desc: '豫西北规模较大的恐龙主题乐园，化石展厅、互动装置与“沁阳之眼”摩天轮构成亲子目的地。',
  },
  {
    id: 'chengxiang',
    name: '承享欢乐世界',
    category: '文旅园区',
    position: [78, -58],
    badge: '主题乐园',
    desc: '城区大型主题乐园，88 米摩天轮“焦作之眼”、大摆锤与高空飞翔是标志性项目。',
  },
  {
    id: 'mixue',
    name: '蜜雪大咖国际茶饮梦工厂',
    category: '文旅园区',
    position: [48, -6],
    badge: '4A',
    desc: '茶饮工业旅游项目，可参观生产线、了解原料与研发，是焦作工业游的新形态。',
  },
  {
    id: 'qixian',
    name: '七贤民俗村',
    category: '文旅园区',
    position: [-42, 48],
    badge: '3A',
    desc: '以竹林七贤文化为线索的民俗村落，集合餐饮、民宿与非遗展示，靠近云台山游览线路。',
  },
  {
    id: 'dianli',
    name: '典礼学书历史文化展览馆',
    category: '文旅园区',
    position: [30, -10],
    badge: '3A',
    desc: '以地方历史文化与书院文化为主题的展览馆，适合作为城区文化游的补充点位。',
  },
]

