/** 打印各角色 GLB 的材质名与基色，核对配色是否正确写入。 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dir = path.resolve(__dirname, '../../public/models')
const loader = new GLTFLoader()

for (const id of ['student', 'guide', 'traveler']) {
  const buf = fs.readFileSync(path.join(dir, `${id}.glb`))
  const gltf = await new Promise((resolve, reject) => {
    loader.parse(buf.buffer, buf.byteOffset, resolve, reject)
  })
  const seen = new Set()
  console.log(`[${id}]`)
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return
    const ms = Array.isArray(o.material) ? o.material : [o.material]
    ms.forEach((m) => {
      if (seen.has(m.uuid)) return
      seen.add(m.uuid)
      const hex = m.color ? m.color.getHexString() : '-'
      console.log(`  ${m.name}  #${hex}`)
    })
  })
}
