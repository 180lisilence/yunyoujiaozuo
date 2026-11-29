/** 校验导出的 GLB：动画剪辑名、骨骼节点、网格数量。 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dir = path.resolve(__dirname, '../../public/models')
const ids = ['student', 'guide', 'traveler']
const loader = new GLTFLoader()

for (const id of ids) {
  const buf = fs.readFileSync(path.join(dir, `${id}.glb`))
  const gltf = await new Promise((resolve, reject) => {
    loader.parse(buf.buffer, buf.byteOffset, resolve, reject)
  })
  const names = []
  gltf.scene.traverse((o) => names.push(o.name))
  const bones = names.filter((n) => ['hips', 'spine', 'head', 'armL', 'armR', 'legL', 'legR'].includes(n))
  let meshes = 0
  gltf.scene.traverse((o) => {
    if (o.isMesh) meshes++
  })
  console.log(`[${id}] clips=${gltf.animations.map((c) => c.name).join(',')}`)
  console.log(`[${id}] bones=${bones.join(',')} meshes=${meshes}`)
}
console.log('VERIFY_DONE')
