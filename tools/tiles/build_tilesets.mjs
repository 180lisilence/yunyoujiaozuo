// 把地标 GLB 包成 3D Tiles 1.0 的 b3dm，并生成 tileset.json。
// 用法: node tools/tiles/build_tilesets.mjs
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..', '..')
const MODEL_DIR = path.join(ROOT, 'public', 'models', 'landmarks')
const TILE_DIR = path.join(ROOT, 'public', 'tiles')

const IDS = [
  'yuntaishan', 'qingtianhe', 'shennongshan', 'longyuanhu', 'dashahe',
  'fengshanzhen', 'filmcity', 'jiaozuostation', 'city-sandtable',
]

function pad8(n) {
  return (8 - (n % 8)) % 8
}

function makeB3dm(glb) {
  const featureJson = '{"BATCH_LENGTH":0}'
  // 头部 28 字节固定，featureTable 需补到 8 字节对齐整体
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
  // 包围盒按各点位实际尺度给足余量，避免视锥剔除误判
  const halfW = id === 'city-sandtable' ? 8 : id === 'qingtianhe' || id === 'dashahe' ? 8 : 6
  const halfD = id === 'city-sandtable' ? 6 : 4
  const halfH = 6
  return {
    asset: { version: '1.0', tilesetVersion: `yunyou-${id}` },
    geometricError: 0,
    root: {
      boundingVolume: {
        box: [0, halfH, 0, halfW, 0, 0, 0, halfH, 0, 0, 0, halfD],
      },
      geometricError: 0,
      refine: 'ADD',
      content: { uri: 'content.b3dm' },
    },
  }
}

fs.mkdirSync(TILE_DIR, { recursive: true })
for (const id of IDS) {
  const glbPath = path.join(MODEL_DIR, `${id}.glb`)
  if (!fs.existsSync(glbPath)) {
    console.log('MISSING', id)
    continue
  }
  const glb = fs.readFileSync(glbPath)
  const dir = path.join(TILE_DIR, id)
  fs.mkdirSync(dir, { recursive: true })
  const b3dm = makeB3dm(glb)
  fs.writeFileSync(path.join(dir, 'content.b3dm'), b3dm)
  fs.writeFileSync(path.join(dir, 'tileset.json'), JSON.stringify(makeTileset(id), null, 2))
  console.log('TILESET', id, 'b3dm', b3dm.length, 'glb', glb.length)
}
