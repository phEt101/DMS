import { MapContainer, TileLayer, Marker } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import MapEvents from './survey-mapevents'
import { DefaultIcon } from './utils'
import type { LocationPicker } from './useLocationPicker'
import { resolveGoogleMapsLink } from '../../services/surveys.service'
import { useState } from 'react'

export default function MapPicker({ picker, translations, height = 380, mapUrl = '', onMapUrlChange }: { picker: LocationPicker, translations?: any, height?: number, mapUrl?: string, onMapUrlChange: (url: string) => void }) {
  const t = translations?.features?.survey ?? {}
  const {
    initialCenter, initialZoom, tempPos, setTempPos, mapRef,
    searchQuery, setSearchQuery, clearSearch, doSearch,
    searchLoading, searchResults, searchError, geoError, geoLoading, showDropdown,
    selectSearchResult, locateMe,
  } = picker
  const [mapLinkLoading, setMapLinkLoading] = useState(false)
  const [mapLinkError, setMapLinkError] = useState('')
  const [mapLinkOpen, setMapLinkOpen] = useState(false)

  const handleMapUrl = (value: string) => {
    setMapLinkError('')
    onMapUrlChange(value)
    const match = value.match(/@(-?\d{1,3}\.\d+),\s*(-?\d{1,3}\.\d+)|!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)|(?:query|q|ll)=(-?\d{1,3}\.\d+),\s*(-?\d{1,3}\.\d+)|(?:^|\/)(-?\d{1,3}\.\d+),\s*(-?\d{1,3}\.\d+)(?:[/?#]|$)/i)
    if (!match) return
    const lat = Number(match[1] ?? match[3] ?? match[5] ?? match[7])
    const lng = Number(match[2] ?? match[4] ?? match[6] ?? match[8])
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return
    setTempPos({ lat, lng })
    mapRef.current?.flyTo([lat, lng], 18, { duration: 0.9 })
  }

  const pinFromLink = async () => {
    setMapLinkError('')
    const directCoords = mapUrl.match(/@(-?\d{1,3}\.\d+),\s*(-?\d{1,3}\.\d+)|!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)|(?:query|q|ll)=(-?\d{1,3}\.\d+),\s*(-?\d{1,3}\.\d+)|(?:^|\/)(-?\d{1,3}\.\d+),\s*(-?\d{1,3}\.\d+)(?:[/?#]|$)/i)
    if (directCoords) return
    setMapLinkLoading(true)
    try {
      const result = await resolveGoogleMapsLink(mapUrl) as any
      const lat = Number(result.latitude)
      const lng = Number(result.longitude)
      setTempPos({ lat, lng })
      mapRef.current?.flyTo([lat, lng], 18, { duration: 0.9 })
    } catch (error) {
      setMapLinkError(error instanceof Error ? error.message : 'ไม่สามารถอ่านพิกัดจากลิงก์นี้ได้')
    } finally {
      setMapLinkLoading(false)
    }
  }

  return (
    <div style={{ position: 'relative', height, borderRadius: 8, overflow: 'hidden' }}>
      <MapContainer center={initialCenter} zoom={initialZoom} style={{ height: '100%', width: '100%' }}>
        <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <MapEvents mapRef={mapRef} onPick={(lat, lng) => setTempPos({ lat, lng })} />
        {tempPos ? <Marker position={[tempPos.lat, tempPos.lng]} icon={DefaultIcon} /> : null}
      </MapContainer>

      {/* แถบค้นหา + ปุ่มตำแหน่ง ลอยบนแผนที่ */}
      <div style={{ position: 'absolute', top: 10, left: 10, right: 10, zIndex: 1000 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', background: '#fff', borderRadius: 8, boxShadow: '0 2px 8px rgba(0,0,0,0.25)', padding: '0 10px' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#666" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
            <input
              style={{ flex: 1, border: 'none', outline: 'none', padding: '10px 8px', fontSize: 14, background: 'transparent' }}
              placeholder={t.form?.placeholder?.searchLocation ?? 'Search place / company / address'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); void doSearch(searchQuery) } // prevent form submit
              }}
            />
            {searchQuery ? (
              <button type="button" aria-label={t.form?.actions?.clearSearch ?? 'Clear'} onClick={clearSearch}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 18, color: '#888' }}>×</button>
            ) : null}
          </div>

          {/* ปุ่มไอคอนตำแหน่งปัจจุบัน */}
          <button
            type="button"
            title="ตำแหน่งปัจจุบันของฉัน"
            aria-label="ใช้ตำแหน่งปัจจุบัน"
            onClick={locateMe}
            disabled={geoLoading}
            style={{ width: 42, height: 42, borderRadius: 8, border: 'none', background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,0.25)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: geoLoading ? 0.6 : 1 }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1a73e8" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="3" fill="#1a73e8" />
              <circle cx="12" cy="12" r="8" />
              <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
            </svg>
          </button>
        </div>

        {/* ผลการค้นหา */}
        {showDropdown && (
          <div style={{ marginTop: 6, background: '#fff', borderRadius: 8, boxShadow: '0 6px 18px rgba(0,0,0,0.25)', maxHeight: 220, overflowY: 'auto' }}>
            {searchLoading && !searchResults.length ? <div style={{ padding: 12 }}>กำลังค้นหา...</div> : null}
            {geoError ? <div style={{ padding: 12, color: '#c62828' }}>{geoError}</div> : null}
            {!searchLoading && searchError ? <div style={{ padding: 12, color: '#c62828' }}>{searchError}</div> : null}
            {searchResults.map((r, idx) => (
              <button key={idx} type="button" onClick={() => selectSearchResult(r)}
                style={{ display: 'block', width: '100%', textAlign: 'left', padding: 12, border: 'none', borderBottom: '1px solid #eee', background: 'transparent', cursor: 'pointer' }}>
                <div style={{ fontWeight: 600 }}>{r.name || String(r.display_name).split(',')[0]}</div>
                <div style={{ color: '#555', fontSize: 13 }}>{r.display_name}</div>
              </button>
            ))}
          </div>
        )}
      </div>

      <div style={{ position: 'absolute', bottom: 12, left: 12, zIndex: 900 }}>
        {mapLinkOpen && <div style={{ width: 'min(340px, calc(100vw - 80px))', marginBottom: 8, padding: 12, border: '1px solid rgba(148,163,184,.4)', borderRadius: 14, background: 'rgba(255,255,255,.97)', boxShadow: '0 8px 24px rgba(15,23,42,.2)' }}>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 6 }}>วางลิงก์ Google Maps</label>
          <input className="dms-form-input" type="url" placeholder="https://maps.app.goo.gl/..." value={mapUrl} onChange={(e) => handleMapUrl(e.target.value)} style={{ padding: '9px 10px', fontSize: 14 }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
            <button type="button" className="dms-create-btn" onClick={() => void pinFromLink()} disabled={!mapUrl.trim() || mapLinkLoading} style={{ padding: '8px 12px', fontSize: 13 }}>{mapLinkLoading ? 'กำลังหาพิกัด…' : 'ปักหมุดจากลิงก์'}</button>
            <small style={{ color: '#64748b' }}>หรือแตะบนแผนที่เพื่อปักหมุด</small>
          </div>
          {mapLinkError && <small role="alert" style={{ display: 'block', color: '#b91c1c', marginTop: 6 }}>{mapLinkError}</small>}
        </div>}
        <button type="button" aria-expanded={mapLinkOpen} onClick={() => setMapLinkOpen((open) => !open)} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 42, padding: '0 14px', border: '1px solid rgba(255,255,255,.85)', borderRadius: 999, color: '#243047', background: 'rgba(255,255,255,.97)', boxShadow: '0 4px 14px rgba(15,23,42,.22)', cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
          <span aria-hidden="true" style={{ display: 'grid', width: 25, height: 25, placeItems: 'center', borderRadius: '50%', color: '#5847df', background: '#eeebff', fontSize: 15 }}>↗</span>
          {mapLinkOpen ? 'ปิดลิงก์แผนที่' : mapUrl ? 'ลิงก์ Google Maps พร้อมแล้ว' : 'เพิ่มลิงก์ Google Maps'}
          <span aria-hidden="true">{mapLinkOpen ? '⌄' : '⌃'}</span>
        </button>
      </div>
    </div>
  )
}
