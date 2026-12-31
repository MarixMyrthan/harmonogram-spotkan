import { useState } from 'react'
import { CalendarDays, Copy, Save, Trash2 } from 'lucide-react'
import type { Profile } from '../types'
import { supabase } from '../lib/supabase'
import {
  addWorkDays, formatMinute, isDateKey, isShiftType, isWorkSchedule, MAX_CYCLE_DAYS, MAX_OVERRIDES,
  newWorkSchedule, scheduledDay, shiftEnd, shiftForSelection, shiftFromTimes, shiftLabel, shiftNames,
  shiftTypeOf, warsawNow, type WorkSchedule, type WorkShift,
} from '../lib/workSchedule'
import { longDateLabel } from '../lib/date'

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
  if (value && !isWorkSchedule(value)) throw new Error('Sprawdź datę, długość cyklu i godziny zmian.')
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

function ShiftPicker({shifts, days, onChange, disabled}: {
  shifts: WorkShift[]
  days: WorkShift[][]
  onChange: (value: WorkShift[]) => void
  disabled: boolean
}) {
  // A single selection must not silently discard old split shifts or duties.
  if (shifts.length > 1 || shifts[0]?.kind === 'duty') {
    return (
      <div className="work-day-heading">
        <span>{shifts.map(shiftLabel).join(', ')}</span>
        <button type="button" className="text-button" disabled={disabled}
          onClick={() => onChange([])}>Zastąp wpis</button>
      </div>
    )
  }
  const shift = shifts[0]
  const type = shift ? shiftTypeOf(shift) : 'free'
  const choose = (value: string) => {
    if (value === 'free') onChange([])
    else if (isShiftType(value)) onChange([shiftForSelection(value, days)])
  }
  const changeTime = (field: 'start' | 'end', value: string) => {
    const time = timeValue(value)
    if (!shift || time === null) return
    const start = field === 'start' ? time : shift.start
    const end = field === 'end' ? time : shiftEnd(shift)
    onChange([shiftFromTimes(start, end, shiftTypeOf(shift))])
  }
  return (
    <div className="work-shift">
      <label>
        <span>Zmiana</span>
        <select value={type} disabled={disabled} onChange={event => choose(event.target.value)}>
          {Object.entries(shiftNames).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          <option value="free">Wolne</option>
        </select>
      </label>
      {shift && <>
        <label>
          <span>Od</span>
          <input required type="time" value={formatMinute(shift.start)} disabled={disabled}
            onChange={event => changeTime('start', event.target.value)}/>
        </label>
        <label>
          <span>Do</span>
          <input required type="time" value={formatMinute(shiftEnd(shift))} disabled={disabled}
            onChange={event => changeTime('end', event.target.value)}/>
        </label>
      </>}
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
      <p className="work-hint">Uczestnicy grupy widzą Twój grafik w szczegółach dnia. Dostępność na spotkania zaznaczasz osobno.</p>
      <label>Pierwszy dzień cyklu
        <input type="date" min="1900-01-01" max="9999-12-31" required value={draft.startDay} onChange={e => change('startDay', e.target.value)} disabled={busy}/>
      </label>
      <div className="work-length">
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
            <ShiftPicker shifts={shifts} days={draft.days} onChange={value => setDay(index, value)} disabled={busy}/>
          </div>
        ))}
      </div>
      <p className="work-hint">Nockę wpisz w dniu rozpoczęcia. Na przykład od 19:00 do 07:00.</p>
      <label className="work-check"><input type="checkbox" checked={draft.holidaysOff} disabled={busy} onChange={e => change('holidaysOff', e.target.checked)}/> <span>Święta ustawowe oznaczają dla mnie wolne</span></label>
      <details className="work-overrides">
        <summary>Wyjątki ({overrides.length})</summary>
        <p className="work-hint">Aby dodać wyjątek, otwórz wybrany dzień kalendarza. Usunięcia poniżej zapiszą się razem z grafikiem.</p>
        {overrides.length > 0 && <div className="work-override-list">{overrides.map(day => <div key={day}>
          <span>{longDateLabel(day)} • {draft.overrides[day].kind === 'leave' ? 'Urlop' : draft.overrides[day].kind === 'free' ? 'Wolne' : draft.overrides[day].shifts.map(shiftLabel).join(', ')}{day < draft.startDay ? ' (przed początkiem cyklu)' : ''}</span>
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
  const [shifts, setShifts] = useState(() => scheduledDay(schedule, day)?.shifts ?? [])
  const previous = snapshot.overrides[day]
  const unchangedLeave = previous?.kind === 'leave' && previous.shifts === shifts
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const submit = async (remove: boolean) => {
    if (busy || (unchangedLeave && !remove)) return
    const overrides = {...snapshot.overrides}
    if (remove) delete overrides[day]
    else if (shifts.length) overrides[day] = {kind: 'modified', shifts}
    else overrides[day] = {kind: 'free', shifts: []}
    if (Object.keys(overrides).length > MAX_OVERRIDES) { setMessage('Usuń niepotrzebne wyjątki w profilu przed dodaniem następnego.'); return }
    const next = {...snapshot, overrides}
    setMessage('')
    setBusy(true)
    try {
      const result = await saveSchedule(profile, revision, next, onProfileUpdated)
      setRevision(result.updatedAt)
      setSnapshot(next)
      setShifts(scheduledDay(next, day)?.shifts ?? [])
      setMessage(remove && !result.refreshFailed ? 'Przywrócono zwykły grafik.' : saveMessage(result))
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Nie udało się zapisać wyjątku.') }
    finally { setBusy(false) }
  }
  return (
    <form className="work-editor" onSubmit={e => {e.preventDefault(); void submit(false)}}>
      {unchangedLeave && <p className="work-hint">W tym dniu masz zapisany urlop.</p>}
      <ShiftPicker shifts={shifts} days={snapshot.days} onChange={value => {setShifts(value); setMessage('')}} disabled={busy}/>
      <p className="work-hint">Zmiana dotyczy tylko tego dnia. Pozostałe dni cyklu pozostaną bez zmian.</p>
      <div className="dialog-actions">
        <button className="primary-button" disabled={busy || unchangedLeave}><Save size={17}/>{busy ? 'Zapisywanie…' : 'Zapisz wyjątek'}</button>
        {previous && <button type="button" className="secondary-button" disabled={busy} onClick={() => void submit(true)}>Przywróć cykl</button>}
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
