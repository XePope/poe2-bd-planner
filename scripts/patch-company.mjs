/**
 * Tauri 从 identifier（com.xepope.poe2-bd-planner）派生 PE 资源里的 CompanyName。
 * 改 identifier 会连带更换 WebView 用户数据目录，让已保存的草稿看起来丢失。
 * 这里在打包后把 CompanyName 的 UTF-16LE 字符串原地替换成等长的中性值，
 * 文件大小与结构不变，也不影响运行时数据目录。
 *
 * 由 npm run build:exe 自动调用，也可单独执行：
 *   node scripts/patch-company.mjs [exe 路径]
 */
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const target = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve(
      process.env.CARGO_TARGET_DIR
        ? path.join(process.env.CARGO_TARGET_DIR, 'release', 'poe2-bd-planner.exe')
        : 'src-tauri/target/release/poe2-bd-planner.exe',
    )

const from = 'XePope'
const to = 'XePoB'
if (from.length !== to.length) {
  throw new Error('替换值必须等长')
}

const bytes = await readFile(target)
const label = Buffer.from('CompanyName\0\0', 'utf16le')
const labelAt = bytes.indexOf(label)
if (labelAt < 0) {
  throw new Error('没有找到 CompanyName 资源字段')
}
const oldBytes = Buffer.from(from, 'utf16le')
const at = bytes.indexOf(oldBytes, labelAt + label.length)
if (at < 0 || at > labelAt + 200) {
  throw new Error('CompanyName 字段里没有找到预期的值')
}
bytes.set(Buffer.from(to, 'utf16le'), at)
await writeFile(target, bytes)

console.log(`已替换 PE CompanyName: ${from} -> ${to}`)
