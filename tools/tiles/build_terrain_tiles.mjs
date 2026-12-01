// 把真实地形 GLB（DEM+卫星影像）包成 3D Tiles b3dm。
// 用法: node tools/tiles/build_terrain_tiles.mjs
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..', '..')
const SRC = path.join(ROOT, 'tools', 'recon')
const OPT = path.join(SRC, 'opt')
const TILE_DIR = path.join(ROOT, 'public', 'tiles')

const IDS = [
  'yuntaishan', 'qingtianhe', 'shennongshan', 'longyuanhu', 'dashahe',
  'fengshanzhen', 'filmcity', 'jiaozuostation', 'city-sandtable',
  'fenglinxia', 'qinglongxia', 'chenjiagou', 'jiayingguan', 'xidajing',
]

const pad8 = (n) => (8 - (n % 8)) % 8

function makeB3dm(glb) {
  const featureJson = '{"BATCH_LENGTH":0}'
  const ftLen = featureJson.length + (((4 - (featureJson.length % 8)) + 8) % 8)
  const featureBuf = Buffer.alloc(ftLen, 0x20)
  Buffer.from(featureJson).copy(featureBuf)
  const headerLen = 28
  const paddedGlbLen = glb.length + pad8(glb.length)
  const total = headerLen + ftLen + paddedGlbLen
  const out = Buffer.alloc(total)
  out.write('b3dm', 0, 'ascii')
  out.writeUInt32LE(1, 4)
  out.writeUInt32LE(total, 8)
  out.writeUInt32LE(ftLen, 12)
  out.writeUInt32LE(0, 16)
  out.writeUInt32LE(0, 20)
  out.writeUInt32LE(0, 24)
  featureBuf.copy(out, 28)
  glb.copy(out, headerLen + ftLen)
  return out
}

function makeTileset(id) {
  return {
    asset: { version: '1.0', tilesetVersion: `terrain-${id}` },
    geometricError: 0,
    root: {
      boundingVolume: { box: [0, 0, 0, 6.8, 0, 0, 0, 6.8, 0, 0, 0, 6.8] },
      geometricError: 0,
      refine: 'ADD',
      content: { uri: 'content.b3dm' },
    },
  }
}

for (const id of IDS) {
  const optPath = path.join(OPT, `${id}_terrain.glb`)
  const srcPath = path.join(SRC, `${id}_terrain.glb`)
  const glbPath = fs.existsSync(optPath) ? optPath : srcPath
  if (!fs.existsSync(glbPath)) { console.log('MISSING', id); continue }
  const glb = fs.readFileSync(glbPath)
  const dir = path.join(TILE_DIR, id)
  fs.mkdirSync(dir, { recursive: true })
  const b3dm = makeB3dm(glb)
  fs.writeFileSync(path.join(dir, 'content.b3dm'), b3dm)
  fs.writeFileSync(path.join(dir, 'tileset.json'), JSON.stringify(makeTileset(id), null, 2))
  console.log('TERRAIN', id, glbPath === optPath ? 'opt' : 'src', 'b3dm', (b3dm.length / 1048576).toFixed(2) + 'MB')
}
