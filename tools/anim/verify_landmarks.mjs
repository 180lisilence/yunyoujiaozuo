/** 校验地标 GLB：网格数量、包围盒尺寸与材质数量；无骨架无动画属正常。 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dir = path.resolve(__dirname, '../../public/models/landmarks')
const ids = ['filmcity', 'jiaozuostation', 'longyuanhu', 'fengshanzhen']
const loader = new GLTFLoader()

for (const id of ids) {
  const buf = fs.readFileSync(path.join(dir, `${id}.glb`))
  const gltf = await new Promise((resolve, reject) => {
    loader.parse(buf.buffer, buf.byteOffset, resolve, reject)
  })
  let meshes = 0
  let mats = new Set()
  gltf.scene.traverse((o) => {
    if (o.isMesh) {
      meshes++
      const m = o.material
      if (Array.isArray(m)) m.forEach((x) => mats.add(x.uuid))
      else if (m) mats.add(m.uuid)
    }
  })
  const box = new THREE.Box3().setFromObject(gltf.scene)
  const size = box.getSize(new THREE.Vector3())
  console.log(
    `[${id}] meshes=${meshes} mats=${mats.size} size=${size.x.toFixed(1)}x${size.y.toFixed(1)}x${size.z.toFixed(1)}`,
  )
}
console.log('LANDMARK_VERIFY_DONE')
