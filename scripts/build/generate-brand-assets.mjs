import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'

const root = process.cwd()
const source = join(root, 'src', 'renderer', 'public', 'auri-icon.svg')
const buildDirectory = join(root, 'build', 'assets')
const publicPng = join(root, 'src', 'renderer', 'public', 'auri-icon.png')
const buildPng = join(buildDirectory, 'auri-icon.png')
const icoPath = join(buildDirectory, 'icon.ico')
const icoSizes = [16, 24, 32, 48, 64, 128, 256]

await mkdir(buildDirectory, { recursive: true })

const pngEntries = await Promise.all(icoSizes.map(async (size) => ({
  size,
  data: await sharp(source, { density: 384 })
    .resize(size, size, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer()
})))

const applicationPng = await sharp(source, { density: 384 })
  .resize(512, 512, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
  .png({ compressionLevel: 9, adaptiveFiltering: true })
  .toBuffer()

await Promise.all([
  writeFile(publicPng, applicationPng),
  writeFile(buildPng, applicationPng),
  writeFile(icoPath, createIco(pngEntries)),
  writeInstallerBitmap('installerSidebar.bmp', 164, 314, 112, 116, ['#1e2a40', '#090d15']),
  writeInstallerBitmap('installerHeader.bmp', 150, 57, 40, 9, ['#f7f0da', '#efe1b8'])
])

async function writeInstallerBitmap(name, width, height, iconSize, iconTop, [start, end]) {
  const background = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><linearGradient id="background" x2="100%" y2="100%">
      <stop stop-color="${start}"/><stop offset="1" stop-color="${end}"/>
    </linearGradient></defs>
    <rect width="${width}" height="${height}" fill="url(#background)"/>
    <rect y="${height - 2}" width="${width}" height="2" fill="#d8b76a"/>
  </svg>`)
  const icon = await sharp(applicationPng).resize(iconSize, iconSize).png().toBuffer()
  const { data } = await sharp(background)
    .composite([{ input: icon, left: Math.floor((width - iconSize) / 2), top: iconTop }])
    .removeAlpha().raw().toBuffer({ resolveWithObject: true })
  // NSIS MUI loads uncompressed BMP files. Store BGR rows bottom-up, padded to four bytes.
  const stride = Math.ceil(width * 3 / 4) * 4
  const bitmap = Buffer.alloc(54 + stride * height)
  bitmap.write('BM')
  bitmap.writeUInt32LE(bitmap.length, 2)
  bitmap.writeUInt32LE(54, 10)
  bitmap.writeUInt32LE(40, 14)
  bitmap.writeInt32LE(width, 18)
  bitmap.writeInt32LE(height, 22)
  bitmap.writeUInt16LE(1, 26)
  bitmap.writeUInt16LE(24, 28)
  bitmap.writeUInt32LE(stride * height, 34)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const rgb = (y * width + x) * 3
      const bgr = 54 + (height - 1 - y) * stride + x * 3
      bitmap[bgr] = data[rgb + 2]
      bitmap[bgr + 1] = data[rgb + 1]
      bitmap[bgr + 2] = data[rgb]
    }
  }
  await writeFile(join(buildDirectory, name), bitmap)
}

function createIco(entries) {
  const headerSize = 6
  const directoryEntrySize = 16
  const directorySize = entries.length * directoryEntrySize
  const header = Buffer.alloc(headerSize + directorySize)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)

  let offset = header.length
  entries.forEach(({ size, data }, index) => {
    const entryOffset = headerSize + index * directoryEntrySize
    header.writeUInt8(size === 256 ? 0 : size, entryOffset)
    header.writeUInt8(size === 256 ? 0 : size, entryOffset + 1)
    header.writeUInt8(0, entryOffset + 2)
    header.writeUInt8(0, entryOffset + 3)
    header.writeUInt16LE(1, entryOffset + 4)
    header.writeUInt16LE(32, entryOffset + 6)
    header.writeUInt32LE(data.length, entryOffset + 8)
    header.writeUInt32LE(offset, entryOffset + 12)
    offset += data.length
  })

  return Buffer.concat([header, ...entries.map(({ data }) => data)])
}
