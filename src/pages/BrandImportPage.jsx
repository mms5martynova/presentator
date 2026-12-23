import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import BrandProfileReview, { withEnabledFlags } from '../components/BrandProfileReview.jsx'
import { createBrandProfile, listBrandProfiles, uploadBrandAsset } from '../brandProfilesApi.js'
import { listTemplates } from '../templatesApi.js'

const MAX_FILE_BYTES = 100 * 1024 * 1024

const stripKeys = (object, keys) =>
  Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)))

const STEP_LABELS = [
  ['read', 'Читаю PDF…'],
  ['colors', 'Извлекаю цвета…'],
  ['fonts', 'Извлекаю шрифты…'],
  ['assets', 'Извлекаю ассеты…'],
  ['done', 'Готово'],
]

function assetKeyFor(index, asset) {
  if (asset.variant) return `${asset.type}_${asset.variant}_${index + 1}`
  return `${asset.type}_${index + 1}`
}

export default function BrandImportPage() {
  const navigate = useNavigate()
  const [file, setFile] = useState(null)
  const [dragOver, setDragOver] = useState(false)
  const [brandName, setBrandName] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [templates, setTemplates] = useState([])
  const [running, setRunning] = useState(false)
  const [step, setStep] = useState(null)
  const [stepText, setStepText] = useState('')
  const [error, setError] = useState('')
  const [review, setReview] = useState(null)
  const [assetBlobs, setAssetBlobs] = useState([])
  const [saving, setSaving] = useState(false)
  const abortRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    listBrandProfiles()
      .catch(() => [])
      .then((profiles) => {
        if (cancelled) return profiles
      })
    listTemplates()
      .then((data) => !cancelled && setTemplates(data))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const acceptFile = (candidate) => {
    if (!candidate) return
    if (candidate.type !== 'application/pdf' && !candidate.name.toLowerCase().endsWith('.pdf')) {
      setError('Нужен файл PDF')
      return
    }
    if (candidate.size > MAX_FILE_BYTES) {
      setError('Файл больше 100 МБ')
      return
    }
    setError('')
    setFile(candidate)
    if (!brandName.trim()) {
      setBrandName(candidate.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim())
    }
  }

  const startImport = async () => {
    if (!file) return
    setRunning(true)
    setError('')
    setStep('read')
    setStepText('Читаю PDF…')
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const { parseBrandbookPdf } = await import('../lib/brandParser.js')
      const { profile, assets } = await parseBrandbookPdf(file, {
        signal: controller.signal,
        onStep: (key, text) => {
          setStep(key)
          setStepText(text ?? STEP_LABELS.find(([k]) => k === key)?.[1] ?? '')
        },
        onProgress: (key, done, total) => {
          setStepText(`${STEP_LABELS.find(([k]) => k === key)?.[1] ?? ''} ${done}/${total}`)
        },
      })
      setAssetBlobs(assets)
      setReview(withEnabledFlags(profile))
    } catch (err) {
      if (err?.name === 'AbortError') {
        setError('Импорт отменён')
      } else {
        console.error('brand import failed', err)
        setError(err.message || 'Не удалось извлечь признаки брендинга')
      }
    } finally {
      setRunning(false)
      setStep(null)
      abortRef.current = null
    }
  }

  const saveProfile = async () => {
    setSaving(true)
    setError('')
    try {
      const keptAssets = review.assets.filter((asset) => asset.enabled !== false)
      const cleanedProfile = {
        ...review,
        assets: keptAssets.map((asset) => stripKeys(asset, ['blob', 'canvas', 'fileKey'])),
        palette: {
          primary: review.palette.primary.filter((color) => color.enabled !== false).map((color) => stripKeys(color, ['enabled'])),
          secondary: review.palette.secondary.filter((color) => color.enabled !== false).map((color) => stripKeys(color, ['enabled'])),
        },
        rules: review.rules.filter((rule) => rule.enabled !== false).map((rule) => stripKeys(rule, ['enabled'])),
      }
      const created = await createBrandProfile({
        brandName: review.brand_name || brandName || 'Бренд из PDF',
        sourceDocument: review.source_document,
        templateId: templateId || null,
        profile: cleanedProfile,
      })

      const assetKeys = {}
      for (const [index, asset] of keptAssets.entries()) {
        const blob = asset.blob ?? assetBlobs.find((item) => item.label === asset.label)?.blob
        if (!blob) continue
        const key = assetKeyFor(index, asset)
        const path = await uploadBrandAsset(created.id, `${key}.png`, blob, 'image/png')
        assetKeys[key] = path
      }
      if (Object.keys(assetKeys).length > 0) {
        const { updateBrandProfile } = await import('../brandProfilesApi.js')
        await updateBrandProfile(created.id, {
          profile: { ...cleanedProfile, asset_keys_saved: true },
        })
      }
      navigate('/corporate-templates')
    } catch (err) {
      console.error('brand profile save failed', err)
      setError(err.message || 'Не удалось сохранить профиль')
    } finally {
      setSaving(false)
    }
  }

  const canImport = Boolean(file) && !running
  const progressIndex = step ? STEP_LABELS.findIndex(([key]) => key === step) : -1

  if (review) {
    return (
      <section className="page">
        <header className="page-header">
          <h1 className="title">Карта признаков бренда</h1>
          <p className="muted">
            Документ: {review.source_document}. Проверьте распознанные признаки и сохраните профиль.
          </p>
        </header>
        <BrandProfileReview
          value={review}
          onChange={setReview}
          onSave={saveProfile}
          saving={saving}
          error={error}
        />
      </section>
    )
  }

  return (
    <section className="page">
      <header className="page-header">
        <h1 className="title">Импорт брендбука (PDF)</h1>
        <p className="muted">
          Загрузите PDF-брендбук — Презентатор извлечёт палитру, шрифты, ассеты и правила в машиночитаемый профиль.
        </p>
      </header>

      <div className="card form">
        <div
          className={`brand-dropzone ${dragOver ? 'brand-dropzone-over' : ''}`}
          onDragOver={(event) => {
            event.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(event) => {
            event.preventDefault()
            setDragOver(false)
            acceptFile(event.dataTransfer.files?.[0])
          }}
          onClick={() => document.getElementById('brand-pdf-input')?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(event) => event.key === 'Enter' && document.getElementById('brand-pdf-input')?.click()}
        >
          {file ? (
            <span>Выбран файл: <strong>{file.name}</strong> ({Math.round(file.size / 1024)} КБ)</span>
          ) : (
            <span className="muted">Перетащите PDF-брендбук сюда или нажмите, чтобы выбрать файл (до 100 МБ)</span>
          )}
        </div>
        <input
          id="brand-pdf-input"
          type="file"
          accept="application/pdf"
          hidden
          onChange={(event) => acceptFile(event.target.files?.[0])}
        />

        <div className="grid-2">
          <label className="field">
            <span className="label">Название бренда</span>
            <input
              className="input"
              value={brandName}
              onChange={(event) => setBrandName(event.target.value)}
              placeholder="Например, Росводоканал"
            />
          </label>
          <label className="field">
            <span className="label">Привязать к шаблону (опционально)</span>
            <select className="input" value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
              <option value="">Без привязки</option>
              {templates.map((template) => (
                <option key={template.id} value={template.id}>{template.name}</option>
              ))}
            </select>
          </label>
        </div>

        {running && (
          <div className="stack">
            <div className="progress">
              <div
                className="progress-bar"
                style={{ width: `${Math.max(8, ((progressIndex + 1) / STEP_LABELS.length) * 100)}%` }}
              />
            </div>
            <p className="progress-text">{stepText || 'Готовим импорт…'}</p>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => abortRef.current?.abort()}
            >
              Отменить
            </button>
          </div>
        )}

        {error && <p className="alert alert-error">{error}</p>}

        <div className="form-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={startImport}
            disabled={!canImport}
          >
            {running ? 'Импортируем…' : 'Импортировать'}
          </button>
        </div>
      </div>
    </section>
  )
}
