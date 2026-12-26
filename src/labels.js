export const STATUS_LABELS = {
  queued: 'В очереди',
  processing: 'Генерируется',
  completed: 'Готово',
  failed: 'Ошибка',
}

export const SLIDE_TYPE_LABELS = {
  text: 'Текстовый блок',
  table: 'Таблица',
  chart: 'Диаграмма',
  comparison: 'Сравнение',
  image: 'Изображение',
}

export const isActiveStatus = (status) => status === 'queued' || status === 'processing'

export const formatDate = (value) =>
  new Date(value).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })

export const getSlideComments = (slide) => {
  const list = Array.isArray(slide.comments) && slide.comments.length > 0
    ? slide.comments
    : slide.comment
      ? [{ text: slide.comment, author: slide.comment_author, created_at: slide.comment_at }]
      : []
  return list.filter((item) => item && typeof item.text === 'string' && item.text.trim())
}
