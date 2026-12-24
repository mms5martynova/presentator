import * as pdfjs from 'pdfjs-dist'
import { inflate } from 'pako'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const SECTION_SPLIT_RE = /^\d+\.\d+\s+/

const PANTONE_RE = /Pantone\s*[-:—]?\s*(\d{2,4}\s?[A-Z]?)(?=\s*(?:C\b|$|\s{2}|[,;.]|и\b))/i
const RGB_RE = /RGB\s*[-:—]?\s*(\d{1,3})[_ ,;/]+(\d{1,3})[_ ,;/]+(\d{1,3})/i
const CMYK_RE = /CMYK\s*[-:—]?\s*(\d{1,3})[_ ,;/]+(\d{1,3})[_ ,;/]+(\d{1,3})[_ ,;/]+(\d{1,3})/i
const HEX_RE = /#([0-9A-Fa-f]{6})\b/

const COLOR_NAME_HINTS = [
  { re: /т[её]мно[- ]?син/i, name: 'Тёмно-синий' },
  { re: /син/i, name: 'Синий' },
  { re: /красн/i, name: 'Красный' },
  { re: /т[её]мно[- ]?красн/i, name: 'Тёмно-красный' },
  { re: /голуб/i, name: 'Голубой' },
  { re: /бел/i, name: 'Белый' },
  { re: /сер/i, name: 'Серый' },
  { re: /золот/i, name: 'Золото' },
  { re: /серебр/i, name: 'Серебро' },
]

const PRIMARY_COUNT = 3
const METALLIC_BY_PANTONE = { '871 C': 'Золото', '877 C': 'Серебро' }

function cmykToRgb(c, m, y, k) {
  const cNorm = c / 100
  const mNorm = m / 100
  const yNorm = y / 100
  const kNorm = k / 100
  return [
    Math.round(255 * (1 - cNorm) * (1 - kNorm)),
    Math.round(255 * (1 - mNorm) * (1 - kNorm)),
    Math.round(255 * (1 - yNorm) * (1 - kNorm)),
  ]
}

function toHex([r, g, b]) {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0').toUpperCase()).join('')}`
}

function colorDepth(hex) {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return Math.max(r, g, b) - Math.min(r, g, b)
}

function guessColorName(text, hex, pantone) {
  if (pantone && METALLIC_BY_PANTONE[pantone]) return METALLIC_BY_PANTONE[pantone]
  for (const hint of COLOR_NAME_HINTS) {
    if (hint.re.test(text)) return hint.name
  }
  return `Цвет ${hex}`
}

function extractColorsFromText(pages) {
  const found = new Map()
  for (const page of pages) {
    for (const line of page.lines) {
      const pantoneMatch = line.match(PANTONE_RE)
      const rgbMatch = line.match(RGB_RE)
      const cmykMatch = line.match(CMYK_RE)
      const hexMatch = line.match(HEX_RE)
      if (!pantoneMatch && !rgbMatch && !cmykMatch && !hexMatch) continue
      let rgb = null
      if (rgbMatch) {
        rgb = [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])]
      } else if (cmykMatch) {
        rgb = cmykToRgb(Number(cmykMatch[1]), Number(cmykMatch[2]), Number(cmykMatch[3]), Number(cmykMatch[4]))
      } else if (hexMatch) {
        const hex = hexMatch[1]
        rgb = [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)]
      }
      if (!rgb || rgb.some((v) => v > 255)) continue
      const hex = toHex(rgb)
      const pantone = pantoneMatch ? pantoneMatch[1].replace(/\s+/g, ' ').toUpperCase().replace(/([A-Z])$/, ' $1').trim() : null
      const key = `${hex}|${pantone ?? ''}`
      if (found.has(key)) continue
      found.set(key, {
        name: guessColorName(line, hex, pantone),
        hex,
        rgb,
        pantone,
        usage: null,
        source_page: page.pageNumber,
        category: null,
      })
    }
  }
  return [...found.values()]
}

async function extractColorStatistics(pdf, pageCount, onProgress, signal) {
  const totals = new Map()
  const pageColors = new Map()
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    if (signal?.aborted) throw new DOMException('Отменено', 'AbortError')
    if (onProgress) onProgress(pageNumber, pageCount)
    const page = await pdf.getPage(pageNumber)
    const viewport = page.getViewport({ scale: 0.4 })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    await page.render({ canvasContext: ctx, viewport }).promise
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const totalPixels = canvas.width * canvas.height
    const buckets = new Map()
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const a = data[i + 3]
      if (a < 128) continue
      const key = `${r >> 4}_${g >> 4}_${b >> 4}`
      buckets.set(key, (buckets.get(key) ?? 0) + 1)
    }
    const pageResult = []
    for (const [key, count] of buckets) {
      const share = count / totalPixels
      if (share < 0.01) continue
      const [rHi, gHi, bHi] = key.split('_').map(Number)
      const rgb = [rHi * 16 + 8, gHi * 16 + 8, bHi * 16 + 8]
      const hex = toHex(rgb)
      pageResult.push({ hex, rgb, share })
      totals.set(hex, (totals.get(hex) ?? 0) + share)
    }
    pageColors.set(pageNumber, pageResult)
    page.cleanup()
  }
  return { totals, pageColors }
}

function mergeColorStatistics(textColors, statistics) {
  if (!statistics) return textColors
  const white = '#FFFFFF'
  const merged = textColors.map((color) => ({ ...color }))
  const seen = new Set(merged.map((color) => color.hex))
  const sorted = [...statistics.totals.entries()].sort((a, b) => b[1] - a[1])
  for (const [hex, share] of sorted) {
    if (seen.size >= 10) break
    if (hex === white || seen.has(hex)) continue
    const rgb = [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]
    merged.push({
      name: `Цвет ${hex} (со страницы)`,
      hex,
      rgb,
      pantone: null,
      usage: null,
      source_page: null,
      category: 'secondary',
      detected_from_pixels: true,
      share: Math.round(share * 100) / 100,
    })
    seen.add(hex)
  }
  return merged
}

function categorizeColors(colors) {
  const sorted = [...colors].sort((a, b) => colorDepth(b.hex) - colorDepth(a.hex))
  let primaryAssigned = 0
  for (const color of sorted) {
    if (primaryAssigned < PRIMARY_COUNT && !color.detected_from_pixels) {
      color.category = 'primary'
      primaryAssigned += 1
    } else {
      color.category = color.category ?? 'secondary'
    }
  }
  return colors
}

async function extractFontNamesFromRaw(buffer) {
  const latin = new TextDecoder('latin1').decode(buffer)
  const names = new Set()
  let idx = 0
  while ((idx = latin.indexOf('stream', idx + 1)) !== -1) {
    let start = idx + 6
    if (latin[start] === '\r') start += 1
    if (latin[start] === '\n') start += 1
    const end = latin.indexOf('endstream', start)
    if (end === -1) continue
    try {
      const decoded = inflate(latin.slice(start, end).split('').map((ch) => ch.charCodeAt(0) & 0xff))
      const text = new TextDecoder('latin1').decode(decoded)
      for (const match of text.matchAll(/\/BaseFont\s*\/([A-Za-z0-9+#\-_]+)/g)) names.add(match[1])
    } catch {
      continue
    }
  }
  return [...names]
}

function cleanFontName(raw) {
  const base = raw.replace(/^[A-Z]{6}\+/, '')
  return base
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/MT$/, '')
    .trim()
}

async function extractFonts(pdf, pageCount, signal, rawBuffer) {
  // Generic font names from text spans are unreliable; real family names come
  // from the raw /BaseFont entries inside the PDF's compressed object streams.
  const namesWithCounts = new Map()
  if (rawBuffer) {
    for (const raw of await extractFontNamesFromRaw(rawBuffer)) {
      const name = cleanFontName(raw)
      if (!name) continue
      namesWithCounts.set(name, (namesWithCounts.get(name) ?? 0) + 1)
    }
  }
  const spanNames = new Map()
  let sampleText = null
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    if (signal?.aborted) throw new DOMException('Отменено', 'AbortError')
    const page = await pdf.getPage(pageNumber)
    const content = await page.getTextContent()
    for (const item of content.items) {
      if (!item.str || !item.str.trim()) continue
      if (!sampleText) sampleText = item.str.trim()
      const style = content.styles?.[item.fontName]
      if (!style?.fontFamily) continue
      spanNames.set(style.fontFamily, (spanNames.get(style.fontFamily) ?? 0) + item.str.length)
    }
    page.cleanup()
  }
  
  const hasRealNames = namesWithCounts.size > 0
  const ranked = hasRealNames
    ? [...namesWithCounts.entries()].sort((a, b) => b[1] - a[1])
    : [...spanNames.entries()].sort((a, b) => b[1] - a[1])
  const weightsByFont = new Map()
  for (const [name] of ranked) {
    const base = name.replace(/\s*(bold|light|book|bbook|italic|oblique|regular|medium|black|semibold|MT)$/i, '').trim() || name
    const weight = name.slice(base.length).trim()
    if (!weightsByFont.has(base)) weightsByFont.set(base, new Set())
    weightsByFont.get(base).add(weight || 'Regular'))
  }
  const arialEntry = ranked.find(([name]) => /arial/i.test(name))
  const primaryEntry = ranked.find(([name]) => !/arial|myriad|calibri|times/i.test(name))
  const primaryBase = primaryEntry
    ? primaryEntry[0].replace(/\s*(bold|light|book|bbook|italic|oblique|regular|medium|black|semibold|MT)$/i, '').trim() || primaryEntry[0]
    : null
  const weights = primaryBase ? [...weightsByFont.get(primaryBase) ?? []] : []
  return {
    primary: primaryBase
      ? {
          family: primaryBase,
          weights: weights.length ? weights : ['Regular'],
          mapping: mapWeights(weights),
          sample: sampleText,
        }
      : null,
    fallback: {
      family: 'Arial',
      weights: arialEntry ? [...weightsByFont.get('Arial') ?? ['Regular', 'Bold']] : ['Regular', 'Bold'],
      usage: 'офисная документация, электронные письма',
    },
    detected: ranked.map(([name, count]) => ({ name, chars: count })),
  }
}

function mapWeights(weights) {
  const mapping = {}
  const pick = (pattern) => weights.find((w) => pattern.test(w))
  const title = pick(/bold/i)
  const body = pick(/regular/i)
  const accent = pick(/book/i)
  const large = pick(/light/i)
  if (title) mapping.title = title
  if (body) mapping.body = body
  if (accent) mapping.accent = accent
  if (large) mapping.large = large
  return mapping
}

async function extractAssets(pdf, pageCount, brandColors, onProgress, signal) {
  const assets = []
  const targets = brandColors
    .filter((color) => color.category === 'primary')
    .map((color) => color.rgb)
  const isBrandPixel = (r, g, b) =>
    targets.some(([tr, tg, tb]) => Math.abs(r - tr) < 40 && Math.abs(g - tg) < 40 && Math.abs(b - tb) < 40)

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    if (signal?.aborted) throw new DOMException('Отменено', 'AbortError')
    if (onProgress) onProgress(pageNumber, pageCount)
    const page = await pdf.getPage(pageNumber)
    const viewport = page.getViewport({ scale: 1 })
    const pageText = await page.getTextContent()
    const pageTextJoined = pageText.items.map((item) => item.str).join(' ')
    const isLogoPage = /логотип/i.test(pageTextJoined)
    const isWavePage = /волн/i.test(pageTextJoined)

    const embedded = await collectEmbeddedImages(page)
    for (const image of embedded) {
      assets.push({
        type: guessAssetType(isLogoPage, isWavePage, image),
        variant: null,
        label: `Страница ${pageNumber}: встроенное изображение`,
        source_page: pageNumber,
        width_px: image.width,
        height_px: image.height,
        blob: image.blob,
        detected_from_pixels: false,
      })
    }

    const clusters = await findBrandColorClusters(page, viewport, isBrandPixel)
    for (const cluster of clusters) {
      const kind = isLogoPage ? 'logo' : isWavePage ? 'brand_element' : 'brand_element'
      assets.push({
        type: kind,
        variant: isLogoPage ? classifyLogo(cluster) : isWavePage ? 'wave' : null,
        label: isLogoPage
          ? `Страница ${pageNumber}: логотип (${cluster.widthPx}×${cluster.heightPx})`
          : `Страница ${pageNumber}: фирменный элемент (${cluster.widthPx}×${cluster.heightPx})`,
        source_page: pageNumber,
        width_px: cluster.widthPx,
        height_px: cluster.heightPx,
        canvas: cluster.canvas,
        detected_from_pixels: true,
      })
    }
    page.cleanup()
  }
  return dedupeAssets(assets)
}

async function collectEmbeddedImages(page) {
  const results = []
  try {
    const operatorList = await page.getOperatorList()
    for (let i = 0; i < operatorList.fnArray.length; i += 1) {
      if (operatorList.fnArray[i] !== pdfjs.OPS.paintImageXObject) continue
      const imageName = operatorList.argsArray[i][0]
      if (!imageName || imageName.startsWith('g_')) continue
      let imageObj
      try {
        imageObj = await new Promise((resolve, reject) => {
          page.objs.get(imageName, (obj) => (obj ? resolve(obj) : reject(new Error('missing'))))
        })
      } catch {
        continue
      }
      if (!imageObj?.width || !imageObj?.height) continue
      if (imageObj.width < 32 || imageObj.height < 32) continue
      try {
        const canvas = document.createElement('canvas')
        canvas.width = imageObj.width
        canvas.height = imageObj.height
        const ctx = canvas.getContext('2d')
        ctx.putImageData(imageObj.bitmap ?? imageObj, 0, 0)
        const blob = await canvasToPng(canvas)
        results.push({ blob, width: imageObj.width, height: imageObj.height })
      } catch {
        continue
      }
    }
  } catch {
    return results
  }
  return results
}

async function findBrandColorClusters(page, viewport, isBrandPixel) {
  const renderScale = 1.5
  const scaled = page.getViewport({ scale: renderScale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(scaled.width)
  canvas.height = Math.ceil(scaled.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  await page.render({ canvasContext: ctx, viewport: scaled }).promise
  const { width, height } = canvas
  const { data } = ctx.getImageData(0, 0, width, height)
  const visited = new Uint8Array(width * height)
  const minSize = Math.floor(Math.min(width, height) * 0.04)
  const maxSize = Math.floor(Math.max(width, height) * 0.9)
  const clusters = []

  const index = (x, y) => y * width + x
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      if (visited[index(x, y)]) continue
      const i = index(x, y) * 4
      if (!isBrandPixel(data[i], data[i + 1], data[i + 2])) continue
      let minX = x
      let maxX = x
      let minY = y
      let maxY = y
      let count = 0
      const stack = [[x, y]]
      while (stack.length > 0) {
        const [cx, cy] = stack.pop()
        if (cx < 0 || cy < 0 || cx >= width || cy >= height) continue
        if (visited[index(cx, cy)]) continue
        const ci = index(cx, cy) * 4
        if (!isBrandPixel(data[ci], data[ci + 1], data[ci + 2])) continue
        visited[index(cx, cy)] = 1
        count += 1
        if (cx < minX) minX = cx
        if (cx > maxX) maxX = cx
        if (cy < minY) minY = cy
        if (cy > maxY) maxY = cy
        if (count > 400000) break
        stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1])
      }
      const w = maxX - minX + 1
      const h = maxY - minY + 1
      if (w < minSize || h < minSize || w > maxSize || h > maxSize) continue
      const fillRatio = count / (w * h)
      if (fillRatio < 0.08) continue
      if (w > width * 0.7 && h < height * 0.06) continue
      const canvasCrop = document.createElement('canvas')
      canvasCrop.width = w
      canvasCrop.height = h
      canvasCrop.getContext('2d').drawImage(canvas, minX, minY, w, h, 0, 0, w, h)
      clusters.push({
        canvas: canvasCrop,
        x: minX / renderScale,
        y: minY / renderScale,
        widthPx: w,
        heightPx: h,
        fillRatio,
      })
    }
  }
  return clusters.slice(0, 12)
}

function classifyLogo(cluster) {
  return cluster.heightPx > cluster.widthPx ? 'vertical' : 'horizontal'
}

function guessAssetType(isLogoPage, isWavePage, image) {
  if (isLogoPage) return 'logo'
  if (isWavePage) return 'brand_element'
  return image.width > image.height * 3 ? 'brand_element' : 'brand_element'
}

function dedupeAssets(assets) {
  const seen = new Set()
  return assets.filter((asset) => {
    const key = `${asset.type}|${asset.source_page}|${asset.width_px}x${asset.height_px}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function extractRules(pages) {
  const rules = []
  for (const page of pages) {
    let currentCategory = null
    for (const rawLine of page.lines) {
      const line = rawLine.trim()
      if (!line) continue
      if (/недопустим/i.test(line)) currentCategory = 'logo'
      if (/волн/i.test(line)) currentCategory = 'element'
      if (/цвет/i.test(line) && /нельзя|недопустим|обязател|запрещ/i.test(line)) currentCategory = 'color'
      const split = line.split(SECTION_SPLIT_RE)
      const text = (split.length > 1 ? split.slice(1).join('') : split[0]).trim()
      if (!text || text.length < 12) continue
      if (/^(Рис|Таблица|Рисунок)\b/i.test(text)) continue
      rules.push({ category: currentCategory ?? 'element', text, source_page: page.pageNumber })
    }
  }
  const seen = new Set()
  return rules.filter((rule) => {
    const key = rule.text.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).slice(0, 40)
}

async function canvasToPng(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('toBlob failed'))), 'image/png')
  })
}

async function readPages(pdf, pageCount, onProgress, signal) {
  const pages = []
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    if (signal?.aborted) throw new DOMException('Отменено', 'AbortError')
    if (onProgress) onProgress(pageNumber, pageCount)
    const page = await pdf.getPage(pageNumber)
    const content = await page.getTextContent()
    const lines = []
    let current = ''
    for (const item of content.items) {
      if (item.str === undefined) continue
      current += item.str
      if (item.hasEOL) {
        lines.push(current)
        current = ''
      }
    }
    if (current.trim()) lines.push(current)
    pages.push({ pageNumber, lines, chars: lines.join('').length })
    page.cleanup()
  }
  return pages
}

function buildProfile({ brandName, sourceDocument, pages, textColors, statistics, fonts, assets, rules }) {
  const palette = categorizeColors(mergeColorStatistics(textColors, statistics))
  const primary = palette.filter((color) => color.category === 'primary')
  const secondary = palette.filter((color) => color.category !== 'primary')
  const hasTextLayer = pages.some((page) => page.chars > 40)
  const status = !hasTextLayer || (!fonts.primary && assets.length === 0) ? 'needs_review' : 'parsed'
  const confidence = computeConfidence({ textColors, fonts, assets, hasTextLayer })
  return {
    brand_name: brandName,
    source_document: sourceDocument,
    palette: { primary, secondary },
    fonts: fonts.primary
      ? {
          primary: {
            family: fonts.primary.family,
            weights: fonts.primary.weights,
            mapping: fonts.primary.mapping,
          },
          fallback: fonts.fallback,
          detected: fonts.detected,
        }
      : { primary: null, fallback: fonts.fallback, detected: fonts.detected },
    assets: assets.map((asset) => ({
      type: asset.type,
      variant: asset.variant,
      label: asset.label,
      source_page: asset.source_page,
      width_px: asset.width_px,
      height_px: asset.height_px,
      detected_from_pixels: asset.detected_from_pixels,
    })),
    rules,
    status,
    confidence,
  }
}

function computeConfidence({ textColors, fonts, assets, hasTextLayer }) {
  let score = 0
  score += textColors.length >= 3 ? 0.35 : (textColors.length / 3) * 0.35
  score += fonts.primary ? 0.25 : 0
  score += assets.length >= 4 ? 0.3 : (assets.length / 4) * 0.3
  score += hasTextLayer ? 0.1 : 0
  return Math.round(score * 100) / 100
}

export async function parseBrandbookPdf(file, { onStep, onProgress, signal } = {}) {
  const buffer = await file.arrayBuffer()
  let pdf
  try {
    pdf = await pdfjs.getDocument({ data: buffer }).promise
  } catch (error) {
    console.error('brandbook pdf open failed', error)
    throw new Error('Не удалось извлечь признаки брендинга: файл не похож на PDF-документ')
  }

  try {
    const pageCount = pdf.numPages
    onStep?.('read', `Читаю PDF (${pageCount} стр.)…`)
    const pages = await readPages(pdf, pageCount, (done, total) => onProgress?.('read', done, total), signal)

    onStep?.('colors', 'Извлекаю цвета…')
    const textColors = extractColorsFromText(pages)
    let statistics = null
    try {
      statistics = await extractColorStatistics(
        pdf,
        Math.min(pageCount, 60),
        (done, total) => onProgress?.('colors', done, total),
        signal,
      )
    } catch (error) {
      if (signal?.aborted) throw error
      console.warn('brand color statistics failed', error)
    }

    onStep?.('fonts', 'Извлекаю шрифты…')
    const fonts = await extractFonts(pdf, pageCount, signal, buffer)

    onStep?.('assets', 'Извлекаю ассеты…')
    const assets = await extractAssets(
      pdf,
      pageCount,
      [...(statistics ? [] : []).values()].length ? [] : textColors,
      (done, total) => onProgress?.('assets', done, total),
      signal,
    )

    onStep?.('done', 'Готово')
    const profile = buildProfile({
      brandName: guessBrandName(pages, file.name),
      sourceDocument: file.name,
      pages,
      textColors,
      statistics,
      fonts,
      assets,
      rules: extractRules(pages),
    })
    return { profile, assets }
  } finally {
    try {
      await pdf.destroy()
    } catch {
      // ignore
    }
  }
}

function guessBrandName(pages, fileName) {
  for (const page of pages.slice(0, 3)) {
    for (const line of page.lines) {
      const match = line.match(/«[^»]+»|"[^"]+"/)
      if (match) return match[0].replace(/[«»"]/g, '').trim().slice(0, 120)
    }
  }
  return fileName.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim()
}
