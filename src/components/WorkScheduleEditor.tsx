import { useState } from 'react'
import { CalendarDays, Copy, Plus, Save, Trash2 } from 'lucide-react'
import type { Profile } from '../types'
import { supabase } from '../lib/supabase'
import {
  addWorkDays, DAY_MINUTES, formatMinute, isDateKey, isWorkSchedule, MAX_CYCLE_DAYS, MAX_OVERRIDES,
  MAX_SHIFTS_PER_DAY, newWorkSchedule, presetDays, scheduledDay, shiftEnd, shiftFromTimes, warsawNow,
  type WorkOverride, type WorkPreset, type WorkSchedule, type WorkShift,
} from '../lib/workSchedule'
import { longDateLabel } from '../lib/date'

const defaultShift = () => shiftFromTimes(7 * 60, 15 * 60)
const timeValue = (value: string) => {
  if (!/^\d{2}:\d{2}$/.test(value)) return null
  const [hours, minutes] = value.split(':').map(Number)
  return hours >= 0 && hours < 24 && minutes >= 0 && minutes < 60 ? hours * 60 + minutes : null
}

type Refresh = () => Promise<void>
type Saved = { updatedAt: string; refreshFailed: boolean }

// Compare the revision so an edit on a different device cannot be overwritten silently.
// Supabase already enforces own-profile updates via RLS and validates the JSON.
async function saveSchedule(profile: Profile, expected: string, value: WorkSchedule | null, refresh: Refresh): Promise<Saved> {
  if (value && !isWorkSchedule(value)) throw new Error('Sprawdź datę, długość cyklu, godziny i bufory.')
  const {data, error} = await supabase.from('profiles')
    .update({work_schedule: value})
    .eq('id', profile.id).eq('updated_at', expected)
    .select('updated_at').maybeSingle()
  if (error) throw new Error('Nie udało się zapisać grafiku. Sprawdź połączenie i spróbuj ponownie.')
  if (!data) {
    await refresh().catch(() => {})
    throw new Error('Profil zmienił się na innym urządzeniu. Zamknij edytor i otwórz go ponownie przed zapisem.')
  }
  let refreshFailed = false
  try { await refresh() } catch { refreshFailed = true }
  return {updatedAt: data.updated_at as string, refreshFailed}
}
function saveMessage(result: Saved): string {
  return result.refreshFailed ? 'Grafik zapisany. Odśwież kalendarz, aby zobaczyć zmiany.' : 'Grafik zapisany.'
}

export function ShiftRows({shifts, onChange, disabled = false, compact = false}: {
  shifts: WorkShift[]; onChange: (value: WorkShift[]) => void; disabled?: boolean; compact?: boolean
}) {
  const update = (index: number, patch: WorkShift) => onChange(shifts.map((shift, i) => i === index ? patch : shift))
  return (
    <div className="work-shift-rows">
      {shifts.length === 0 && <span className="work-free-label">Wolne</span>}
      {shifts.map((shift, index) => {
        const end = shiftEnd(shift)
        return (
          <div className="work-shift" key={index}>
            <label>
              <span>Rodzaj</span>
              <select value={shift.kind} disabled={disabled} onChange={e => update(index, {...shift, kind: e.target.value === 'duty' ? 'duty' : 'work'})}>
                <option value="work">Praca</option><option value="duty">Dyżur</option>
              </select>
            </label>
            <label>
              <span>Od</span>
              <input aria-label={`Początek zmiany ${index + 1}`} type="time" value={formatMinute(shift.start)} disabled={disabled}
                onChange={e => {const minute = timeValue(e.target.value); if (minute !== null) update(index, shiftFromTimes(minute, end, shift.kind))}} />
            </label>
            <label>
              <span>Do</span>
              <input aria-label={`Koniec zmiany ${index + 1}`} type="time" value={formatMinute(end)} disabled={disabled}
                onChange={e => {const minute = timeValue(e.target.value); if (minute !== null) update(index, shiftFromTimes(shift.start, minute, shift.kind))}} />
            </label>
            <button type="button" className="icon-button work-remove-shift" aria-label={`Usuń zmianę ${index + 1}`} disabled={disabled} onClick={() => onChange(shifts.filter((_, i) => i !== index))}><Trash2 size={16} /></button>
            {(shift.duration === DAY_MINUTES || shift.start + shift.duration >= DAY_MINUTES) && (
              <small className="work-shift-extra">{shift.duration === DAY_MINUTES ? '24 godziny' : 'Koniec następnego dnia'}</small>
            )}
          </div>
        )
      })}
      {shifts.length < MAX_SHIFTS_PER_DAY && <button className="secondary-button compact work-add-shift" type="button" disabled={disabled} onClick={() => onChange([...shifts, defaultShift()])}><Plus size={15}/> {shifts.length ? 'Dodaj zmianę' : compact ? 'Ustaw pracę / dyżur' : 'Dodaj pracę / dyżur'}</button>}
    </div>
  )
}

function CycleEditor({profile, onProfileUpdated}: {profile: Profile; onProfileUpdated: Refresh}) {
  const initial = isWorkSchedule(profile.work_schedule) ? profile.work_schedule : null
  const [draft, setDraft] = useState<WorkSchedule>(() => initial || newWorkSchedule(warsawNow().day))
  const [lengthInput, setLengthInput] = useState(String(draft.days.length))
  const [configured, setConfigured] = useState(Boolean(initial))
  const [revision, setRevision] = useState(profile.updated_at)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [preset, setPreset] = useState<WorkPreset | ''>('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const change = <K extends keyof WorkSchedule,>(key: K, value: WorkSchedule[K]) => {
    setDraft(current => ({...current, [key]: value}))
    setMessage('')
    setConfirmDelete(false)
  }
  const resize = () => {
    const n = Number(lengthInput)
    if (!Number.isInteger(n) || n < 1 || n > MAX_CYCLE_DAYS) {
      setMessage(`Podaj długość cyklu od 1 do ${MAX_CYCLE_DAYS} dni.`)
      return
    }
    if (n < draft.days.length && draft.days.slice(n).some(day => day.length > 0) &&
      !window.confirm('Skrócenie cyklu usunie zmiany z ostatnich dni. Kontynuować?')) {
      setLengthInput(String(draft.days.length)); return
    }
    change('days', Array.from({length: n}, (_, i) => draft.days[i] || []))
  }
  const applyPreset = () => {
    if (!preset) return
    if (draft.days.some(day => day.length) && !window.confirm('Zastąpić obecne dni cyklu wybranym wzorem? Wyjątki pozostaną.')) return
    const days = presetDays(preset)
    change('days', days)
    setLengthInput(String(days.length))
  }
  const setDay = (index: number, shifts: WorkShift[]) => change('days', draft.days.map((day, i) => i === index ? shifts : day))
  const removeException = (day: string) => {
    const overrides = {...draft.overrides}; delete overrides[day]; change('overrides', overrides)
  }
  const submit = async (value: WorkSchedule | null) => {
    if (busy) return
    setMessage('')
    if (value && Number(lengthInput) !== draft.days.length) {
      setMessage('Najpierw zastosuj nową długość cyklu.')
      return
    }
    setBusy(true)
    try {
      const result = await saveSchedule(profile, revision, value, onProfileUpdated)
      setRevision(result.updatedAt)
      setMessage(saveMessage(result))
      setConfigured(value !== null)
      if (!value) {
        setDraft(newWorkSchedule(warsawNow().day)); setLengthInput('7'); setConfirmDelete(false)
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Nie udało się zapisać grafiku.') }
    finally { setBusy(false) }
  }
  const overrides = Object.keys(draft.overrides).sort()
  return (
    <form className="work-editor" onSubmit={e => {e.preventDefault(); void submit(draft)}}>
      <p className="work-hint">Twój grafik i wyjątki będą widoczne dla uczestników grupy. Nie zastępują odpowiedzi na spotkania.</p>
      <div className="work-preset">
        <label>Gotowy wzór
          <select value={preset} disabled={busy} onChange={e => setPreset(e.target.value as WorkPreset | '')}>
            <option value="">Wybierz wzór</option>
            <option value="eight">8 dni • 2 dniówki, 2 nocki</option>
            <option value="three">21 dni • 3 zmiany, weekendy wolne</option>
            <option value="week">7 dni • 5 dniówek</option>
          </select>
        </label>
        <button type="button" className="secondary-button" disabled={busy || !preset} onClick={applyPreset}>Użyj wzoru</button>
      </div>
      <label>Pierwszy dzień cyklu
        <input type="date" min="1900-01-01" max="9999-12-31" required value={draft.startDay} onChange={e => change('startDay', e.target.value)} disabled={busy}/>
      </label>
      <div className="work-preset">
        <label>Długość cyklu (dni)
          <input type="number" min={1} max={MAX_CYCLE_DAYS} step={1} required value={lengthInput} onChange={e => setLengthInput(e.target.value)} disabled={busy}/>
        </label>
        <button type="button" className="secondary-button" disabled={busy || Number(lengthInput) === draft.days.length} onClick={resize}>Ustaw</button>
      </div>
      <div className="work-cycle">
        {draft.days.map((shifts, index) => (
          <div className="work-cycle-day" key={index} role="group" aria-label={`Dzień ${index + 1} cyklu`}>
            <div className="work-day-heading">
              <strong>Dzień {index + 1}</strong>
              {isDateKey(draft.startDay) && <small>{longDateLabel(addWorkDays(draft.startDay, index))}</small>}
              {index > 0 && <button type="button" disabled={busy} className="text-button work-copy-day" title="Kopiuj poprzedni dzień" onClick={() => setDay(index, draft.days[index - 1].map(s => ({...s})))}><Copy size={14}/> Kopiuj poprzedni</button>}
            </div>
            <ShiftRows shifts={shifts} onChange={value => setDay(index, value)} disabled={busy} compact/>
          </div>
        ))}
      </div>
      <p className="work-hint">Godzina końcowa wcześniejsza od początkowej oznacza koniec następnego dnia. Takie same godziny oznaczają 24 h. Pusty dzień = wolne.</p>
      <label className="work-check"><input type="checkbox" checked={draft.holidaysOff} disabled={busy} onChange={e => change('holidaysOff', e.target.checked)}/> <span>Święta ustawowe oznaczają dla mnie wolne</span></label>
      <p className="work-hint">Dotyczy polskich świąt, nie wszystkich niedziel. Ręczny wyjątek ma pierwszeństwo, a cykl nadal biegnie.</p>
      <h4>Bufory niedostępności (minuty)</h4>
      <div className="work-buffer-grid">
        {([['before','Przed pracą'], ['after','Po pracy'], ['nightAfter','Po zmianie nocnej']] as const).map(([key,label]) => (
          <label key={key}>{label}<input type="number" min={0} max={DAY_MINUTES} step={1} required disabled={busy} value={draft[key]} onChange={e => change(key, Number(e.target.value))}/></label>
        ))}
      </div>
      <p className="work-hint">Po zmianie przechodzącej przez północ stosujemy większy z buforów „Po pracy” i „Po zmianie nocnej”.</p>
      <details className="work-overrides">
        <summary>Wyjątki ({overrides.length})</summary>
        <p className="work-hint">Aby dodać wyjątek, otwórz wybrany dzień kalendarza. Usunięcia poniżej zapiszą się razem z grafikiem.</p>
        {overrides.length > 0 && <div className="work-override-list">{overrides.map(day => <div key={day}>
          <span>{longDateLabel(day)} • {draft.overrides[day].kind === 'leave' ? 'Urlop' : draft.overrides[day].kind === 'free' ? 'Wolne' : 'Zmienione godziny'}{day < draft.startDay ? ' (przed początkiem cyklu)' : ''}</span>
          <button type="button" className="icon-button" disabled={busy} aria-label={`Usuń wyjątek ${day}`} onClick={() => removeException(day)}><Trash2 size={15}/></button>
        </div>)}</div>}
      </details>
      <div className="dialog-actions">
        <button className="primary-button" disabled={busy || !isDateKey(draft.startDay)}><Save size={17}/> {busy ? 'Zapisywanie…' : 'Zapisz grafik'}</button>
        {configured && <button type="button" className="danger-button" disabled={busy} onClick={() => confirmDelete ? void submit(null) : setConfirmDelete(true)}><Trash2 size={17}/>{confirmDelete ? 'Potwierdź usunięcie' : 'Usuń grafik'}</button>}
      </div>
      {confirmDelete && <p className="work-hint">Usunie cały grafik i wyjątki, ale nie odpowiedzi na spotkania.</p>}
      {message && <p className="form-message" role="status">{message}</p>}
    </form>
  )
}

export function WorkScheduleSettings({profile, onProfileUpdated}: {profile: Profile; onProfileUpdated: Refresh}) {
  const [open, setOpen] = useState(false)
  const schedule = isWorkSchedule(profile.work_schedule) ? profile.work_schedule : null
  return (
    <section className="settings-section work-settings">
      <h3><CalendarDays size={18}/> Harmonogram pracy</h3>
      {profile.work_schedule === undefined ? (
        <p className="work-hint">Funkcja będzie dostępna po aktualizacji bazy danych.</p>
      ) : (
        <>
          <p className="work-hint">{schedule ? `Cykl ${schedule.days.length}-dniowy od ${schedule.startDay}.` : 'Nie ustawiono grafiku.'}</p>
          <button type="button" className="secondary-button" aria-expanded={open} onClick={() => setOpen(v => !v)}>{open ? 'Zamknij edytor' : schedule ? 'Edytuj grafik' : 'Ustaw grafik'}</button>
          {open && <CycleEditor profile={profile} onProfileUpdated={onProfileUpdated}/>}
        </>
      )}
    </section>
  )
}

function DayOverrideEditor({profile, day, schedule, onProfileUpdated}: {profile: Profile; day: string; schedule: WorkSchedule; onProfileUpdated: Refresh}) {
  // Retain the revision and the full original snapshot for optimistic concurrency.
  const [snapshot, setSnapshot] = useState(schedule)
  const [revision, setRevision] = useState(profile.updated_at)
  const [kind, setKind] = useState<WorkOverride['kind']>(schedule.overrides[day]?.kind || 'free')
  const [shifts, setShifts] = useState<WorkShift[]>(() => {
    const normal = scheduledDay(schedule, day)?.shifts || []
    return normal.length ? normal.map(s => ({...s})) : [defaultShift()]
  })
  const [hasOverride, setHasOverride] = useState(Boolean(schedule.overrides[day]))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const submit = async (remove: boolean) => {
    if (busy) return
    if (!remove && kind === 'modified' && shifts.length === 0) { setMessage('Dodaj przynajmniej jedną zmianę lub wybierz wolne.'); return }
    const overrides = {...snapshot.overrides}
    if (remove) delete overrides[day]
    else overrides[day] = {kind, shifts: kind === 'modified' ? shifts : []}
    if (Object.keys(overrides).length > MAX_OVERRIDES) { setMessage('Usuń niepotrzebne wyjątki w profilu przed dodaniem następnego.'); return }
    const next = {...snapshot, overrides}
    setMessage('')
    setBusy(true)
    try {
      const result = await saveSchedule(profile, revision, next, onProfileUpdated)
      setRevision(result.updatedAt)
      setSnapshot(next)
      setHasOverride(!remove)
      setMessage(remove && !result.refreshFailed ? 'Przywrócono zwykły grafik.' : saveMessage(result))
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Nie udało się zapisać wyjątku.') }
    finally { setBusy(false) }
  }
  return (
    <form className="work-editor" onSubmit={e => {e.preventDefault(); void submit(false)}}>
      <label>Wyjątek dla tego dnia
        <select value={kind} disabled={busy} onChange={e => setKind(e.target.value as WorkOverride['kind'])}>
          <option value="free">Dodatkowe wolne</option>
          <option value="leave">Urlop</option>
          <option value="modified">Praca / dyżur / zmiana godzin</option>
        </select>
      </label>
      {kind === 'modified' && <ShiftRows shifts={shifts} onChange={setShifts} disabled={busy}/>}
      <p className="work-hint">Wyjątek zastępuje zmiany rozpoczynające się tego dnia, nie zmienia kolejnych dni cyklu. Zmiana rozpoczęta wczoraj może nadal trwać.</p>
      <div className="dialog-actions">
        <button className="primary-button" disabled={busy}><Save size={17}/>{busy ? 'Zapisywanie…' : 'Zapisz wyjątek'}</button>
        {hasOverride && <button type="button" className="secondary-button" disabled={busy} onClick={() => void submit(true)}>Przywróć cykl</button>}
      </div>
      {message && <p className="form-message" role="status">{message}</p>}
    </form>
  )
}

export function WorkDayException({profile, day, onProfileUpdated}: {profile: Profile; day: string; onProfileUpdated: Refresh}) {
  const [open, setOpen] = useState(false)
  if (!isWorkSchedule(profile.work_schedule)) return <p className="work-hint">Aby edytować swój grafik, najpierw ustaw cykl w profilu.</p>
  if (day < profile.work_schedule.startDay) return <p className="work-hint">Ten dzień jest przed początkiem Twojego cyklu.</p>
  return (
    <div className="work-exception">
      <button type="button" className="secondary-button" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        {open ? 'Zamknij wyjątek' : profile.work_schedule.overrides[day] ? 'Edytuj mój wyjątek' : 'Zmień mój grafik w tym dniu'}
      </button>
      {open && <DayOverrideEditor key={day} profile={profile} day={day} schedule={profile.work_schedule} onProfileUpdated={onProfileUpdated}/>}
    </div>
  )
}
