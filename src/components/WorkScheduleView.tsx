import { CalendarDays } from 'lucide-react'
import type { Profile } from '../types'
import { isWorkSchedule, personalWorkLabel, polishHoliday, scheduledDay } from '../lib/workSchedule'
import { useScheduleRange } from './ScheduleRange'
import { WorkDayException } from './WorkScheduleEditor'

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

  return (
    <section className="work-day-details" aria-label="Grafik pracy">
      <h3><CalendarDays size={18}/> Grafik pracy</h3>
      {holiday && <div className="work-holiday-detail">{holiday} • święto ustawowe</div>}
      <details className="work-people-details">
        <summary>Zmiany uczestników</summary>
        <div className="work-people">
          {profiles.map(profile => {
            const schedule = profile.work_schedule
            const entry = isWorkSchedule(schedule) ? scheduledDay(schedule, day) : null
            return (
              <div key={profile.id} className="work-person">
                <strong>{profile.display_name}{profile.id === currentUserId ? ' (Ty)' : ''}</strong>
                {entry ? <span>{personalWorkLabel(entry)}</span> : <small>Brak grafiku</small>}
              </div>
            )
          })}
        </div>
      </details>
      <WorkDayException profile={own} day={day} onProfileUpdated={onProfileUpdated}/>
    </section>
  )
}
