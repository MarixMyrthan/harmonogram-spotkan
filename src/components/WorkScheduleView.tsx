import { CalendarDays } from 'lucide-react'
import type { Profile } from '../types'
import { isWorkSchedule, personalWorkLabel, polishHoliday, scheduledDay } from '../lib/workSchedule'
import { useScheduleRange } from './ScheduleRange'
import { WorkDayException } from './WorkScheduleEditor'

export function OwnWorkShift({day, profile}: {day: string; profile: Profile | undefined}) {
  const {range} = useScheduleRange()
  const schedule = profile?.work_schedule
  if (!range || day > range.throughDay || !isWorkSchedule(schedule)) return null
  const entry = scheduledDay(schedule, day)
  if (!entry) return null
  return (
    <p className="work-own-detail">
      <span>Twój grafik</span>
      <strong>{personalWorkLabel(entry)}</strong>
    </p>
  )
}

export function WorkDayDetails({day, profiles, currentUserId, onProfileUpdated}: {
  day: string
  profiles: Profile[]
  currentUserId: string
  onProfileUpdated: () => Promise<void>
}) {
  const {range} = useScheduleRange()
  const holiday = polishHoliday(day)
  const own = profiles.find(profile => profile.id === currentUserId)
  if (!range || day > range.throughDay || !own || own.work_schedule === undefined) {
    return holiday ? <div className="work-holiday-detail">{holiday} • święto ustawowe</div> : null
  }

  const others = profiles.filter(profile => profile.id !== currentUserId)
  return (
    <section className="work-day-details" aria-label="Grafik pracy">
      <h3><CalendarDays size={18}/> Grafik pracy</h3>
      {holiday && <div className="work-holiday-detail">{holiday} • święto ustawowe</div>}
      {others.length > 0 && (
        <details className="work-people-details">
          <summary>Zmiany pozostałych uczestników</summary>
          <div className="work-people">
            {others.map(profile => {
              const schedule = profile.work_schedule
              const entry = isWorkSchedule(schedule) ? scheduledDay(schedule, day) : null
              return (
                <div key={profile.id} className="work-person">
                  <strong>{profile.display_name}</strong>
                  {entry ? <span>{personalWorkLabel(entry)}</span> : <small>Brak grafiku</small>}
                </div>
              )
            })}
          </div>
        </details>
      )}
      <WorkDayException profile={own} day={day} onProfileUpdated={onProfileUpdated}/>
    </section>
  )
}
