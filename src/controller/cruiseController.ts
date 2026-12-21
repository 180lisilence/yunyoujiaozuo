/**
 * 自动巡航路线：沿点位连成的 CatmullRom 闭合曲线自动飞行相机。
 * - 进入巡航后禁用玩家控制与手动环绕，相机沿路径匀速前进，注视前方点；
 * - 可暂停 / 退出，退出后交还漫游相机；
 * - 纯前端演示，不依赖后端路线规划。
 */
import * as THREE from 'three'
import { SCENE_SETTINGS } from '../config/sceneSettings'

export class CruiseController {
  private curve: THREE.CatmullRomCurve3
  private camera: THREE.PerspectiveCamera
  /** 当前路径进度 0–1 */
  private t = 0
  /** 一圈时长（秒） */
  private lapDuration: number
  active = false

  constructor(points: THREE.Vector3[], camera: THREE.PerspectiveCamera) {
    this.camera = camera
    this.lapDuration = SCENE_SETTINGS.cruise.lapDuration
    // 闭合、向心参数化，避免点位密集段曲线折叠
    this.curve = new THREE.CatmullRomCurve3(points, true, 'centripetal', 0.5)
  }

  /** 开始巡航；从当前进度继续 */
  start() {
    this.active = true
  }

  /** 暂停 / 退出巡航，相机交还调用方 */
  stop() {
    this.active = false
  }

  /** 每帧推进；巡航由控制器接管相机位置与朝向 */
  update(dt: number) {
    if (!this.active) return
    this.t = (this.t + dt / this.lapDuration) % 1
    const pos = this.curve.getPointAt(this.t)
    const ahead = this.curve.getPointAt((this.t + SCENE_SETTINGS.cruise.lookAhead) % 1)
    this.camera.position.copy(pos)
    this.camera.lookAt(ahead)
  }
}
