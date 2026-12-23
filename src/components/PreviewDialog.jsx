import { useEffect, useState } from 'react'

export default function PreviewDialog({ title, loadBlob, onClose }) {
  const [previewUrl, setPreviewUrl] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    let objectUrl = ''

    loadBlob()
      .then((blob) => {
        if (!active) return
        objectUrl = URL.createObjectURL(blob)
        setPreviewUrl(objectUrl)
      })
      .catch((err) => {
        if (active) setError(err.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [loadBlob])

  useEffect(() => {
    const onKey = (event) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal modal-preview card fade-in" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-preview-header">
          <h2 className="subtitle">{title}</h2>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Закрыть предпросмотр">
            ×
          </button>
        </div>
        {loading && <p className="muted small">Загружаем предпросмотр…</p>}
        {error && <p className="alert alert-error">{error}</p>}
        {previewUrl && (
          <iframe className="preview-frame" src={previewUrl} title={title} />
        )}
        <div className="form-actions modal-preview-actions">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </div>
    </div>
  )
}
