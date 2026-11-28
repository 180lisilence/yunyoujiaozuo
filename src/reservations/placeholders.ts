/**
 * 外部素材 / 后端能力预留接口。
 *
 * 这些能力需要真实素材或服务端支持，当前不凭空生成，仅固定后续接入点，
 * 避免二期后改动主流程结构。
 */

/** 角色 GLB 模型与骨骼动画接入点：在 Player 内用 GLTFLoader 替换占位体块 */
export interface CharacterModelSlot {
  /** 加载模型并挂到角色组，完成后可播放骨骼动画 */
  load(url: string): Promise<void>
  /** 切换待机动画 / 行走 / 奔跑 / 跳跃 */
  playAnimation(name: 'idle' | 'walk' | 'run' | 'jump'): void
}

/** 音频 / BGM 接入点：素材就绪后在此挂载 AudioContext 与音效表 */
export interface AudioSlot {
  playBgm(): void
  stopBgm(): void
  playSfx(name: string): void
}

/** 多人在线 / 账号云存档接入点：替换当前 localStorage 打卡存储 */
export interface RemoteSlot {
  /** 拉取服务端打卡记录 */
  syncCheckins(): Promise<string[]>
  /** 上报单次打卡 */
  saveCheckin(spotId: string): Promise<void>
}

/** 子地图（景点独立三维场景）接入点：真实子场景模型/地形就绪后在此挂载独立场景与漫游 */
export interface SubMapSlot {
  /** 进入指定景点子地图；返回是否成功加载 */
  enter(spotId: string): Promise<boolean>
  /** 退出子地图，回到主地图 */
  exit(): void
}

/** 占位音频实现：未接入真实音频素材前保持空操作，避免空引用 */
export const noopAudio: AudioSlot = {
  playBgm() {},
  stopBgm() {},
  playSfx() {},
}
