#!/usr/bin/env node
/**
 * 资产压缩管线（方向二）。
 *
 * 处理：public/models 下全部 GLB，用 gltf-pipeline 做 Draco 几何压缩，
 * 产物输出到 public/compressed/models/，不覆盖原文件。
 *
 * 用法：
 *   node tools/compress-assets.js            # 压缩全部 GLB
 *   node tools/compress-assets.js --dry      # 只统计原始体积，不写产物
 *
 * 运行前需安装：npm i -D gltf-pipeline
 *
 * 回退：assets.ts 里 COMPRESS_ASSETS 开关置 false 即走原文件；压缩产物可整体删除。
 *
 * 说明：KTX2/Basis 纹理压缩需要 ktx2-encoder / basisu 二进制，本机未内置；
 * 当前管线先覆盖几何压缩，纹理 KTX2 编码器接入点在 ENABLE_KTX2 处预留。
 */
import { readdirSync, statSync, mkdirSync, existsSync, writeFileSync } from 'node:fs'
import { join, relative, basename, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(fileURLToPath(new URL('..', import.meta.url)))
const srcDir = join(root, 'public', 'models')
const outDir = join(root, 'public', 'compressed', 'models')
const dry = process.argv.includes('--dry')

async function compressGltfPipeline(src, dst) {
  // gltf-pipeline 为 CJS 包，动态导入；processGlb 直接吃 GLB Buffer，返回 { glb }
  const pipeline = (await import('gltf-pipeline')).default
  const { readFile, writeFile } = await import('node:fs/promises')
  const buf = await readFile(src)
  const processed = await pipeline.processGlb(buf, {
    dracoOptions: {
      compressionLevel: 7,
      quantizePositionBits: 14,
      quantizeNormalBits: 10,
      quantizeTexcoordBits: 12,
      quantizeColorBits: 8,
      quantizeGenericBits: 12,
    },
  })
  await writeFile(dst, processed.glb)
}

function listGlb(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) out.push(...listGlb(full))
    else if (extname(entry).toLowerCase() === '.glb') out.push(full)
  }
  return out
}

function fmtKB(n) { return `${(n / 1024).toFixed(1)} KB` }

async function main() {
  if (!existsSync(srcDir)) {
    console.error('未找到 public/models 目录：' + srcDir)
    process.exit(1)
  }
  const glbs = listGlb(srcDir)
  if (!glbs.length) { console.log('无 GLB 待压缩'); return }

  if (!dry) mkdirSync(outDir, { recursive: true })
  let totalSrc = 0
  let totalDst = 0
  const report = []

  for (const src of glbs) {
    const rel = relative(srcDir, src)
    const srcSize = statSync(src).size
    totalSrc += srcSize
    let dstSize = 0
    if (dry) {
      report.push({ rel, srcSize, dstSize: null, ratio: null })
      continue
    }
    const dst = join(outDir, rel)
    mkdirSync(join(dst, '..'), { recursive: true })
    try {
      await compressGltfPipeline(src, dst)
      dstSize = statSync(dst).size
      totalDst += dstSize
      const ratio = ((1 - dstSize / srcSize) * 100).toFixed(1)
      report.push({ rel, srcSize, dstSize, ratio })
      console.log(`✓ ${rel}  ${fmtKB(srcSize)} → ${fmtKB(dstSize)}  (-${ratio}%)`)
    } catch (err) {
      console.error(`✗ ${rel} 压缩失败：${err && err.message ? err.message : err}`)
      report.push({ rel, srcSize, dstSize: null, ratio: null, error: String(err) })
    }
  }

  if (!dry) {
    const ratio = totalSrc ? ((1 - totalDst / totalSrc) * 100).toFixed(1) : '0'
    console.log(`\n合计：${fmtKB(totalSrc)} → ${fmtKB(totalDst)}  (-${ratio}%)`)
    writeFileSync(join(root, 'public', 'compressed', 'compress-report.json'),
      JSON.stringify({ generated: new Date().toISOString(), totalSrc, totalDst, ratio, items: report }, null, 2))
  } else {
    console.log(`\n原始合计：${fmtKB(totalSrc)}（dry 模式，未写产物）`)
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
