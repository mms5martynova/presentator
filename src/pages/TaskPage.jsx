import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, downloadResult, downloadPdfResult, getPreviewBlob } from '../api.js'
import PreviewDialog from '../components/PreviewDialog.jsx'
import RebuildDialog from '../components/RebuildDialog.jsx'
import EditContentDialog from '../components/EditContentDialog.jsx'
import QaReportDialog from '../components/QaReportDialog.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { formatDate, isActiveStatus, SLIDE_TYPE_LABELS } from '../labels.js'

export default function TaskPage() {
  const { taskId } = useParams()
  const navigate = useNavigate()
  const [task, setTask] = useState(null)
  const [error, setError] = useState('')
  const [downloadError, setDownloadError] = useState('')
  const [rebuilding, setRebuilding] = useState(false)
  const [editingContent, setEditingContent] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [qaRunning, setQaRunning] = useState(false)

  const load = useCallback(() => {
    api
      .getTask(taskId)
      .then((data) => {
        setTask(data)
        setError('')
      })
      .catch((err) => setError(err.message))
  }, [taskId])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!task || !isActiveStatus(task.status)) return undefined
    const timer = setInterval(load, 2000)
    return () => clearInterval(timer)
  }, [task, load])

  const openRebuild = () => {
    setRebuilding(true)
  }

  const download = async (format) => {
    setDownloadError('')
    try {
      if (format === 'pptx') {
        await downloadResult(task.id, task._pptx_key, task.title)
      } else if (format === 'pdf') {
        await downloadPdfResult(task._pdf_key, task.title)
      }
    } catch (err) {
      setDownloadError(err.message)
    }
  }

  if (error && !task) {
    return (
      <section className="page">
        <p className="alert alert-error">{error}</p>
        <Link to="/tasks">Вернуться к истории</Link>
      </section>
    )
  }
  if (!task) return <p className="muted">Загружаем презентацию…</p>

  return (
    <section className="page">
      <header className="page-header">
        <Link to="/tasks" className="muted small">← История</Link>
        <div className="page-title-row">
          <h1 className="title">{task.title}</h1>
          <StatusBadge status={task.status} />
          {task.ai_generated && <span className="tag tag-ai">Собрано с помощью AI</span>}
        </div>
        <p className="muted small">Создано {formatDate(task.created_at)}</p>
      </header>

      <div className="card stack">
        {isActiveStatus(task.status) && (
          <div>
            <div className="progress" aria-label="Прогресс генерации">
              <div className="progress-bar" style={{ width: `${task.progress}%` }} />
            </div>
            <p className="muted small">Готово на {task.progress}%. Страница обновится сама.</p>
          </div>
        )}
        {task.status === 'failed' && <p className="alert alert-error">{task.error}</p>}

        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!task.has_pptx}
            onClick={() => download('pptx')}
          >
            Скачать PPTX
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!task.has_pdf}
            onClick={() => setPreviewing(true)}
          >
            Предпросмотр
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!task.has_pdf}
            onClick={() => download('pdf')}
          >
            Скачать PDF
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isActiveStatus(task.status) || !(task.outline && task.outline.length)}
            onClick={() => setEditingContent(true)}
          >
            Изменить содержание
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!task.has_pptx}
            onClick={() => setQaRunning(true)}
          >
            QA-проверка брендбука
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={isActiveStatus(task.status)}
            onClick={openRebuild}
          >
            Собрать заново с изменениями
          </button>
        </div>
        {downloadError && <p className="alert alert-error">{downloadError}</p>}
      </div>

      {task.outline && (
        <section className="outline">
          <h2 className="subtitle">Структура слайдов</h2>
          <ol className="outline-list">
            {task.outline.map((slide, index) => (
              <li key={index} className="card outline-item fade-in">
                <div className="outline-head">
                  <span className="outline-number">{index + 1}</span>
                  <strong>{slide.title}</strong>
                  <span className="tag">{SLIDE_TYPE_LABELS[slide.type] ?? slide.type}</span>
                  {slide.comment && (
                    <span className="comment-badge" tabIndex={0}>
                      Комментарий
                      <span className="comment-tooltip">{slide.comment}</span>
                    </span>
                  )}
                </div>
                {slide.reasoning && <p className="muted small">{slide.reasoning}</p>}
                {slide.bullets && slide.bullets.length > 0 && (
                  <ul className="outline-bullets">
                    {slide.bullets.map((b, i) => <li key={i}>{b}</li>)}
                  </ul>
                )}
                {slide.table && (
                  <div className="outline-table-wrap">
                    <table className="outline-table">
                      <thead>
                        <tr>{slide.table.headers.map((h, i) => <th key={i}>{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {slide.table.rows.map((row, i) => (
                          <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {slide.chart && (
                  <p className="muted small">
                    Диаграмма: {slide.chart.kind || 'авто'}, {slide.chart.categories.length} категорий, {slide.chart.series.length} ряд(ов)
                  </p>
                )}
                {slide.comparison && (
                  <div className="outline-comparison">
                    <div>
                      <strong>{slide.comparison.left_title}</strong>
                      <ul>{slide.comparison.left_items.map((item, i) => <li key={i}>{item}</li>)}</ul>
                    </div>
                    <div>
                      <strong>{slide.comparison.right_title}</strong>
                      <ul>{slide.comparison.right_items.map((item, i) => <li key={i}>{item}</li>)}</ul>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      {editingContent && (
        <EditContentDialog
          task={task}
          onClose={() => setEditingContent(false)}
          onRebuilt={(rebuilt) => {
            setEditingContent(false)
            navigate(`/tasks/${rebuilt.id}`)
          }}
        />
      )}

      {rebuilding && (
        <RebuildDialog
          task={task}
          onClose={() => setRebuilding(false)}
          onRebuilt={(rebuilt) => {
            setRebuilding(false)
            navigate(`/tasks/${rebuilt.id}`)
          }}
        />
      )}


      {previewing && task._pdf_key && (
        <PreviewDialog
          title={`Предпросмотр: ${task.title}`}
          loadBlob={() => getPreviewBlob(task._pdf_key)}
          onClose={() => setPreviewing(false)}
        />
      )}

      {qaRunning && (
        <QaReportDialog task={task} onClose={() => setQaRunning(false)} />
      )}
    </section>
  )
}
