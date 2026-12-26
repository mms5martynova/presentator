import JSZip from 'jszip'
import { getBrandProfileForTemplate } from '../brandProfilesApi.js'
import { ROSVODOKANAL_COLORS } from './pptxBuilder.js'
import { supabase } from './supabase.js'

// Лёгкий QA-модуль: проверяет готовый PPTX на соответствие бренду.
// Работает в браузере: распаковывает файл (JSZip), читает XML слайдов.

const EMU_TOLERANCE = 2000
const SAFE_MARGIN_RATIO = 0.04
const STRETCH_TOLERANCE = 0.12
const COLOR_CHANNEL_TOLERANCE = 14

export async function runQaCheck(task) {
  if (!supabase) throw new Error('Проверка недоступна: приложение не подключено к хранилищу')
  if (!task?._pptx_key) throw new Error('У презентации нет готового файла PPTX для проверки')

  const { data, error } = await supabase.storage
    .from('presentations')
    .download(task._pptx_key)
  if (error || !data) throw new Error('Не удалось скачать PPTX для проверки')

  const zip = await JSZip.loadAsync(await data.arrayBuffer())
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort()

  const sldSz = await readSlideSize(zip)
  const allowedColors = await resolvePalette(task)
  const logoAssets = await resolveLogoAssets(task)

  const checks = [
    await checkLogoStretch(zip, slideFiles, logoAssets),
    await checkColors(zip, slideFiles, allowedColors),
    checkSafeArea(zip, slideFiles, sldSz),
  ]

  return {
    fileName: task.title,
    checkedAt: new Date().toISOString(),
    slideCount: slideFiles.length,
    checks,
    ok: checks.every((check) => check.status === 'pass'),
  }
}

async function readSlideSize(zip) {
  const entry = zip.file('ppt/presentation.xml')
  if (!entry) return { width: 12192000, height: 6858000 }
  const xml = await entry.async('string')
  const match = xml.match(/<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/)
  if (!match) return { width: 12192000, height: 6858000 }
  return { width: Number(match[1]), height: Number(match[2]) }
}

async function resolvePalette(task) {
  const templateId = task.request?.template_id
  const neutrals = ['FFFFFF', '000000']
  if (templateId === 'rosvodokanal') {
    return [...Object.values(ROSVODOKANAL_COLORS), ...neutrals]
  }
  if (!templateId) return null
  try {
    const profile = await getBrandProfileForTemplate(templateId)
    const palette = profile?.profile?.palette
    if (!palette) return null
    const hexes = [...(palette.primary ?? []), ...(palette.secondary ?? [])]
      .map((color) => String(color.hex || '').replace('#', '').toUpperCase())
      .filter(Boolean)
    return [...new Set([...hexes, ...neutrals])]
  } catch {
    return null
  }
}

async function resolveLogoAssets() {
  // Ассеты профиля не нужны: растяжение выявляется сравнением
  // пропорций плейсхолдера с собственными пропорциями внедрённой картинки.
  return []
}

async function checkLogoStretch(zip, slideFiles) {
  const problems = []
  for (const slideFile of slideFiles) {
    const slideNumber = Number(slideFile.match(/slide(\d+)\.xml/)[1])
    const relsFile = slideFile.replace('slides/', 'slides/_rels/') + '.rels'
    const rels = zip.file(relsFile)
    if (!rels) continue
    const relMap = {}
    const relsXml = await rels.async('string')
    for (const match of relsXml.matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
      relMap[match[1]] = match[2].replace('../', 'ppt/')
    }

    const slideXml = await zip.file(slideFile).async('string')
    const doc = new DOMParser().parseFromString(slideXml, 'text/xml')
    for (const pic of doc.getElementsByTagName('p:pic')) {
      const blip = pic.getElementsByTagName('a:blip')[0]
      const ext = pic.getElementsByTagName('a:ext')[0]
      if (!blip || !ext) continue
      const rid = blip.getAttribute('r:embed') || blip.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed')
      const target = relMap[rid]
      if (!target) continue
      const mediaEntry = zip.file(target)
      if (!mediaEntry) continue
      const dims = imageDimensions(await mediaEntry.async('uint8array'), target)
      if (!dims) continue
      const cx = Number(ext.getAttribute('cx'))
      const cy = Number(ext.getAttribute('cy'))
      if (!dims.width || !dims.height || !cx || !cy) continue
      const intrinsic = dims.width / dims.height
      const placed = cx / cy
      const distortion = Math.abs(placed - intrinsic) / intrinsic
      if (distortion > STRETCH_TOLERANCE) {
        problems.push({
          slide: slideNumber,
          message: `изображение ${target.split('/').pop()}: пропорции ${intrinsic.toFixed(2)} против ${placed.toFixed(2)} на слайде`,
        })
      }
    }
  }
  return {
    id: 'logo_stretch',
    title: 'Пропорции логотипа и изображений',
    status: problems.length ? 'fail' : 'pass',
    problems,
  }
}

function imageDimensions(bytes, name) {
  if (name.toLowerCase().endsWith('.png')) return pngSize(bytes)
  if (name.toLowerCase().endsWith('.jpg') || name.toLowerCase().endsWith('.jpeg')) return jpegSize(bytes)
  if (name.toLowerCase().endsWith('.gif')) return gifSize(bytes)
  return null
}

function pngSize(bytes) {
  const sig = [137, 80, 78, 71]
  if (bytes.length < 24 || !sig.every((b, i) => bytes[i] === b)) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

function jpegSize(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let pos = 2
  while (pos + 9 < bytes.length) {
    if (bytes[pos] !== 0xff) { pos += 1; continue }
    const marker = bytes[pos + 1]
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = (bytes[pos + 5] << 8) | bytes[pos + 6]
      const width = (bytes[pos + 7] << 8) | bytes[pos + 8]
      return { width, height }
    }
    pos += 2 + ((bytes[pos + 2] << 8) | bytes[pos + 3])
  }
  return null
}

function gifSize(bytes) {
  if (bytes.length < 10 || String.fromCharCode(...bytes.slice(0, 3)) !== 'GIF') return null
  return { width: bytes[6] | (bytes[7] << 8), height: bytes[8] | (bytes[9] << 8) }
}

async function checkColors(zip, slideFiles, allowedColors) {
  if (!allowedColors) {
    return {
      id: 'palette',
      title: 'Цвета в палитре бренда',
      status: 'pass',
      problems: [],
      note: 'Профиль бренда не найден — сравнение с палитрой пропущено.',
    }
  }
  const allowed = (hex) => allowedColors.some((base) => {
    if (hex === base) return true
    const dr = Math.abs(parseInt(hex.slice(0, 2), 16) - parseInt(base.slice(0, 2), 16))
    const dg = Math.abs(parseInt(hex.slice(2, 4), 16) - parseInt(base.slice(2, 4), 16))
    const db = Math.abs(parseInt(hex.slice(4, 6), 16) - parseInt(base.slice(4, 6), 16))
    return dr <= COLOR_CHANNEL_TOLERANCE && dg <= COLOR_CHANNEL_TOLERANCE && db <= COLOR_CHANNEL_TOLERANCE
  })

  const offenders = new Map()
  for (const slideFile of slideFiles) {
    const xml = await zip.file(slideFile).async('string')
    for (const match of xml.matchAll(/<a:srgbClr val="([0-9A-Fa-f]{6})"/g)) {
      const hex = match[1].toUpperCase()
      if (!allowed(hex)) offenders.set(hex, (offenders.get(hex) ?? 0) + 1)
    }
  }
  const problems = [...offenders.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([hex, count]) => ({ message: `#${hex} — использован ${count} раз, вне палитры` }))
  return {
    id: 'palette',
    title: 'Цвета в палитре бренда',
    status: problems.length ? 'warn' : 'pass',
    problems,
  }
}

async function checkSafeArea(zip, slideFiles, sldSz) {
  const problems = []
  const safeBottom = sldSz.height * (1 - SAFE_MARGIN_RATIO)
  const safeRight = sldSz.width * (1 - SAFE_MARGIN_RATIO)

  for (const slideFile of slideFiles) {
    const slideNumber = Number(slideFile.match(/slide(\d+)\.xml/)[1])
    const doc = new DOMParser().parseFromString(await zip.file(slideFile).async('string'), 'text/xml')
    for (const shape of doc.getElementsByTagName('p:sp')) {
      if (!shape.getElementsByTagName('a:t').length) continue
      const off = shape.getElementsByTagName('a:off')[0]
      const ext = shape.getElementsByTagName('a:ext')[0]
      if (!off || !ext) continue
      const x = Number(off.getAttribute('x'))
      const y = Number(off.getAttribute('y'))
      const cx = Number(ext.getAttribute('cx'))
      const cy = Number(ext.getAttribute('cy'))
      const parts = []
      if (y + cy > safeBottom + EMU_TOLERANCE) parts.push('нижнего')
      if (x + cx > safeRight + EMU_TOLERANCE) parts.push('правого')
      if (y < -EMU_TOLERANCE) parts.push('верхнего')
      if (x < -EMU_TOLERANCE) parts.push('левого')
      if (parts.length) {
        const preview = shape.getElementsByTagName('a:t')[0].textContent.slice(0, 40)
        problems.push({
          slide: slideNumber,
          message: `текст «${preview}…» выходит за ${parts.join(' и ')} край охранного поля`,
        })
      }
    }
  }
  return {
    id: 'safe_area',
    title: 'Текст в охранном поле',
    status: problems.length ? 'warn' : 'pass',
    problems: problems.slice(0, 10),
  }
}
