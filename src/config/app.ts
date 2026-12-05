/**
 * 应用级常量配置：产品标识、版本号、本地存储 key 与导出文件名。
 * 集中在一处，避免这些字符串散落在业务逻辑里重复硬编码；
 * 注意：localStorage key 与导出文件名契约向后兼容，改动前需评估旧记录/旧文件兼容。
 */

/** 产品标识（写入导出 JSON 的 app 字段，与 package.json name 对齐） */
export const APP_ID = 'yunyou-tianxia'

/** 应用版本号（写入导出 JSON 的 version 字段；与 package.json version 对齐） */
export const APP_VERSION = '1.1.0'

/** 本地存储 key（保留不可改，旧本地记录依赖这些键名） */
export const STORAGE_KEYS = {
  /** 已打卡景点 id 集合 */
  checkedSpots: 'yyjz-checked-spots',
  /** 已浏览地标 id 集合 */
  visitedLandmarks: 'yyjz-visited-landmarks',
  /** 足迹首次时间戳：id -> ms */
  trailTimestamps: 'yyjz-trail-timestamps',
  /** 知识问答答对 id 集合 */
  quizCorrect: 'yyjz-quiz-correct',
} as const

/** 本地导出/下载文件名（不含日期/后缀部分） */
export const EXPORT_FILES = {
  /** 打卡记录 JSON，完整名 `<app>-checkin.json` */
  checkinJson: `${APP_ID}-checkin.json`,
  /** 足迹纪念卡 PNG，完整名 `<app>-card-<dateStr>.png` */
  cardPrefix: `${APP_ID}-card`,
} as const
