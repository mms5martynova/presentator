const TYPE_LABELS = {
  title_slide: 'титульный слайд',
  bar_chart: 'столбчатая диаграмма',
  comparison_table: 'сравнительная таблица',
  text_block: 'текстовый блок',
  process: 'процесс',
}

export function parseDeckSlides(raw) {
  if (!raw.trim()) return { error: 'Добавьте список слайдов DeckGenerator в формате JSON' }
  try {
    const slides = JSON.parse(raw)
    if (!Array.isArray(slides) || slides.length === 0) {
      return { error: 'DeckGenerator принимает непустой список слайдов' }
    }
    if (slides.length > 40) return { error: 'В презентации может быть не больше 40 слайдов' }
    return { slides }
  } catch {
    return { error: 'Список слайдов DeckGenerator должен быть корректным JSON' }
  }
}

export function validateDeckSlides(slides) {
  for (const [index, slide] of slides.entries()) {
    if (!slide || typeof slide !== 'object' || !TYPE_LABELS[slide.type]) {
      throw new Error(`Слайд ${index + 1}: укажите поддерживаемый type`)
    }
    if (!slide.data || typeof slide.data !== 'object') {
      throw new Error(`Слайд ${index + 1}: поле data должно быть объектом`)
    }
    if (!String(slide.data.title || '').trim()) {
      throw new Error(`Слайд ${index + 1}: добавьте data.title`)
    }
    if (slide.type === 'bar_chart') {
      const { categories, values } = slide.data
      if (!Array.isArray(categories) || !Array.isArray(values) || !categories.length || !values.length) {
        throw new Error(`Слайд ${index + 1}: bar_chart требует categories и values`)
      }
      if (values.some((series) => !Array.isArray(series) || series.length !== categories.length)) {
        throw new Error(`Слайд ${index + 1}: длина values должна совпадать с categories`)
      }
    }
    if (slide.type === 'comparison_table') {
      if (!Array.isArray(slide.data.header) || !Array.isArray(slide.data.rows)) {
        throw new Error(`Слайд ${index + 1}: comparison_table требует header и rows`)
      }
    }
  }
  return slides
}

export function deckSlideToSpec(slide) {
  const data = slide.data
  if (slide.type === 'title_slide') {
    return { type: 'text', title: data.title, bullets: data.subtitle ? [data.subtitle] : [] }
  }
  if (slide.type === 'bar_chart') {
    return {
      type: 'chart',
      title: data.title,
      chart: {
        kind: 'column',
        categories: data.categories,
        series: data.values.map((values, index) => ({
          name: data.series_names?.[index] || `Ряд ${index + 1}`,
          values,
        })),
      },
    }
  }
  if (slide.type === 'comparison_table') {
    return { type: 'table', title: data.title, table: { headers: data.header, rows: data.rows } }
  }
  const bullets = String(data.content || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (slide.type === 'process') {
    return { type: 'text', title: data.title, bullets: bullets.map((line, index) => `${index + 1}. ${line}`) }
  }
  if (data.footer) bullets.push(`Источник: ${data.footer}`)
  return { type: 'text', title: data.title, bullets }
}
