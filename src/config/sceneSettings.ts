/**
 * 场景与交互可调参数收口（方向六/六类增强）。
 * 集中机位时长、距离阈值、语音语速、巡航与渲染档位，改效果不翻业务代码。
 * 注意：localStorage key 等向后兼容契约不在此文件，改动前先评估旧记录兼容。
 */

/** 点位触发 / 相机 / 语音 / 巡航 / 渲染 / 地标显隐的可调常量 */
export const SCENE_SETTINGS = {
  /** 靠近可进入景点的触发半径（米） */
  triggerRadius: 7,
  /** 城市沙盘体量大、碰撞外沿远，触发半径单独放宽（米） */
  sandtableRadius: 18,

  narration: {
    /** 语音合成语速：1 为正常，小于 1 更慢 */
    voiceRate: 1,
    /** 无语音合成时，按每字符毫秒估算兜底朗读时长 */
    msPerChar: 65,
    /** 兜底朗读的最短时长（毫秒），避免一句短文本秒退 */
    minDurationMs: 2500,
  },

  camera: {
    /** 查看页进入时相机从起点推到目标机位的时长（秒） */
    approachDuration: 1.6,
    /** 环绕最近 / 最远距离（米） */
    minDistance: 4,
    maxDistance: 60,
  },

  cruise: {
    /** 自动巡航一圈时长（秒） */
    lapDuration: 90,
    /** 相机注视前方点在路径上的提前量（0–1） */
    lookAhead: 0.06,
  },

  render: {
    /** 像素比上限（超过 2 收益很小，手机端尤其明显） */
    maxPixelRatio: 2,
  },

  landmark: {
    /** 玩家距离超过该值时隐藏地标模型（几何仍缓存，走近恢复），降低远处绘制开销 */
    hideDistance: 60,
  },
} as const
