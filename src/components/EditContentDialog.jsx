import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import { SLIDE_TYPE_LABELS, formatDate, getSlideComments } from '../labels.js'

function toEditable(slide) {
  const editable = {
    original: slide,
    type: slide.type,
    title: slide.title ?? '',
    bullets: (slide.bullets ?? []).join('\n'),
    comments: getSlideComments(slide),
    newComment: '',
  }
  if (slide.table) {
    editable.table = {
      headers: [...slide.table.headers],
      rows: slide.table.rows.map((row) => [...row]),
    }
  }
  if (slide.chart) {
    editable.chart = {
      kind: slide.chart.kind ?? 'column',
      categories: (slide.chart.categories ?? []).join('\n'),
      series: (slide.chart.series ?? []).map((s) => ({
        name: s.name ?? '',
        values: (s.values ?? []).join('\n'),
      })),
    }
  }
  if (slide.comparison) {
    editable.comparison = {
      left_title: slide.comparison.left_title ?? '',
      right_title: slide.comparison.right_title ?? '',
      left_items: (slide.comparison.left_items ?? []).join('\n'),
      right_items: (slide.comparison.right_items ?? []).join('\n'),
    }
  }
  return editable
}

function toLines(value) {
  return value.split('\n').map((line) => line.trim()).filter(Boolean)
}

function toNumber(value) {
  const n = Number(String(value).trim().replace(/\s+/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

function toRequestSlide(editable) {
  const slide = {
    ...editable.original,
    type: editable.type,
    title: editable.title.trim() || 'Без названия',
    bullets: toLines(editable.bullets),
  }
  if (editable.table) {
    slide.table = {
      headers: editable.table.headers.map((h) => h.trim() || ' '),
      rows: editable.table.rows.map((row) => row.map((cell) => cell.trim() || ' ')),
    }
  }
  if (editable.chart) {
    slide.chart = {
      kind: editable.chart.kind,
      categories: toLines(editable.chart.categories),
      series: editable.chart.series.map((s) => ({
        name: s.name.trim() || 'Ряд',
        values: toLines(s.values).map(toNumber),
      })),
    }
  }
  if (editable.comparison) {
    slide.comparison = {
      left_title: editable.comparison.left_title.trim() || 'Вариант A',
      right_title: editable.comparison.right_title.trim() || 'Вариант B',
      left_items: toLines(editable.comparison.left_items),
      right_items: toLines(editable.comparison.right_items),
    }
  }
  const comments = editable.comments ?? []
  if (comments.length > 0) {
    slide.comments = comments
  }
  delete slide.comment
  return slide
}

export default function EditContentDialog({ task, onClose, onRebuilt }) {
  const { user } = useAuth()
  const [slides, setSlides] = useState(() => (task.outline || []).map(toEditable))
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    const onKey = (event) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const updateSlide = (index, patch) => {
    setDirty(true)
    setSlides((current) => current.map((slide, i) => (i === index ? { ...slide, ...patch } : slide)))
  }

  const removeSlide = (index) => {
    setDirty(true)
    setSlides((current) => current.filter((_, slideIndex) => slideIndex !== index))
  }

  const updateTableCell = (slideIndex, row, col, value) => {
    setDirty(true)
    setSlides((current) => current.map((slide, i) => {
      if (i !== slideIndex) return slide
      if (row === -1) {
        return { ...slide, table: { ...slide.table, headers: slide.table.headers.map((h, j) => (j === col ? value : h)) } }
      }
      return {
        ...slide,
        table: {
          ...slide.table,
          rows: slide.table.rows.map((r, ri) => (ri === row ? r.map((cell, ci) => (ci === col ? value : cell)) : r)),
        },
      }
    }))
  }

  const addTableRow = (slideIndex) => {
    setDirty(true)
    setSlides((current) => current.map((slide, i) => {
      if (i !== slideIndex) return slide
      const width = slide.table.headers.length
      return { ...slide, table: { ...slide.table, rows: [...slide.table.rows, Array.from({ length: width }, () => '')] } }
    }))
  }

  const removeTableRow = (slideIndex, row) => {
    setDirty(true)
    setSlides((current) => current.map((slide, i) => {
      if (i !== slideIndex) return slide
      return { ...slide, table: { ...slide.table, rows: slide.table.rows.filter((_, ri) => ri !== row) } }
    }))
  }

  const submit = async (event) => {
    event.preventDefault()
    if (!dirty) {
      setError('Измените хотя бы одно поле')
      return
    }
    const structured = slides.map(toRequestSlide)
    setSubmitting(true)
    setError('')
    try {
      const rebuilt = await api.rebuildTask(task.id, {
        slides: structured,
        text: '',
        slides_count: structured.length,
      })
      onRebuilt(rebuilt)
    } catch (err) {
      setError(err.message)
      setSubmitting(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal rebuild-modal card fade-in" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h2 className="subtitle">Изменить содержание</h2>
        <p className="muted small">
          Отредактируйте данные на слайдах — заголовки, пункты, таблицы, диаграммы и сравнения. Будет собрана новая
          версия презентации с вашим содержанием.
        </p>
        <form className="form rebuild-form" onSubmit={submit}>
          <div className="rebuild-form-scroll">
            {slides.map((slide, index) => (
              <div key={index} className="edit-slide-card">
                <div className="edit-slide-head">
                  <span className="rebuild-slide-index">{index + 1}</span>
                  <span className="tag">{SLIDE_TYPE_LABELS[slide.type] ?? slide.type}</span>
                  {slideComments.length > 0 && !isEditingComment && (
                    <span className="comment-badge" tabIndex={0}>
                      Комментарий
                    <span className="comment-tooltip">
                        {slide.comments.map((item, i) => (
                          <span key={i} className="comment-tooltip-item">
                            <strong>{item.author}</strong>
                            {item.created_at && <span className="comment-tooltip-date">, {formatDate(item.created_at)}</span>}
                            {': '}{item.text}
                          </span>
                        ))}
                      </span>
                    </span>
                  )}
                  <button
                    type="button"
                    className="btn btn-danger btn-small edit-slide-remove"
                    disabled={slides.length === 1}
                    onClick={() => removeSlide(index)}
                    title={slides.length === 1 ? 'В презентации должен остаться хотя бы один слайд' : 'Удалить слайд'}
                  >
                    Удалить слайд
                  </button>
                </div>

                <label className="field">
                  <span className="label">Заголовок</span>
                  <input
                    className="input"
                    value={slide.title}
                    onChange={(e) => updateSlide(index, { title: e.target.value })}
                    maxLength={200}
                  />
                </label>

                {(!slide.table && !slide.chart && !slide.comparison) && (
                  <label className="field">
                    <span className="label">Пункты (один в строке)</span>
                    <textarea
                      className="input"
                      rows={Math.max(3, slide.bullets.split('\n').length)}
                      value={slide.bullets}
                      onChange={(e) => updateSlide(index, { bullets: e.target.value })}
                    />
                  </label>
                )}

                {slide.table && (
                  <div className="field">
                    <span className="label">Таблица</span>
                    <div className="edit-grid" style={{ gridTemplateColumns: `repeat(${slide.table.headers.length}, minmax(0, 1fr))` }}>
                      {slide.table.headers.map((header, col) => (
                        <input
                          key={`h-${col}`}
                          className="input edit-cell"
                          value={header}
                          aria-label={`Столбец ${col + 1}`}
                          onChange={(e) => updateTableCell(index, -1, col, e.target.value)}
                        />
                      ))}
                      {slide.table.rows.map((row, rowIdx) => (
                        row.map((cell, col) => (
                          <input
                            key={`r${rowIdx}-c${col}`}
                            className="input edit-cell"
                            value={cell}
                            onChange={(e) => updateTableCell(index, rowIdx, col, e.target.value)}
                          />
                        ))
                      ))}
                    </div>
                    <div className="edit-table-actions">
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => addTableRow(index)}>
                        + Строка
                      </button>
                      {slide.table.rows.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-small"
                          onClick={() => removeTableRow(index, slide.table.rows.length - 1)}
                        >
                          − Строка
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {slide.chart && (
                  <div className="field">
                    <span className="label">Диаграмма</span>
                    <label className="field">
                      <span className="hint">Категории (одна в строке)</span>
                      <textarea
                        className="input"
                        rows={Math.max(3, slide.chart.categories.split('\n').length)}
                        value={slide.chart.categories}
                        onChange={(e) => updateSlide(index, {
                          chart: { ...slide.chart, categories: e.target.value },
                        })}
                      />
                    </label>
                    {slide.chart.series.map((series, sIdx) => (
                      <label className="field" key={sIdx}>
                        <span className="hint">Ряд {sIdx + 1}: название и значения (по одному в строке)</span>
                        <input
                          className="input"
                          value={series.name}
                          placeholder="Название ряда"
                          onChange={(e) => updateSlide(index, {
                            chart: {
                              ...slide.chart,
                              series: slide.chart.series.map((s, i) => (i === sIdx ? { ...s, name: e.target.value } : s)),
                            },
                          })}
                        />
                        <textarea
                          className="input"
                          rows={Math.max(3, series.values.split('\n').length)}
                          value={series.values}
                          onChange={(e) => updateSlide(index, {
                            chart: {
                              ...slide.chart,
                              series: slide.chart.series.map((s, i) => (i === sIdx ? { ...s, values: e.target.value } : s)),
                            },
                          })}
                        />
                      </label>
                    ))}
                  </div>
                )}

                {slide.comparison && (
                  <div className="edit-comparison">
                    <label className="field">
                      <span className="label">Левая колонка</span>
                      <input
                        className="input"
                        value={slide.comparison.left_title}
                        onChange={(e) => updateSlide(index, {
                          comparison: { ...slide.comparison, left_title: e.target.value },
                        })}
                      />
                      <textarea
                        className="input"
                        rows={Math.max(3, slide.comparison.left_items.split('\n').length)}
                        value={slide.comparison.left_items}
                        onChange={(e) => updateSlide(index, {
                          comparison: { ...slide.comparison, left_items: e.target.value },
                        })}
                      />
                    </label>
                    <label className="field">
                      <span className="label">Правая колонка</span>
                      <input
                        className="input"
                        value={slide.comparison.right_title}
                        onChange={(e) => updateSlide(index, {
                          comparison: { ...slide.comparison, right_title: e.target.value },
                        })}
                      />
                      <textarea
                        className="input"
                        rows={Math.max(3, slide.comparison.right_items.split('\n').length)}
                        value={slide.comparison.right_items}
                        onChange={(e) => updateSlide(index, {
                          comparison: { ...slide.comparison, right_items: e.target.value },
                        })}
                      />
                    </label>
                  </div>
                )}
                <label className="field">
                  <span className="label">Комментарий к слайду</span>
                  <input
                    className="input"
                    value={slide.newComment}
                    placeholder="Например: замечание/комментарий"
                    onChange={(e) => updateSlide(index, { newComment: e.target.value })}
                    maxLength={500}
                  />
                  <span className="hint">Имя автора и дата подставятся автоматически. Покажется всплывающей подсказкой справа от слайда в структуре.</span>
                  {slide.comments.length > 0 && (
                    <span className="comment-list">
                      {slide.comments.map((item, i) => (
                        <span key={i} className="comment-entry">
                          <strong>{item.author}</strong>
                          {item.created_at && <span className="muted">, {formatDate(item.created_at)}</span>}
                          {': '}{item.text}
                        </span>
                      ))}
                    </span>
                  )}
                </label>
              </div>
            ))}

            {error && <p className="alert alert-error">{error}</p>}
          </div>
          <div className="form-actions rebuild-form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Отмена
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Собираем…' : 'Собрать с новым содержанием'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
