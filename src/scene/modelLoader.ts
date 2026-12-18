/**
 * 共享 GLB 加载器。
 *
 * - 挂接 DRACOLoader 解码 public/draco/ 下的几何解码器，使 Draco 压缩产物可被真实解码；
 * - 压缩件优先，加载失败自动回退原始 GLB；两者都失败回调 onError（调用方保留占位模型）。
 *
 * 主场景 World 与独立 3D 查看页共用本模块，避免重复维护 loader 配置。
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { assetUrl, compressedModelUrl, modelUrl } from '../config/assets'

let draco: DRACOLoader | null = null

function getDraco(): DRACOLoader {
  if (!draco) {
    draco = new DRACOLoader()
    draco.setDecoderPath(assetUrl('draco/'))
  }
  return draco
}

/** 新建一个挂好 Draco 解码的 GLTFLoader */
export function createGltfLoader(): GLTFLoader {
  const loader = new GLTFLoader()
  loader.setDRACOLoader(getDraco())
  return loader
}

/**
 * 压缩优先、失败回退原件地加载 GLB。
 * @param rawUrl 原始模型相对路径（形如 /models/landmarks/xxx.glb）
 * @param onLoaded 成功回调；fromCompressed 表示是否来自压缩产物
 * @param onError 压缩件与原件都失败时回调
 */
export function loadGltfWithFallback(
  rawUrl: string,
  onLoaded: (root: THREE.Group, fromCompressed: boolean) => void,
  onError?: () => void,
): void {
  const loader = createGltfLoader()
  const compressed = compressedModelUrl(rawUrl)
  const raw = modelUrl(rawUrl)

  const loadRaw = () =>
    loader.load(
      raw,
      (gltf) => onLoaded(gltf.scene as THREE.Group, false),
      undefined,
      () => onError?.(),
    )

  if (compressed !== raw) {
    loader.load(
      compressed,
      (gltf) => onLoaded(gltf.scene as THREE.Group, true),
      undefined,
      () => loadRaw(),
    )
  } else {
    loadRaw()
  }
}

/**
 * 按包围盒把模型归一化到目标高度，并把底面落到 y=0（可选抬升）。
 * 返回归一化后的缩放与包围盒信息，便于查看页自动取景。
 */
export function normalizeToHeight(
  root: THREE.Object3D,
  targetHeight: number,
  lift = 0,
): { height: number; width: number; depth: number; scale: number } {
  root.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(root)
  const size = new THREE.Vector3()
  box.getSize(size)
  const height = size.y || 1
  const scale = targetHeight / height
  root.scale.multiplyScalar(scale)
  root.updateMatrixWorld(true)
  const box2 = new THREE.Box3().setFromObject(root)
  const center = new THREE.Vector3()
  box2.getCenter(center)
  root.position.x -= center.x
  root.position.z -= center.z
  root.position.y -= box2.min.y
  root.position.y += lift
  root.updateMatrixWorld(true)
  const box3 = new THREE.Box3().setFromObject(root)
  const size3 = new THREE.Vector3()
  box3.getSize(size3)
  return { height: size3.y, width: size3.x, depth: size3.z, scale }
}
