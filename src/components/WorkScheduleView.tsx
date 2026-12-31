import { rangeDateLabel, useScheduleRange } from './ScheduleRange'
import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, Clock3, ChevronRight } from 'lucide-react'
import type { Availability, Profile } from '../types'
import { longDateLabel } from '../lib/date'
import {
  findWorkSuggestions, remainingMeetingWindows, formatWindows, isWorkSchedule, personalWorkLabel, personWorkDay,
  polishHoliday, warsawNow, workProjection, type PersonWorkDay,
} from '../lib/workSchedule'
import { WorkDayException } from './WorkScheduleEditor'

export function WorkSuggestions({profiles, availability, onSelectDay}: {
  profiles: Profile[]; availability: Availability[]; onSelectDay: (day: string) => void
}) {
  const {range, failed, reload} = useScheduleRange()
  const count = profiles.filter(p => isWorkSchedule(p.work_schedule)).length
  const [now, setNow] = useState(warsawNow)
  const allConfigured = profiles.length > 0 && count === profiles.length
  useEffect(() => {
    if (!allConfigured) return
    const refresh = () => { if (document.visibilityState === 'visible') setNow(warsawNow()) }
    refresh()
    const timer = window.setInterval(refresh, 60_000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('focus', refresh) }
  }, [allConfigured])
  // Only today's time changes between ticks. Search future dates once per data or range change.
  const upcoming = useMemo(() => range ? findWorkSuggestions(profiles, availability,
    {day: range.today, minute: 0}, 5, range.horizon) : [], [profiles, availability, range])
  const suggestions = useMemo(() => {
    if (!range) return []
    const minute = now.day === range.today ? now.minute : warsawNow().minute
    return upcoming.flatMap(s => {
      if (s.day !== range.today) return [s]
      const windows = remainingMeetingWindows(s.windows, minute)
      return windows.length ? [{...s, windows}] : []
    }).slice(0, 4)
  }, [upcoming, now, range])
  if (!profiles.length || profiles.every(p => p.work_schedule === undefined)) return null
  return (
    <section className="work-suggestions" aria-labelledby="work-suggestions-title">
      <h2 id="work-suggestions-title"><CalendarDays size={17}/> Propozycje wg grafiku pracy</h2>
      {failed && <p className="work-hint" role="status">Nie udało się odświeżyć zakresu grafiku. <button type="button" className="text-button" onClick={() => void reload()}>Spróbuj ponownie</button></p>}
      {!range ? null : count < profiles.length ? (
        <p className="work-hint">Grafik ustawiony: {count}/{profiles.length} osób. Każdy może dodać swój w profilu.</p>
      ) : suggestions.length === 0 ? (
        <p className="work-hint">Według grafików i odpowiedzi nie ma wspólnego terminu do {rangeDateLabel(range.throughDay)} włącznie.</p>
      ) : (
        <>
          <div className="work-suggestion-list">
            {suggestions.map(s => (
              <button key={s.day} className="work-suggestion" type="button" onClick={() => onSelectDay(s.day)}>
                <span>
                  <strong>{longDateLabel(s.day)}</strong>
                  <small>{polishHoliday(s.day) || (s.kind === 'full' ? 'Cały dzień wolny wg grafiku' : 'Wspólne wolne godziny')}</small>
                </span>
                <span className="work-suggestion-time">{s.kind === 'full' && !s.remainingToday ? 'Cały dzień' : formatWindows(s.windows)} <ChevronRight size={16}/></span>
              </button>
            ))}
          </div>
          <p className="work-hint">Wspólne okna od 2 h między 08:00 a 24:00. To propozycje, nie odpowiedzi na spotkania.</p>
        </>
      )}
    </section>
  )
}

function sourceLabel(day: PersonWorkDay): string {
  switch (day.source) {
    case 'holiday': return 'Święto wolne wg grafiku'
    case 'leave': return 'Urlop (wyjątek)'
    case 'free': return 'Wolne (wyjątek)'
    case 'modified': return 'Zmienione godziny (wyjątek)'
    default: return `Dzień ${day.cycleIndex + 1} cyklu`
  }
}

export function WorkDayDetails({day, profiles, availability, currentUserId, onProfileUpdated}: {
  day: string; profiles: Profile[]; availability: Availability[]; currentUserId: string; onProfileUpdated: () => Promise<void>
}) {
  const {range} = useScheduleRange()
  const holiday = polishHoliday(day)
  if (!range || day > range.throughDay) {
    return holiday ? <div className="work-holiday-detail">{holiday} • święto ustawowe</div> : null
  }
  const own = profiles.find(p => p.id === currentUserId)
  const ready = profiles.some(p => p.work_schedule !== undefined)
  if (!ready && !holiday) return null
  const projection = workProjection(profiles, availability, day)
  const complete = projection.knownCount === profiles.length && profiles.length > 0
  return (
    <section className="work-day-details" aria-label="Grafik pracy">
      <h3><CalendarDays size={18}/> Grafik pracy</h3>
      {holiday && <div className="work-holiday-detail">{holiday} • święto ustawowe</div>}
      {ready && <>
        <div className="work-projection">
          {projection.kind === 'full' ? <strong>Cały dzień wolny wg grafików</strong> :
            projection.kind === 'partial' ? <strong>Wspólne wolne godziny: {formatWindows(projection.meetingWindows)}</strong> :
            !complete ? <strong>Brakuje grafików na ten dzień ({projection.knownCount}/{profiles.length})</strong> :
            projection.hasVeto ? <strong>Ktoś odpowiedział „Nie da rady”</strong> :
            <strong>Brak wspólnego okna co najmniej 2 h między 08:00 a 24:00</strong>}
          {complete && <small>Wszystkie wspólne przedziały wg grafiku: {formatWindows(projection.commonFree)}</small>}
          {!complete && projection.hasVeto && <small>Ktoś odpowiedział „Nie da rady”.</small>}
          <small>Nie jest to potwierdzenie spotkania.</small>
        </div>
        <details className="work-people-details">
          <summary>Godziny pracy uczestników ({projection.knownCount}/{profiles.length})</summary>
          <div className="work-people">
            {profiles.map(profile => {
              const individual = personWorkDay(profile.work_schedule, day)
              return <div key={profile.id} className="work-person">
                <strong>{profile.display_name}{profile.id === currentUserId ? ' (Ty)' : ''}</strong>
                {individual ? <>
                  <small>{sourceLabel(individual)}</small>
                  <span>{personalWorkLabel(individual, 'details')}</span>
                  <small><Clock3 size={13}/> Poza pracą i buforami: {formatWindows(individual.free)}</small>
                </> : <small>Brak grafiku na ten dzień</small>}
              </div>
            })}
          </div>
        </details>
        {own && <WorkDayException profile={own} day={day} onProfileUpdated={onProfileUpdated}/>}
      </>}
    </section>
  )
}
