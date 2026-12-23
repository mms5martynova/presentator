import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import BrandProfileReview, { withEnabledFlags } from '../components/BrandProfileReview.jsx'
import BrandAssetList from '../components/BrandAssetList.jsx'
import {
  downloadProfileJson,
  getBrandProfile,
  updateBrandProfile,
  PROFILE_STATUS_LABELS,
} from '../brandProfilesApi.js'

export default function BrandProfilePage() {
  const { profileId } = useParams()
  const navigate = useNavigate()
  const [profile, setProfile] = useState(null)
  const [review, setReview] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    getBrandProfile(profileId)
      .then((data) => {
        if (cancelled) return
        setProfile(data)
        setReview(withEnabledFlags(data.profile))
      })
      .catch((err) => !cancelled && setError(err.message))
    return () => {
      cancelled = true
    }
  }, [profileId])

  const save = async () => {
    setSaving(true)
    setError('')
    try {
      const strip = (object, keys) =>
        Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)))
      const cleaned = {
        ...review,
        palette: {
          primary: review.palette.primary.filter((c) => c.enabled !== false).map((c) => strip(c, ['enabled'])),
          secondary: review.palette.secondary.filter((c) => c.enabled !== false).map((c) => strip(c, ['enabled'])),
        },
        rules: review.rules.filter((rule) => rule.enabled !== false).map((rule) => strip(rule, ['enabled'])),
        assets: review.assets.filter((asset) => asset.enabled !== false).map((asset) => strip(asset, ['blob', 'canvas', 'fileKey', 'enabled'])),
        status: 'parsed',
      }
      await updateBrandProfile(profileId, { brandName: review.brand_name, profile: cleaned })
      navigate('/corporate-templates')
    } catch (err) {
      setError(err.message || 'Не удалось сохранить профиль')
    } finally {
      setSaving(false)
    }
  }

  if (error && !profile) {
    return (
      <section className="page">
        <p className="alert alert-error">{error}</p>
        <Link to="/corporate-templates" className="btn btn-secondary">К списку шаблонов</Link>
      </section>
    )
  }
  if (!profile) return <p className="muted">Загружаем профиль…</p>

  return (
    <section className="page">
      <header className="page-header">
        <div className="page-title-row">
          <h1 className="title">Профиль бренда: {profile.brand_name}</h1>
          <div className="page-title-row">
            <button type="button" className="btn btn-ghost" onClick={() => downloadProfileJson(profile)}>
              Скачать JSON
            </button>
            <Link to="/corporate-templates" className="btn btn-secondary">К списку шаблонов</Link>
          </div>
        </div>
        <p className="muted">
          Документ: {profile.source_document ?? '—'} · статус «{PROFILE_STATUS_LABELS[profile.profile?.status] ?? 'Требует проверки'}»
        </p>
      </header>

      {error && <p className="alert alert-error">{error}</p>}

      <div className="stack">
        <BrandProfileReview
          value={review}
          onChange={setReview}
          profileId={profile.id}
          onSave={save}
          saving={saving}
        />
        <section className="stack">
          <h3 className="subtitle">Сохранённые ассеты</h3>
          <BrandAssetList
            assets={Object.entries(profile.asset_keys ?? {}).map(([key, fileKey]) => ({
              id: key,
              label: key,
              fileKey,
            }))}
          />
        </section>
      </div>
    </section>
  )
}
