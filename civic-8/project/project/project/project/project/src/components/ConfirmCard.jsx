// ConfirmCard: review and correct the extracted draft before registering.
import { useState } from 'react';
import { MapPin, Home, Flag, Quote, AlertCircle, Users, Navigation } from 'lucide-react';
import api from '@/api/client';
import { makeT } from '@/i18n';

const CATEGORIES = ['POTHOLE', 'GARBAGE', 'STREETLIGHT'];
const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH'];

const CATEGORY_ICONS = {
  POTHOLE: '🛣️',
  GARBAGE: '🗑️',
  STREETLIGHT: '💡',
};

export default function ConfirmCard({ draft, onConfirm, onSpeakAgain, onSupport, onFiled, busy, lang }) {
  const t = makeT(lang);
  const [category, setCategory] = useState(draft.category || '');
  const [location, setLocation] = useState(draft.locationText || '');
  const [severity, setSeverity] = useState(draft.severity || 'MEDIUM');
  const [showCatError, setShowCatError] = useState(false);
  const [coords, setCoords] = useState(null); // { lat, lng } when a GPS fix backs the location
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoError, setGeoError] = useState(null); // 'denied' | 'unavailable' | 'timeout' | 'outside'
  const [distanceDupes, setDistanceDupes] = useState([]);
  // Detect user corrections (draft_corrected telemetry): initial values vs submitted values.
  const initial = { category: draft.category || '', location: draft.locationText || '', severity: draft.severity || 'MEDIUM' };

  // GPS -> fill the location, resolve the nearest area, re-check duplicates by distance.
  const useMyLocation = () => {
    setGeoError(null);
    if (!('geolocation' in navigator)) { setGeoError('unavailable'); return; }
    setGeoBusy(true);
    const done = () => setGeoBusy(false);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        done();
        const lat = Math.round(pos.coords.latitude * 1e5) / 1e5;
        const lng = Math.round(pos.coords.longitude * 1e5) / 1e5;
        setCoords({ lat, lng });
        (async () => {
          let areaName = null;
          try {
            const g = await api.geoNearest(lat, lng);
            if (g && g.inChennai) areaName = g.area;
            else setGeoError('outside');
          } catch { /* keep raw coords as the location text */ }
          if (areaName) {
            setLocation((cur) => cur.trim() || areaName);
            setGeoError(null);
          }
          try {
            const cat = category || draft.category;
            if (cat) {
              const d = await api.checkDuplicates(cat, areaName || location.trim(), lat, lng);
              setDistanceDupes(d.duplicates || []);
            }
          } catch { /* duplicate check is best-effort */ }
        })();
      },
      (err) => {
        done();
        if (err && (err.code === 1 || err.name === 'NotAllowedError')) setGeoError('denied');
        else if (err && (err.code === 3 || err.name === 'TimeoutError')) setGeoError('timeout');
        else setGeoError('unavailable');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const submit = () => {
    if (!category) {
      setShowCatError(true);
      return;
    }
    if (!location.trim()) return;
    onConfirm({ category, location_text: location.trim(), city: draft.city || 'Chennai', severity, original_text: draft.rawText, ...(coords ? { lat: coords.lat, lng: coords.lng } : {}) });
    if (onFiled) {
      const corrected = [];
      if (category !== initial.category) corrected.push('category');
      if (location.trim() !== initial.location) corrected.push('location');
      if (severity !== initial.severity) corrected.push('severity');
      if (corrected.length) onFiled(corrected);
    }
  };

  const dupes = (distanceDupes.length ? distanceDupes : draft.duplicates || []);
  return (
    <div className="card p-6 sm:p-8 animate-fade-up" aria-label={t('confirmTitle')}>
      <h2 className="text-xl sm:text-2xl font-bold mb-6">{t('confirmTitle')}</h2>

      {showCatError && (
        <div className="flex items-center gap-2 bg-danger-wash text-danger rounded-xl px-4 py-3 mb-5 text-sm font-semibold" role="alert">
          <AlertCircle size={18} /> {t('categoryMissing')}
        </div>
      )}

      {(dupes || []).length > 0 && (
        <div className="rounded-2xl bg-accent-wash border border-accent/30 p-4 mb-5" role="status">
          <div className="flex items-center gap-2 font-bold text-accent-dark mb-1"><Users size={16} /> Already reported nearby</div>
          <p className="text-sm text-ink/70 mb-3">Adding your voice raises its priority without making a new complaint.</p>
          <ul className="space-y-2">
            {dupes.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 text-sm">
                <span><span className="font-bold">{d.id}</span> · {d.location_text} · {d.distance_m != null ? `${d.distance_m} m away · ` : ''}{d.support_count + 1} {d.support_count === 0 ? 'person' : 'people'}{d.is_demo === 1 ? ' (sample)' : ''}</span>
                <button type="button" className="btn-secondary !min-h-[40px] text-sm shrink-0" disabled={busy} onClick={() => onSupport && onSupport(d.id)}>Add my voice</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {draft.needsLocation && !location.trim() && (
        <div className="flex items-center gap-2 bg-warn-wash text-warn rounded-xl px-4 py-3 mb-5 text-sm font-semibold" role="status"><MapPin size={16} /> I did not catch where this is. Type the street or area below.</div>
      )}
      {(draft.also || []).length > 0 && (
        <div className="rounded-xl bg-cream px-4 py-3 mb-5 text-sm text-ink/70" role="status">
          You also mentioned {draft.also.map((c) => t(`category${c}`)).join(' and ')}.
          File this one first, then report that next.
        </div>
      )}

      <div className="grid gap-5">
        <div>
          <label className="block text-sm font-semibold text-ink/70 mb-2" htmlFor="confirm-category">{t('confirmCategory')}</label>
          <div className="grid grid-cols-3 gap-2" id="confirm-category" role="radiogroup" aria-label={t('confirmCategory')}>
            {CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={category === c}
                onClick={() => { setCategory(c); setShowCatError(false); }}
                className={[
                  'flex flex-col items-center gap-1.5 rounded-2xl border-2 py-3.5 px-2 transition-all duration-150 min-h-[72px]',
                  category === c ? 'border-accent bg-accent-wash text-accent-dark font-bold' : 'border-ink/10 bg-white text-ink/70 hover:border-ink/30',
                ].join(' ')}
              >
                <span aria-hidden="true" className="text-xl">{CATEGORY_ICONS[c]}</span>
                <span className="text-sm">{t(`category${c}`)}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="confirm-location" className="flex items-center gap-1.5 text-sm font-semibold text-ink/70 mb-2">
            <MapPin size={15} /> {t('confirmLocation')}
          </label>
          {geoError && (
            <p className="text-sm font-semibold text-danger mb-2" role="alert">{t(`geoError${geoError.charAt(0).toUpperCase()}${geoError.slice(1)}`)}</p>
          )}
          {coords && (
            <p className="text-xs text-ink/50 mb-2" role="status">GPS: {coords.lat}, {coords.lng} (approximate area resolution, no survey boundaries)</p>
          )}
          <div className="flex gap-2">
            <input
              id="confirm-location"
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder={t('locationPlaceholder')}
              maxLength={200}
              className="flex-1 rounded-2xl border border-ink/15 bg-white px-4 py-3 text-base min-h-[48px] focus:border-accent"
            />
            <button
              type="button"
              onClick={useMyLocation}
              disabled={geoBusy || busy}
              title={t('useMyLocation')}
              className="btn-secondary !min-h-[48px] shrink-0 inline-flex items-center gap-1.5 text-sm"
            >
              <Navigation size={15} className={geoBusy ? 'animate-spin' : ''} /> {geoBusy ? '…' : t('useMyLocation')}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="confirm-city" className="flex items-center gap-1.5 text-sm font-semibold text-ink/70 mb-2">
              <Home size={15} /> {t('confirmCity')}
            </label>
            <input
              id="confirm-city"
              type="text"
              value={draft.city || 'Chennai'}
              readOnly
              className="w-full rounded-2xl border border-ink/15 bg-ink/5 px-4 py-3 text-base min-h-[48px] text-ink/70"
            />
          </div>
          <div>
            <span className="flex items-center gap-1.5 text-sm font-semibold text-ink/70 mb-2">
              <Flag size={15} /> {t('confirmSeverity')}
            </span>
            <div className="flex gap-1.5" role="radiogroup" aria-label={t('confirmSeverity')}>
              {SEVERITIES.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={severity === s}
                  onClick={() => setSeverity(s)}
                  className={[
                    'pill flex-1',
                    severity === s
                      ? s === 'HIGH' ? 'bg-danger-wash border-danger text-danger' : s === 'MEDIUM' ? 'bg-warn-wash border-warn text-warn' : 'bg-success-wash border-success text-success'
                      : 'border-ink/15 bg-white text-ink/60 hover:border-ink/30',
                  ].join(' ')}
                >
                  {t(`severity${s.charAt(0)}${s.slice(1).toLowerCase()}`)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {draft.rawText && (
          <div className="rounded-2xl bg-cream p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink/50 uppercase tracking-wide mb-1">
              <Quote size={12} /> {t('yourWords')}
            </div>
            <p className="text-[15px] italic text-ink/80">“{draft.rawText}”</p>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <button type="button" onClick={submit} disabled={busy} className="btn-primary flex-1">
            {busy ? t('registering') : t('confirmRegister')}
          </button>
          <button type="button" onClick={onSpeakAgain} disabled={busy} className="btn-secondary flex-1">
            {t('speakAgain')}
          </button>
        </div>
      </div>
    </div>
  );
}
