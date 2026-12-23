import { useEffect, useRef, useState } from 'react'
import { createAssetUrl, downloadBrandAsset, uploadBrandAsset } from '../brandProfilesApi.js'
import { saveBlob } from '../lib/saveBlob.js'

export default function BrandAssetList({ assets, profileId, onToggle, onReplace }) {
  const [urls, setUrls] = useState({})
  const [errors, setErrors] = useState({})
  const inputs = useRef({})
  const objectUrls = useRef([])

  useEffect(() => {
    let cancelled = false
    for (const asset of assets) {
      if (urls[asset.id]) continue
      if (asset.blob) {
        const url = URL.createObjectURL(asset.blob)
        objectUrls.current.push(url)
        setUrls((current) => ({ ...current, [asset.id]: url }))
      } else if (asset.fileKey) {
        createAssetUrl(asset.fileKey)
          .then((url) => !cancelled && setUrls((current) => ({ ...current, [asset.id]: url })))
          .catch(() => {})
      }
    }
    return () => {
      cancelled = true
      objectUrls.current.forEach((url) => URL.revokeObjectURL(url))
      objectUrls.current = []
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assets])

  const download = async (asset) => {
    try {
      if (asset.blob) {
        saveBlob(asset.blob, `${asset.id}.png`)
        return
      }
      if (asset.fileKey) {
        const blob = await downloadBrandAsset(asset.fileKey)
        saveBlob(blob, `${asset.id}.png`)
      }
    } catch (err) {
      setErrors((current) => ({ ...current, [asset.id]: err.message }))
    }
  }

  const replace = async (asset, file) => {
    if (!file) return
    const isPng = file.type === 'image/png'
    const isSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')
    if (!isPng && !isSvg) {
      setErrors((current) => ({ ...current, [asset.id]: 'Поддерживаются файлы PNG или SVG' }))
      return
    }
    try {
      if (asset.fileKey && profileId) {
        await uploadBrandAsset(asset.fileKey, file, file.type || 'image/png')
        const url = await createAssetUrl(asset.fileKey)
        setUrls((current) => ({ ...current, [asset.id]: url }))
      } else {
        const url = URL.createObjectURL(file)
        objectUrls.current.push(url)
        setUrls((current) => ({ ...current, [asset.id]: url }))
      }
      onReplace?.(asset.id, file)
    } catch (err) {
      setErrors((current) => ({ ...current, [asset.id]: err.message }))
    }
  }

  if (assets.length === 0) {
    return <p className="muted small">Ассеты не найдены.</p>
  }

  return (
    <div className="asset-gallery">
      {assets.map((asset) => (
        <div key={asset.id} className={`asset-card ${asset.enabled === false ? 'asset-card-off' : ''}`}>
          <label className="asset-card-head">
            <input
              type="checkbox"
              checked={asset.enabled !== false}
              onChange={() => onToggle?.(asset.id)}
            />
            <strong>{asset.label ?? asset.id}</strong>
          </label>
          <div className="asset-preview">
            {urls[asset.id] ? (
              <img src={urls[asset.id]} alt={asset.label ?? asset.id} />
            ) : (
              <span className="muted small">Загружаем…</span>
            )}
          </div>
          <span className="muted small">{asset.sublabel ?? ''}</span>
          {errors[asset.id] && <span className="small asset-error">{errors[asset.id]}</span>}
          <div className="asset-card-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => download(asset)}>
              Скачать
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => inputs.current[asset.id]?.click()}
            >
              Заменить файлом
            </button>
            <input
              type="file"
              accept="image/png,image/svg+xml"
              hidden
              ref={(el) => {
                inputs.current[asset.id] = el
              }}
              onChange={(event) => {
                replace(asset, event.target.files?.[0])
                event.target.value = ''
              }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}
