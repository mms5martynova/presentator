import { useEffect, useState } from 'react'
import { runQaCheck } from '../lib/qaChecker.js'

const STATUS_LABELS = {
  pass: 'Проверка пройдена',
  warn: 'Замечания',
  fail: 'Ошибка',
}

export default function QaReportDialog({ task, onClose }) {
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    runQaCheck(task)
      .then((data) => active && setReport(data))
      .catch((err) => active && setError(err.message))
    return () => {
      active = false
    }
  }, [task])

  useEffect(() => {
    const onKey = (event) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal modal-rebuild card fade-in" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h2 className="subtitle">QA-проверка брендбука</h2>
        {error && <p className="alert alert-error">{error}</p>}
        {!report && !error && <p className="muted">Проверяем презентацию…</p>}
        {report && (
          <>
            <p className="muted small">
              Файл «{report.fileName}» · {report.slideCount} слайдов ·{' '}
              {new Date(report.checkedAt).toLocaleString('ru-RU')}
            </p>
            <ul className="qa-check-list">
              {report.checks.map((check) => (
                <li key={check.id} className={`qa-check qa-${check.status}`}>
                  <div className="qa-check-head">
                    <strong>{check.title}</strong>
                    <span className={`tag ${check.status === 'pass' ? 'tag-success' : check.status === 'fail' ? 'tag-error' : ''}`}>
                      {STATUS_LABELS[check.status]}
                    </span>
                  </div>
                  {check.note && <p className="muted small">{check.note}</p>}
                  {check.problems?.length > 0 && (
                    <ul className="qa-problems">
                      {check.problems.map((problem, i) => (
                        <li key={i}>
                          {problem.slide ? <span className="tag">Слайд {problem.slide}</span> : null}{' '}
                          {problem.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
            <p className={`muted small ${report.ok ? 'qa-ok' : ''}`}>
              {report.ok
                ? 'Всё в порядке: файл соответствует требованиям.'
                : 'Рекомендуем исправить замечания и пересобрать презентацию.'}
            </p>
          </>
        )}
        <div className="form-actions rebuild-form-actions">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </div>
    </div>
  )
}
