import pptxgen from 'pptxgenjs'

const BASE_HEIGHT = 7.5

const THEMES = {
  default: {
    name: 'Стандартная',
    colors: { primary: '2563EB', dark: '0F172A', light: 'F8FAFC', accent: '3B82F6', text: '334155', muted: '64748B' },
    font: 'Segoe UI',
  },
  corporate: {
    name: 'Корпоративная',
    colors: { primary: '1E3A5F', dark: '0F172A', light: 'F1F5F9', accent: '2B6CB0', text: '334155', muted: '64748B' },
    font: 'Segoe UI',
  },
  dark: {
    name: 'Тёмная',
    colors: { primary: '3B82F6', dark: '0F172A', light: '1E293B', accent: '60A5FA', text: 'E2E8F0', muted: '94A3B8' },
    font: 'Segoe UI',
  },
  warm: {
    name: 'Тёплая',
    colors: { primary: 'B45309', dark: '1C1917', light: 'FEF3C7', accent: 'D97706', text: '44403C', muted: '78716C' },
    font: 'Segoe UI',
  },
  forest: {
    name: 'Изумруд',
    colors: { primary: '15803D', dark: '052E16', light: 'ECFDF5', accent: '22C55E', text: '1F2937', muted: '6B7280' },
    font: 'Segoe UI',
  },
}

export const DEFAULT_LAYOUT = { titleX: 0.7, titleY: 0.3, titleW: 11.6, contentX: 0.8, contentY: 1.4, contentW: 11.2 }

const ROSVODOKANAL_ASSET_PATHS = {
  logoVertical: '/assets/rosvodokanal/logo_vertical.png',
  logoHorizontal: '/assets/rosvodokanal/logo_horizontal.png',
  wave: '/assets/rosvodokanal/wave.png',
}

export const ROSVODOKANAL_COLORS = {
  primary: '1074B9',
  dark: '243970',
  light: 'FFFFFF',
  accent: 'EA222D',
  secondary: '65B3E4',
  muted: 'D2D2D2',
  text: '243970',
}

async function loadPublicImage(path) {
  const response = await fetch(path)
  if (!response.ok) throw new Error(`Не удалось загрузить ассет шаблона: ${path}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `data:image/png;base64,${btoa(binary)}`
}

async function enrichBrandTheme(theme) {
  if (theme.brandId !== 'rosvodokanal') return theme
  const [logoVertical, logoHorizontal, wave] = await Promise.all(
    Object.values(ROSVODOKANAL_ASSET_PATHS).map(loadPublicImage),
  )
  return {
    ...theme,
    colors: ROSVODOKANAL_COLORS,
    brandAssets: { logoVertical, logoHorizontal, wave },
  }
}

function defineRosvodokanalMasters(pres, theme) {
  const { logoVertical, logoHorizontal, wave } = theme.brandAssets
  const width = 13.333
  const waveHeight = 0.78
  const coverWaveHeight = 3.1
  const closingWaveHeight = 1.8
  pres.defineSlideMaster({
    title: 'RosvodokanalCover',
    background: { color: theme.colors.dark },
    objects: [
      { image: { data: logoVertical, x: 5.78, y: 0.32, w: 1.77, h: 2.38 } },
      { image: { data: wave, x: 0, y: 7.5 - coverWaveHeight, w: width, h: coverWaveHeight } },
    ],
  })
  pres.defineSlideMaster({
    title: 'RosvodokanalContent',
    background: { color: theme.colors.light },
    objects: [
      { image: { data: logoHorizontal, x: 11.62, y: 0.24, w: 1.28, h: 0.48 } },
      { image: { data: wave, x: 0, y: 7.5 - waveHeight, w: width, h: waveHeight } },
    ],
  })
  pres.defineSlideMaster({
    title: 'RosvodokanalClosing',
    background: { color: theme.colors.light },
    objects: [
      { image: { data: logoVertical, x: 5.94, y: 1.02, w: 1.45, h: 1.95 } },
      { image: { data: wave, x: 0, y: 7.5 - closingWaveHeight, w: width, h: closingWaveHeight } },
    ],
  })
  return { cover: 'RosvodokanalCover', content: 'RosvodokanalContent', closing: 'RosvodokanalClosing' }
}

export function getThemeByKey(key) {
  const t = THEMES[key] || THEMES.default
  return { name: t.name, colors: t.colors, font: t.font, headingFont: t.font, layout: DEFAULT_LAYOUT, masterImages: [], masterShapes: [] }
}

export function getThemes() {
  const descriptions = {
    default: 'Синие акценты, светлый фон — универсальный выбор',
    corporate: 'Глубокий синий, строгий деловой стиль',
    dark: 'Тёмный фон, яркие акценты — для конференций',
    warm: 'Янтарные тона, уютная атмосфера',
    forest: 'Зелёные акценты, экологичная тема',
  }
  return Object.entries(THEMES).map(([key, t]) => ({
    key,
    name: t.name,
    desc: descriptions[key] || '',
    swatch: [t.colors.primary, t.colors.light, t.colors.dark],
  }))
}

function bulletFontSize(items) {
  const total = items.reduce((sum, item) => sum + item.length, 0)
  if (total > 900) return 12
  if (total > 600) return 14
  if (total > 400) return 16
  if (total > 250) return 18
  return 20
}

// Apply masterShapes, masterImages and the chosen layout's decorative images
// (logo, wave) onto a slide
function applyMasterElements(slide, theme, layoutImages = []) {
  const shapes = theme.masterShapes ?? []
  const images = [...(theme.masterImages ?? []), ...layoutImages]

  for (const s of shapes) {
    const opts = {
      x: s.x, y: s.y, w: s.w, h: s.h,
    }
    if (s.fillColor) opts.fill = { color: s.fillColor }
    if (s.lineColor) opts.line = { color: s.lineColor, pt: 1 }
    else opts.line = { color: s.fillColor ?? 'FFFFFF', transparency: 100 }
    try {
      slide.addShape(s.geom === 'roundRect' ? 'roundRect' : 'rect', opts)
    } catch {
      slide.addShape('rect', opts)
    }
  }

  for (const img of images) {
    try {
      slide.addImage({ data: img.data, x: img.x, y: img.y, w: img.w, h: img.h, sizing: { type: 'contain', w: img.w, h: img.h } })
    } catch {
      // Skip unsupported image format silently
    }
  }
}

function pickProfileAsset(assets, pattern) {
  return Object.entries(assets).find(([key]) => pattern.test(key))?.[1] ?? null
}

function defineProfileMasters(pres, theme) {
  const assets = theme.brandAssets
  const logoVertical = pickProfileAsset(assets, /vertical/i)
  const logoHorizontal = pickProfileAsset(assets, /horizontal/i)
  const wave = pickProfileAsset(assets, /wave|волн/i)
  if (!logoVertical && !logoHorizontal && !wave) return null
  const width = 13.333
  const waveHeight = 0.78
  const coverWaveHeight = 3.1
  const closingWaveHeight = 1.8
  const coverObjects = [
    ...(logoVertical ? [{ image: { data: logoVertical, x: 5.78, y: 0.32, w: 1.77, h: 2.38 } }] : []),
    ...(wave ? [{ image: { data: wave, x: 0, y: 7.5 - coverWaveHeight, w: width, h: coverWaveHeight } }] : []),
  ]
  const contentObjects = [
    ...(logoHorizontal ? [{ image: { data: logoHorizontal, x: 11.62, y: 0.24, w: 1.28, h: 0.48 } }] : []),
    ...(wave ? [{ image: { data: wave, x: 0, y: 7.5 - waveHeight, w: width, h: waveHeight } }] : []),
  ]
  const closingObjects = [
    ...(logoVertical ? [{ image: { data: logoVertical, x: 5.94, y: 1.02, w: 1.45, h: 1.95 } }] : []),
    ...(wave ? [{ image: { data: wave, x: 0, y: 7.5 - closingWaveHeight, w: width, h: closingWaveHeight } }] : []),
  ]
  pres.defineSlideMaster({ title: 'BrandProfileCover', background: { color: theme.colors.dark }, objects: coverObjects })
  pres.defineSlideMaster({ title: 'BrandProfileContent', background: { color: theme.colors.light }, objects: contentObjects })
  pres.defineSlideMaster({ title: 'BrandProfileClosing', background: { color: theme.colors.light }, objects: closingObjects })
  return { cover: 'BrandProfileCover', content: 'BrandProfileContent', closing: 'BrandProfileClosing' }
}

export async function buildPptx(title, slides, theme) {
  theme = await enrichBrandTheme(theme)
  const isImportedTemplate = !!(theme.masterImages || theme.masterShapes)
  const visualAdvisor = slides.some((slide) => slide.visualAdvisor)
  const c = theme.colors
  const pres = new pptxgen()
  pres.layout = 'LAYOUT_WIDE'
  pres.defineSlideMaster({ title: 'Content', background: { color: c.light }, objects: [] })
  pres.defineSlideMaster({ title: 'TitleOnly', background: { color: c.light }, objects: [] })
  //const brandMasters = theme.brandAssets ? defineRosvodokanalMasters(pres, theme) : null
  const brandMasters = theme.brandId === 'rosvodokanal' && theme.brandAssets
    ? defineRosvodokanalMasters(pres, theme)
    : theme.brandAssets && !theme.masterImages && !theme.masterShapes
      ? defineProfileMasters(pres, theme)
      : null
  const titleFontSize = theme.titleFontSize ?? 36
  const headingFontSize = theme.headingFontSize ?? 26
  const layouts = theme.layouts ?? []
  const findLayout = (names) => layouts.find((item) => {
    const layoutName = item.name?.trim().toLowerCase() ?? ''
    return names.some((name) => layoutName === name || layoutName.startsWith(`${name} `))
  })
  const layoutFor = {
    title: findLayout(['cover', 'title slide', 'титульный слайд']) ?? layouts[0] ?? null,
    content: findLayout(['title and content', 'заголовок и объект']) ?? findLayout(['section']) ?? null,
    section: findLayout(['section']) ?? null,
  }

  // Title slide
  const titleSlide = brandMasters
    ? pres.addSlide({ masterName: brandMasters.cover })
    : pres.addSlide()
  if (!brandMasters) titleSlide.background = { color: c.dark }

  const titleImages = layoutFor.title?.images ?? []
  if (!brandMasters && isImportedTemplate && (theme.masterShapes?.length || theme.masterImages?.length || titleImages.length)) {
    // Use imported master elements on title slide
    applyMasterElements(titleSlide, theme, titleImages)
    const textColor = theme.titleColor ?? 'FFFFFF'
    const cover = layoutFor.title?.title
    titleSlide.addText(title, {
      x: cover?.x ?? theme.layout.titleX, y: cover?.y ?? 2.0, w: cover?.w ?? theme.layout.titleW, h: cover?.h ?? 1.5,
      fontSize: titleFontSize, bold: true, color: textColor, fontFace: theme.headingFont, align: 'left',
      lineSpacingMultiple: 1.1,
    })
    titleSlide.addShape('rect', {
      x: cover?.x ?? theme.layout.titleX, y: (cover?.y ?? 2.0) + (cover?.h ?? 1.5) + 0.15, w: 2.5, h: 0.06, fill: { color: c.primary },
    })
  } else if (visualAdvisor) {
    titleSlide.addShape('rect', { x: 0, y: 0, w: 13.333, h: 7.5, fill: { color: 'E2E8F0' }, line: { color: 'E2E8F0' } })
    titleSlide.addShape('rect', { x: 0, y: 0, w: 13.333, h: 7.5, fill: { color: c.primary, transparency: 88 }, line: { color: c.primary, transparency: 100 } })
    titleSlide.addText(title, {
      x: 1.1, y: 2.55, w: 11.1, h: 1.3,
      fontSize: titleFontSize, bold: true, color: c.dark, fontFace: theme.headingFont, align: 'center',
    })
  } else {
    titleSlide.addText(title, {
      x: 0.8, y: 2.5, w: 11.4, h: 1.5,
      fontSize: titleFontSize, bold: true, color: 'FFFFFF', fontFace: theme.headingFont, align: 'left',
    })
  }

  if (!brandMasters && (!isImportedTemplate || (!theme.masterShapes?.length && !theme.masterImages?.length))) {
    titleSlide.addShape('rect', {
      x: visualAdvisor ? 5.15 : 0.8, y: 4.1, w: 3, h: 0.06, fill: { color: c.primary },
    })
  }
  addPageNumber(titleSlide, 1, theme)

  slides.forEach((spec, index) => addSlide(pres, spec, theme, visualAdvisor, index + 2, headingFontSize, layoutFor, brandMasters))

  return await pres.write({ outputType: 'blob' })
}

function addPageNumber(slide, number, theme) {
  slide.addText(String(number), { x: 12.05, y: 7.02, w: 0.45, h: 0.18, fontSize: 10, color: theme.colors.muted, fontFace: theme.font, align: 'right' })
}

function addLogo(slide, theme) {
  slide.addShape('roundRect', { x: 11.45, y: 0.35, w: 1.15, h: 0.45, rectRadius: 0.06, fill: { color: theme.colors.primary }, line: { color: theme.colors.primary } })
  slide.addText('AI', { x: 11.45, y: 0.42, w: 1.15, h: 0.2, fontSize: 13, bold: true, color: 'FFFFFF', fontFace: theme.font, align: 'center' })
}

function addSlide(pres, spec, theme, visualAdvisor = false, pageNumber = 1, headingFontSize = 26, layoutFor = { title: null, content: null, section: null }, brandMasters = null) {
  const c = theme.colors
  const isImportedTemplate = !!(theme.masterImages || theme.masterShapes)
  const masterName = brandMasters
    ? (spec.type === 'closing' ? brandMasters.closing : brandMasters.content)
    : 'Content'
  const slide = pres.addSlide({ masterName })

  const layout = spec.type === 'text' ? (layoutFor.content ?? layoutFor.section) : (layoutFor.section ?? layoutFor.content)
  const layoutImages = layout?.images ?? []

  if (!brandMasters && isImportedTemplate && (theme.masterShapes?.length || theme.masterImages?.length || layoutImages.length)) {
    applyMasterElements(slide, theme, layoutImages)
  } else if (visualAdvisor) {
    slide.background = { color: 'E2E8F0' }
    slide.addShape('rect', { x: 0, y: 0, w: 13.333, h: 7.5, fill: { color: theme.colors.primary, transparency: 92 }, line: { color: theme.colors.primary, transparency: 100 } })
  }

  const titleBox = layout?.title ?? theme.layout
  const { titleX, titleY, titleW } = titleBox
  slide.addText(spec.title, {
    x: titleX, y: titleY, w: titleW, h: layout?.title?.h ?? 0.9,
    fontSize: headingFontSize, bold: true, color: c.dark, fontFace: theme.headingFont, align: 'left',
    lineSpacingMultiple: 1.0,
  })
  slide.addShape('rect', {
    x: titleX, y: titleY + (layout?.title?.h ?? 0.9) + 0.05, w: 2.5, h: 0.04, fill: { color: c.primary },
  })
  addPageNumber(slide, pageNumber, theme)

  if (spec.type === 'text') {
    textSlide(slide, spec, theme, layout?.body)
  } else if (spec.type === 'table') {
    tableSlide(slide, spec, theme)
  } else if (spec.type === 'chart') {
    chartSlide(slide, spec, theme)
  } else if (spec.type === 'comparison') {
    comparisonSlide(slide, spec, theme)
  } else if (spec.type === 'image') {
    imageSlide(slide, spec, theme)
  }
}

function textSlide(slide, spec, theme, body) {
  const c = theme.colors
  const items = spec.bullets || []
  if (items.length === 0) return
  const size = bulletFontSize(items)
  const rows = items.map((item, index) => ({
    text: item,
    options: { bullet: spec.iconBullets ? { code: spec.iconBullets[index].charCodeAt(0) } : { code: 2022 }, fontSize: size, color: c.text, fontFace: theme.font, lineSpacingMultiple: 1.3, breakLine: true },
  }))
  const contentY = body?.y ?? theme.layout.contentY
  const contentH = body ? BASE_HEIGHT - contentY - 0.5 : 5.2
  slide.addText(rows, {
    x: body?.x ?? theme.layout.contentX, y: contentY, w: body?.w ?? theme.layout.contentW, h: contentH, valign: 'top',
  })
}

function tableSlide(slide, spec, theme) {
  const c = theme.colors
  const data = spec.table
  const rows = data.rows.length + 1
  const fontSize = rows <= 8 ? 14 : rows <= 12 ? 12 : 10
  const tableRows = [
    data.headers.map((h) => ({ text: h, options: { bold: true, fontSize, color: 'FFFFFF', fill: { color: c.primary }, fontFace: theme.font } })),
    ...data.rows.map((row) => row.map((cell) => ({ text: cell, options: { fontSize, color: c.text, fontFace: theme.font } }))),
  ]
  slide.addTable(tableRows, {
    x: theme.layout.contentX, y: theme.layout.contentY, w: theme.layout.contentW,
    border: { type: 'solid', pt: 1, color: c.muted },
    rowH: 0.4,
    autoPage: true,
    fill: { color: 'FFFFFF' },
    valign: 'middle',
  })
}

function chartSlide(slide, spec, theme) {
  const c = theme.colors
  const data = spec.chart
  const chartColors = [c.primary, c.accent, c.secondary ?? c.muted, c.muted]

  const chartType = data.kind === 'pie' ? 'pie' : data.kind === 'line' ? 'line' : 'bar'
  const opts = {
    x: theme.layout.contentX, y: theme.layout.contentY, w: theme.layout.contentW, h: 5.2,
    chartColors: chartColors.slice(0, data.series.length),
    showLegend: data.kind === 'pie' || data.series.length > 1,
    legendPos: 'b',
    fontFace: theme.font,
    fontSize: 12,
    showValue: data.kind === 'pie',
    valAxisLabelColor: c.text,
    catAxisLabelColor: c.text,
  }

  if (data.kind === 'pie') {
    const pieData = data.categories.map((cat, i) => ({
      name: cat,
      value: data.series[0].values[i] ?? 0,
    }))
    slide.addChart('pie', pieData, opts)
  } else {
    const seriesData = data.series.map((s) => ({
      name: s.name,
      labels: data.categories,
      values: s.values,
    }))
    slide.addChart(chartType, seriesData, opts)
  }
}

function comparisonSlide(slide, spec, theme) {
  const c = theme.colors
  const data = spec.comparison
  const gap = 0.4
  const colW = (theme.layout.contentW - gap) / 2
  const leftX = theme.layout.contentX
  const rightX = leftX + colW + gap

  slide.addText(data.left_title, {
    x: leftX, y: theme.layout.contentY, w: colW, h: 0.6,
    fontSize: 20, bold: true, color: 'FFFFFF', fontFace: theme.font, align: 'center',
    fill: { color: c.primary },
  })
  slide.addText(
    (data.left_items || []).map((item) => ({ text: item, options: { bullet: true, fontSize: 16, color: c.text, lineSpacingMultiple: 1.3, breakLine: true } })),
    { x: leftX, y: theme.layout.contentY + 0.7, w: colW, h: 4.3, valign: 'top' }
  )

  slide.addText(data.right_title, {
    x: rightX, y: theme.layout.contentY, w: colW, h: 0.6,
    fontSize: 20, bold: true, color: 'FFFFFF', fontFace: theme.font, align: 'center',
    fill: { color: c.accent },
  })
  slide.addText(
    (data.right_items || []).map((item) => ({ text: item, options: { bullet: true, fontSize: 16, color: c.text, lineSpacingMultiple: 1.3, breakLine: true } })),
    { x: rightX, y: theme.layout.contentY + 0.7, w: colW, h: 4.3, valign: 'top' }
  )
}

function imageSlide(slide, spec) {
  const base64 = spec.image.base64
  slide.addImage({ data: `data:image/png;base64,${base64}`, x: 2, y: 1.4, w: 9, h: 5.2, sizing: { type: 'contain', w: 9, h: 5.2 } })
}
