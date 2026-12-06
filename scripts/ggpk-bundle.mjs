import { closeSync, openSync, readSync } from 'node:fs'
import { FileLoader } from '../node_modules/pathofexile-dat/dist/cli/bundle-loaders.js'

const TAG_PDIR = 0x52494450
const TAG_FILE = 0x454c4946

function readAt(fd, position, length) {
  const buf = Buffer.alloc(length)
  const got = readSync(fd, buf, 0, length, position)
  if (got !== length) {
    throw new Error(`short read ${got}/${length} at ${position}`)
  }
  return buf
}

function readName(buf, offset, nameLen, version) {
  if (version === 4) {
    let name = ''
    for (let i = 0; i < nameLen - 1; i++) {
      name += String.fromCodePoint(buf.readUInt32LE(offset + i * 4))
    }
    return { name, next: offset + nameLen * 4 }
  }
  const chars = nameLen - 1
  return {
    name: buf.toString('utf16le', offset, offset + chars * 2),
    next: offset + nameLen * 2,
  }
}

function readDirectory(fd, offset, version) {
  const length = readAt(fd, offset, 4).readUInt32LE(0)
  const tag = readAt(fd, offset + 4, 4).readUInt32LE(0)
  if (tag !== TAG_PDIR) {
    throw new Error(`expected directory at ${offset}, tag ${tag.toString(16)}`)
  }
  const buf = readAt(fd, offset, length)
  let cursor = 8
  const nameLen = buf.readUInt32LE(cursor)
  cursor += 4
  const count = buf.readUInt32LE(cursor)
  cursor += 4
  cursor += 32
  const named = readName(buf, cursor, nameLen, version)
  cursor = named.next
  const entries = []
  for (let i = 0; i < count; i++) {
    entries.push({
      offset: Number(buf.readBigUInt64LE(cursor + 4)),
    })
    cursor += 12
  }
  return { name: named.name, entries }
}

function readFileInfo(fd, offset, version) {
  const length = readAt(fd, offset, 4).readUInt32LE(0)
  const tag = readAt(fd, offset + 4, 4).readUInt32LE(0)
  if (tag !== TAG_FILE) {
    return null
  }
  const nameLen = readAt(fd, offset + 8, 4).readUInt32LE(0)
  const nameStart = 44
  const nameBytes = version === 4 ? nameLen * 4 : nameLen * 2
  const buf = readAt(fd, offset + nameStart, nameBytes)
  const named = readName(buf, 0, nameLen, version)
  const headerEnd = nameStart + named.next
  return {
    name: named.name,
    dataOffset: offset + headerEnd,
    dataLength: length - headerEnd,
  }
}

function childName(fd, offset, version) {
  const tag = readAt(fd, offset + 4, 4).readUInt32LE(0)
  if (tag === TAG_PDIR) {
    return readDirectory(fd, offset, version).name
  }
  if (tag === TAG_FILE) {
    return readFileInfo(fd, offset, version)?.name ?? ''
  }
  return ''
}

function findChild(fd, dir, name, version) {
  const wanted = name.toLowerCase()
  for (let i = dir.entries.length - 1; i >= 0; i--) {
    const offset = dir.entries[i].offset
    if (childName(fd, offset, version).toLowerCase() === wanted) {
      return offset
    }
  }
  return null
}

function collectFiles(fd, dir, prefix, version, files) {
  for (let i = dir.entries.length - 1; i >= 0; i--) {
    const offset = dir.entries[i].offset
    const tag = readAt(fd, offset + 4, 4).readUInt32LE(0)
    if (tag === TAG_FILE) {
      const info = readFileInfo(fd, offset, version)
      const key = prefix ? `${prefix}/${info.name}` : info.name
      if (!files.has(key)) {
        files.set(key, info)
      }
      continue
    }
    if (tag === TAG_PDIR) {
      const child = readDirectory(fd, offset, version)
      const next = prefix ? `${prefix}/${child.name}` : child.name
      collectFiles(fd, child, next, version, files)
    }
  }
}

class GgpkBundleLoader {
  constructor(fd, files) {
    this.fd = fd
    this.files = files
  }

  fetchFile(name) {
    const info = this.files.get(name)
    if (!info) {
      throw new Error(`GGPK 里没有 ${name}`)
    }
    return readAt(this.fd, info.dataOffset, info.dataLength)
  }
}

/** Open a standalone Content.ggpk and read its Bundles2 files by index path. */
export function openGgpk(path) {
  const fd = openSync(path, 'r')
  const head = readAt(fd, 0, 28)
  if (head.toString('ascii', 4, 8) !== 'GGPK') {
    closeSync(fd)
    throw new Error(`${path} 不是 GGPK`)
  }
  const version = head.readUInt32LE(8)
  const root = readDirectory(fd, Number(head.readBigUInt64LE(12)), version)
  const bundlesOffset = findChild(fd, root, 'Bundles2', version)
  if (bundlesOffset == null) {
    closeSync(fd)
    throw new Error(`${path} 里没有 Bundles2`)
  }
  const files = new Map()
  collectFiles(fd, readDirectory(fd, bundlesOffset, version), '', version, files)
  return {
    files: files.size,
    loader: new GgpkBundleLoader(fd, files),
    close: () => closeSync(fd),
  }
}

export async function openGgpkLoader(path) {
  const pack = openGgpk(path)
  const loader = await FileLoader.create(pack.loader)
  return { loader, close: pack.close, files: pack.files }
}
