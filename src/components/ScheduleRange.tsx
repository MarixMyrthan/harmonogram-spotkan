import { NATIVE_RESUME_EVENT } from '../lib/nativeLifecycle'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, Save } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { fromDateKey } from '../lib/date'
import { isValidWorkRange, MAX_WORK_DAYS_AHEAD, warsawNow, workRange } from '../lib/workSchedule'

type Settings = { days_ahead: number; updated_at: string }

export function rangeDateLabel(day: string) {
  return fromDateKey(day).toLocaleDateString('pl-PL', {day: 'numeric', month: 'long', year: 'numeric'})
}

export function useScheduleSettings() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [failed, setFailed] = useState(false)
  const [today, setToday] = useState(() => warsawNow().day)
  const request = useRef(0)

  // Keep the boundary current even if some participants have no schedule.
  // Local clock only. Recheck hourly for clock changes and on returning to the app.
  useEffect(() => {
    let timer: number
    const refresh = () => {
      window.clearTimeout(timer)
      if (document.visibilityState === 'hidden') return
      const now = new Date()
      const current = warsawNow(now)
      setToday(current.day)
      const remaining = (1440 - current.minute) * 60000 - now.getSeconds() * 1000 - now.getMilliseconds()
      timer = window.setTimeout(refresh, Math.min(3600000, remaining + 50))
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    window.addEventListener(NATIVE_RESUME_EVENT, refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
      window.removeEventListener(NATIVE_RESUME_EVENT, refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [])

  const reload = useCallback(async () => {
    const id = ++request.current
    try {
      const { data, error } = await supabase.from('work_schedule_settings')
        .select('days_ahead, updated_at').eq('id', 1).maybeSingle()
      if (id !== request.current) return
      if (error || !data || !isValidWorkRange(data.days_ahead)) {
        setFailed(true)
        return
      }
      setSettings(data)
      setFailed(false)
    } catch {
      if (id === request.current) setFailed(true)
    }
  }, [])

  const save = useCallback(async (days: number, version: string) => {
    if (!isValidWorkRange(days)) throw new Error('Nieprawidłowa liczba dni.')
    const { data, error } = await supabase.from('work_schedule_settings')
      .update({days_ahead: days}).eq('id', 1).eq('updated_at', version)
      .select('days_ahead, updated_at').maybeSingle()
    if (error || !data) {
      await reload()
      throw new Error('Zapis nie powiódł się. Sprawdź bieżący limit i uprawnienia.')
    }
    ++request.current
    setSettings(data)
    setFailed(false)
  }, [reload])

  const days = settings?.days_ahead
  const range = useMemo(() => days === undefined ? null : workRange(today, days), [today, days])
  return useMemo(() => ({today, range, settings, failed, reload, save}), [today, range, settings, failed, reload, save])
}

export const ScheduleSettingsContext = createContext<ReturnType<typeof useScheduleSettings> | null>(null)

export function useScheduleRange() {
  const value = useContext(ScheduleSettingsContext)
  if (!value) throw new Error('Brak ustawień kalendarza')
  return value
}

export function ScheduleRangeEditor() {
  const {range, settings, reload, save, failed} = useScheduleRange()
  const [draft, setDraft] = useState<{text: string; version: string} | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const text = draft?.text ?? String(settings?.days_ahead ?? '')
  const days = Number(text)
  const valid = isValidWorkRange(days)
  const conflict = draft && !busy && draft.version !== settings?.updated_at
  const submit = async () => {
    if (!settings || !valid || conflict || busy) return
    setBusy(true)
    setMessage('')
    try {
      await save(days, settings.updated_at)
      setDraft(null)
      setMessage('Zapisano limit dla całej grupy.')
    } catch {
      setMessage('Nie udało się zapisać limitu. Sprawdź połączenie i spróbuj ponownie.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="admin-cleanup-section" aria-labelledby="schedule-range-title">
      <div>
        <h3 id="schedule-range-title"><CalendarDays size={18}/> Zasięg grafiku pracy</h3>
        <p>Określa, na ile dni do przodu widać zmiany w kalendarzu. Zakres przesuwa się o północy czasu polskiego.</p>
      </div>
      {settings && range && (
        <form className="admin-cleanup-controls" onSubmit={event => {event.preventDefault(); void submit()}}>
          <label>
            <span>Liczba dni do przodu</span>
            <span className="admin-days-input">
              <input type="number" inputMode="numeric" min={1} max={MAX_WORK_DAYS_AHEAD} step={1} required
                disabled={busy} value={text} onChange={event => {
                  setDraft({text: event.target.value, version: draft?.version ?? settings.updated_at})
                  setMessage('')
                }}/>
              <span>{valid ? 'do ' + rangeDateLabel(workRange(range.today, days).throughDay) + ' włącznie' : 'Wpisz od 1 do ' + MAX_WORK_DAYS_AHEAD + ' dni'}</span>
            </span>
          </label>
          <button type="submit" className="secondary-button" disabled={busy || !valid || !!conflict || days === settings.days_ahead}>
            <Save size={16}/> {busy ? 'Zapisywanie…' : 'Zapisz limit'}
          </button>
        </form>
      )}
      {conflict ? <p role="alert">Limit zmieniono na innym urządzeniu. <button className="text-button" type="button" onClick={() => {setDraft(null); setMessage('')}}>Wczytaj aktualny limit</button></p>
        : message && <p role="status">{message}</p>}
      {failed && <p role="alert">Nie udało się odświeżyć limitu. <button className="text-button" type="button" onClick={() => void reload()}>Spróbuj ponownie</button></p>}
      {!settings && !failed && <p>Wczytywanie limitu…</p>}
    </section>
  )
}
