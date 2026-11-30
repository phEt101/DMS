import MapPicker from './survey-formMapPicker'
import type { LocationPicker } from './useLocationPicker'
import type { PostalApi } from './usePostalCodes'

export default function LocationSection({
  locationValue,
  updateLocation,
  picker,
  postal,
  translations,
  sectionTitle,
  mapHeight,
  className,
  requiredAddress = false,
  showLatLng = true,
}: {
  locationValue: any
  updateLocation: (patch: Record<string, any>) => void
  picker: LocationPicker
  postal: PostalApi
  translations?: any
  sectionTitle?: string
  mapHeight?: number
  className?: string
  requiredAddress?: boolean
  showLatLng?: boolean
}) {
  const t = translations?.features?.survey ?? {}
  const { tempPos, confirmLocation } = picker
  const { provinces, districts, subdistricts } = postal
  // ถ้าค่าปัจจุบันไม่อยู่ในรายการ (เช่น รายการยังโหลดไม่เสร็จ) ให้เพิ่มเป็นตัวเลือกเพื่อให้ยังแสดงค่าอยู่
  const withCurrent = (list: string[] | null, current?: string | null) => {
    const arr = list ?? []
    return current && !arr.includes(current) ? [current, ...arr] : arr
  }
  const provinceOptions = withCurrent(provinces, locationValue?.province)
  const districtOptions = withCurrent(districts, locationValue?.district)
  const subdistrictOptions = withCurrent(subdistricts, locationValue?.subdistrict)
  const hasSavedCoords = !!(locationValue && locationValue.latitude && locationValue.longitude)

  return (
    <section className={`dms-pm-create-section ${className ?? ''}`.trim()}>
      <h3>{sectionTitle ?? t.form?.section?.location ?? 'Project location'}</h3>

      <MapPicker picker={picker} translations={translations} height={mapHeight} mapUrl={locationValue?.googleMapsUrl ?? ''} onMapUrlChange={(googleMapsUrl) => updateLocation({ googleMapsUrl })} />

      <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
        <button type="button" className="dms-create-btn" onClick={() => void confirmLocation()} disabled={!tempPos}>{t.form?.actions?.chooseLocation ?? 'Choose this location'}</button>
        <button
          type="button"
          className="dms-back-btn"
          onClick={() => {
            const mapUrl = String(locationValue?.googleMapsUrl ?? '').trim()
            if (mapUrl) {
              try {
                const url = new URL(mapUrl)
                if (url.protocol === 'https:' && /(^|\.)google\.[^/]+$|(^|\.)goo\.gl$|(^|\.)maps\.app$/.test(url.hostname)) {
                  window.open(url.toString(), '_blank', 'noopener,noreferrer')
                  return
                }
              } catch { /* fallback to coordinates */ }
            }
            const lat = tempPos ? tempPos.lat : locationValue?.latitude
            const lng = tempPos ? tempPos.lng : locationValue?.longitude
            if (!lat || !lng) return
            window.open(`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`, '_blank', 'noopener,noreferrer')
          }}
          disabled={!locationValue?.googleMapsUrl && !tempPos && !hasSavedCoords}
        >{locationValue?.googleMapsUrl ? 'เปิดลิงก์แผนที่' : (t.form?.actions?.openInMaps ?? 'Open in Google Maps')}</button>
      </div>

      {/* editable address fields */}
      <div style={{ marginTop: 12 }}>
        <label className="dms-form-field" data-field="address">
          <span className="dms-form-label">{t.form?.field?.address ?? 'Address'}{requiredAddress && <span className="dms-form-required" aria-hidden="true"> *</span>}</span>
          <input className="dms-form-input" required={requiredAddress} placeholder={t.form?.placeholder?.address ?? 'Address'} value={locationValue?.address ?? ''} onChange={(e) => updateLocation({ address: e.target.value })} />
        </label>

        {/* Order: province -> district -> subdistrict -> postal code */}
        <div className="dms-pm-create-grid">
          <label className="dms-form-field">
            <span className="dms-form-label">{t.form?.field?.province ?? 'Province'}</span>
            <select className="dms-form-input" value={locationValue?.province ?? ''} onChange={(e) => postal.onProvinceChange(e.target.value)}>
              <option value="">{t.form?.placeholder?.selectProvince ?? t.form?.option?.select ?? 'Select'}</option>
              {provinceOptions.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>

          <label className="dms-form-field">
            <span className="dms-form-label">{t.form?.field?.district ?? 'District'}</span>
            <select
              className="dms-form-input"
              value={locationValue?.district ?? ''}
              onChange={(e) => postal.onDistrictChange(e.target.value)}
              disabled={districtOptions.length === 0}
            >
              <option value="">{t.form?.placeholder?.selectDistrict ?? t.form?.option?.select ?? 'Select'}</option>
              {districtOptions.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
        </div>

        <div className="dms-pm-create-grid">
          <label className="dms-form-field">
            <span className="dms-form-label">{t.form?.field?.subdistrict ?? 'Subdistrict'}</span>
            <select
              className="dms-form-input"
              value={locationValue?.subdistrict ?? ''}
              onChange={(e) => postal.onSubdistrictChange(e.target.value)}
              disabled={subdistrictOptions.length === 0}
            >
              <option value="">{t.form?.placeholder?.selectSubdistrict ?? t.form?.option?.select ?? 'Select'}</option>
              {subdistrictOptions.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>

          <label className="dms-form-field">
            <span className="dms-form-label">{t.form?.field?.postalCode ?? 'Postal code'}</span>
            <input className="dms-form-input" placeholder={t.form?.placeholder?.postalCode ?? 'Postal code'} value={locationValue?.postalCode ?? ''} onChange={(e) => updateLocation({ postalCode: e.target.value })} />
          </label>
        </div>

        <div className="dms-pm-create-grid">
          <label className={`dms-form-field${showLatLng ? '' : ' dms-form-field--full'}`}>
            <span className="dms-form-label">{t.form?.field?.country ?? 'Country'}</span>
            <input className="dms-form-input" placeholder={t.form?.placeholder?.country ?? 'Country'} value={locationValue?.country ?? ''} onChange={(e) => updateLocation({ country: e.target.value })} />
          </label>
          {showLatLng && <label className="dms-form-field">
            <span className="dms-form-label">{t.form?.field?.latlng ?? 'Latitude / Longitude'}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="dms-form-input" placeholder={t.form?.placeholder?.latitude ?? 'Latitude'} value={locationValue?.latitude ?? ''} onChange={(e) => updateLocation({ latitude: Number(e.target.value) || 0 })} />
              <input className="dms-form-input" placeholder={t.form?.placeholder?.longitude ?? 'Longitude'} value={locationValue?.longitude ?? ''} onChange={(e) => updateLocation({ longitude: Number(e.target.value) || 0 })} />
            </div>
          </label>}
        </div>
      </div>
    </section>
  )
}
