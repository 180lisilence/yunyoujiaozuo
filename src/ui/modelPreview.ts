/**
 * 列表 / 信息卡弹出的轻量 3D 模型预览小窗。
 *
 * - 独立 WebGL 场景 + OrbitControls，手指 / 鼠标可旋转、缩放；
 * - 模型先按 landmarks 目录加载，失败回退 models 目录；两者都失败保留占位提示；
 * - 关闭时释放渲染器、几何与材质，不污染主场景。
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { loadGltfWithFallback, normalizeToHeight } from '../scene/modelLoader'
import { ASSET_DIRS } from '../config/assets'
import { SCENE_SETTINGS } from '../config/sceneSettings'

export function openModelPreview(modelId: string, name: string): void {
  const mask = document.createElement('div')
  mask.style.cssText =
    'position:fixed;inset:0;z-index:2000;background:rgba(6,12,22,.92);display:flex;flex-direction:column;'

  const bar = document.createElement('div')
  bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:12px 16px;'
  const title = document.createElement('h3')
  title.textContent = name
  title.style.cssText = 'color:#e8eef7;font-size:17px;letter-spacing:1px;'
  const closeBtn = document.createElement('button')
  closeBtn.textContent = '✕ 关闭'
  closeBtn.style.cssText =
    'padding:8px 14px;border:1px solid rgba(78,161,255,.4);border-radius:10px;background:#142236cc;color:#7fd4ff;cursor:pointer;'
  bar.append(title, closeBtn)

  const holder = document.createElement('div')
  holder.style.cssText = 'flex:1;position:relative;min-height:0;'

  const status = document.createElement('div')
  status.style.cssText =
    'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);color:#9fb0c5;font-size:14px;pointer-events:none;'
  status.textContent = '正在加载模型…'
  holder.appendChild(status)

  mask.append(bar, holder)
  document.body.appendChild(mask)

  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, SCENE_SETTINGS.render.maxPixelRatio))
  renderer.setSize(holder.clientWidth, holder.clientHeight)
  holder.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x0e1726)

  const camera = new THREE.PerspectiveCamera(45, holder.clientWidth / holder.clientHeight, 0.1, 200)
  camera.position.set(4, 5, 9)

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.minDistance = SCENE_SETTINGS.camera.minDistance
  controls.maxDistance = SCENE_SETTINGS.camera.maxDistance

  scene.add(new THREE.AmbientLight(0xffffff, 0.75))
  const hemi = new THREE.HemisphereLight(0xbfd9ff, 0x3a5a3a, 0.5)
  scene.add(hemi)
  const sun = new THREE.DirectionalLight(0xfff2dd, 1.1)
  sun.position.set(6, 10, 6)
  scene.add(sun)

  const modelGroup = new THREE.Group()
  scene.add(modelGroup)

  let settled = false
  const showStatus = (text: string) => {
    status.textContent = text
  }

  const mountModel = (root: THREE.Group) => {
    normalizeToHeight(root, 5)
    root.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) {
        m.castShadow = true
        m.receiveShadow = true
      }
    })
    modelGroup.add(root)
    settled = true
    status.style.display = 'none'
  }

  const tryLoad = (rel: string, next: (() => void) | null) => {
    loadGltfWithFallback(
      rel,
      (root) => mountModel(root),
      () => {
        if (next) next()
        else if (!settled) showStatus('该点位暂无可用 3D 模型')
      },
    )
  }
  // 先地标模型目录，失败回退主模型目录
  tryLoad(`${ASSET_DIRS.landmarkModels}/${modelId}.glb`, () =>
    tryLoad(`${ASSET_DIRS.models}/${modelId}.glb`, null),
  )

  const onResize = () => {
    const w = holder.clientWidth
    const h = holder.clientHeight
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
  }
  window.addEventListener('resize', onResize)

  let raf = 0
  const animate = () => {
    raf = requestAnimationFrame(animate)
    controls.update()
    renderer.render(scene, camera)
  }
  animate()

  const cleanup = () => {
    cancelAnimationFrame(raf)
    window.removeEventListener('resize', onResize)
    controls.dispose()
    modelGroup.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) {
        if (m.geometry) m.geometry.dispose()
        const mat = m.material as THREE.Material | THREE.Material[]
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
        else if (mat) mat.dispose()
      }
    })
    renderer.dispose()
    mask.remove()
  }
  closeBtn.addEventListener('click', cleanup)
  mask.addEventListener('click', (e) => {
    if (e.target === mask) cleanup()
  })
}
