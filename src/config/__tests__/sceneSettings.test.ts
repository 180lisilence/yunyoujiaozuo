import { describe, it, expect } from 'vitest'
import { SCENE_SETTINGS } from '../sceneSettings'

describe('场景参数收口', () => {
  it('触发半径与沙盘半径为正且沙盘更宽', () => {
    expect(SCENE_SETTINGS.triggerRadius).toBeGreaterThan(0)
    expect(SCENE_SETTINGS.sandtableRadius).toBeGreaterThanOrEqual(SCENE_SETTINGS.triggerRadius)
  })

  it('相机推近时长与环绕距离区间合法', () => {
    expect(SCENE_SETTINGS.camera.approachDuration).toBeGreaterThan(0)
    expect(SCENE_SETTINGS.camera.minDistance).toBeGreaterThan(0)
    expect(SCENE_SETTINGS.camera.maxDistance).toBeGreaterThan(SCENE_SETTINGS.camera.minDistance)
  })

  it('巡航一圈时长与注视提前量在合理区间', () => {
    expect(SCENE_SETTINGS.cruise.lapDuration).toBeGreaterThan(10)
    expect(SCENE_SETTINGS.cruise.lookAhead).toBeGreaterThan(0)
    expect(SCENE_SETTINGS.cruise.lookAhead).toBeLessThan(1)
  })

  it('语音兜底与地标显隐阈值为正', () => {
    expect(SCENE_SETTINGS.narration.msPerChar).toBeGreaterThan(0)
    expect(SCENE_SETTINGS.narration.minDurationMs).toBeGreaterThan(0)
    expect(SCENE_SETTINGS.landmark.hideDistance).toBeGreaterThan(0)
  })
})
