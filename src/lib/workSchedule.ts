import type { Availability, Profile } from '../types'

export const DAY_MINUTES = 1440
export const MAX_CYCLE_DAYS = 366
export const MAX_SHIFTS_PER_DAY = 4
export const MAX_OVERRIDES = 1000
export const DEFAULT_WORK_DAYS_AHEAD = 365
export const MAX_WORK_DAYS_AHEAD = 3650
export const MIN_MEETING_MINUTES = 120
export const MEETING_START = 8 * 60

export type ShiftKind = 'work' | 'duty'
export interface WorkShift {
  start: number
  duration: number
  kind: ShiftKind
}
export interface WorkOverride {
  kind: 'free' | 'leave' | 'modified'
  shifts: WorkShift[]
}
export interface WorkSchedule {
  version: 1
  startDay: string
  days: WorkShift[][]
  holidaysOff: boolean
  before: number
  after: number
  nightAfter: number
  overrides: Record<string, WorkOverride>
}
export interface TimeWindow { start: number; end: number }
// start/end are clipped to this date. Labels also need the shift's origin and actual end.
export interface WorkWindow extends TimeWindow {
  kind: ShiftKind
  fromYesterday: boolean
  shiftEnd: number
}
export interface PersonWorkDay {
  work: WorkWindow[]
  blocked: TimeWindow[]
  free: TimeWindow[]
  source: 'cycle' | 'holiday' | WorkOverride['kind']
  cycleIndex: number
}
export interface WorkProjection {
  knownCount: number
  commonFree: TimeWindow[]
  meetingWindows: TimeWindow[]
  kind: 'full' | 'partial' | null
  hasVeto: boolean
}
export interface WorkSuggestion {
  day: string
  kind: 'full' | 'partial'
  windows: TimeWindow[]
  remainingToday: boolean
}

const datePattern = /^\d{4}-\d{2}-\d{2}$/
const MS_PER_DAY = 86_400_000

// Civil dates, not elapsed local milliseconds: DST must not move a cycle by a day.
function dayNumber(day: string): number {
  return Date.parse(day + 'T00:00:00Z') / MS_PER_DAY
}
export function isDateKey(day: unknown): day is string {
  if (typeof day !== 'string' || !datePattern.test(day) || day < '1900-01-01') return false
  const n = dayNumber(day)
  return Number.isFinite(n) && new Date(n * MS_PER_DAY).toISOString().slice(0, 10) === day
}
export function addWorkDays(day: string, offset: number): string {
  return new Date((dayNumber(day) + offset) * MS_PER_DAY).toISOString().slice(0, 10)
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}
export function isValidWorkRange(value: unknown): value is number {
  return integer(value, 1, MAX_WORK_DAYS_AHEAD)
}

// History is retained. The final future day is included in both views and suggestions.
export function workRange(today: string, daysAhead = DEFAULT_WORK_DAYS_AHEAD) {
  if (!isValidWorkRange(daysAhead)) throw new RangeError('Nieprawidłowy zakres grafiku')
  return {today, daysAhead, throughDay: addWorkDays(today, daysAhead), horizon: daysAhead + 1}
}

function validShifts(value: unknown): value is WorkShift[] {
  return Array.isArray(value) && value.length <= MAX_SHIFTS_PER_DAY && value.every(
    shift => object(shift) && integer(shift.start, 0, DAY_MINUTES - 1) &&
      integer(shift.duration, 1, DAY_MINUTES) && (shift.kind === 'work' || shift.kind === 'duty'),
  )
}
export function isWorkSchedule(value: unknown): value is WorkSchedule {
  if (!object(value) || value.version !== 1 || !isDateKey(value.startDay) ||
      !Array.isArray(value.days) || value.days.length < 1 || value.days.length > MAX_CYCLE_DAYS ||
      !value.days.every(validShifts) || typeof value.holidaysOff !== 'boolean' ||
      !integer(value.before, 0, DAY_MINUTES) || !integer(value.after, 0, DAY_MINUTES) ||
      !integer(value.nightAfter, 0, DAY_MINUTES) || !object(value.overrides)) return false
  const entries = Object.entries(value.overrides)
  return entries.length <= MAX_OVERRIDES && entries.every(([day, entry]) =>
    isDateKey(day) && object(entry) && validShifts(entry.shifts) &&
    ((entry.kind === 'modified' && entry.shifts.length > 0) ||
      ((entry.kind === 'free' || entry.kind === 'leave') && entry.shifts.length === 0)),
  )
}
export function newWorkSchedule(startDay: string): WorkSchedule {
  return {
    version: 1, startDay, days: Array.from({length: 7}, () => []),
    before: 0, after: 0, nightAfter: 0, holidaysOff: false, overrides: {},
  }
}
export function shiftFromTimes(start: number, end: number, kind: ShiftKind = 'work'): WorkShift {
  return { start, duration: ((end - start + DAY_MINUTES) % DAY_MINUTES) || DAY_MINUTES, kind }
}
export function shiftEnd(shift: WorkShift): number {
  return (shift.start + shift.duration) % DAY_MINUTES
}
export type WorkPreset = 'eight' | 'three' | 'week'
export function presetDays(preset: WorkPreset): WorkShift[][] {
  const shift = (start: number, end: number) => [shiftFromTimes(start * 60, end * 60)]
  const repeat = (count: number, start: number, end: number) => Array.from({length: count}, () => shift(start, end))
  if (preset === 'eight') return [...repeat(2, 7, 19), [], ...repeat(2, 19, 7), [], [], []]
  if (preset === 'three') return [...repeat(5, 6, 14), [], [], ...repeat(5, 22, 6), [], [], ...repeat(5, 14, 22), [], []]
  return [...repeat(5, 7, 15), [], []]
}

// Gregorian Easter (Meeus/Jones/Butcher). Polish statutory named holidays:
// https://eli.gov.pl/eli/DU/2025/296/ogl (Wigilia since 2025).
// Ordinary Sundays/weekends are part of the user's cycle, not an automatic override.
export function easterSunday(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100
  const d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const base = h + l - 7 * m + 114
  return `${year}-${String(Math.floor(base / 31)).padStart(2, '0')}-${String(base % 31 + 1).padStart(2, '0')}`
}
const fixedHolidays: Record<string,string> = {
  '01-01': 'Nowy Rok',
  '01-06': 'Święto Trzech Króli',
  '05-01': 'Święto Państwowe',
  '05-03': 'Święto Konstytucji 3 Maja',
  '08-15': 'Wniebowzięcie NMP',
  '11-01': 'Wszystkich Świętych',
  '11-11': 'Narodowe Święto Niepodległości',
  '12-24': 'Wigilia Bożego Narodzenia',
  '12-25': 'Boże Narodzenie',
  '12-26': 'Drugi dzień Bożego Narodzenia',
}
export function polishHoliday(day: string): string | null {
  if (!isDateKey(day)) return null
  const year = Number(day.slice(0, 4))
  const key = day.slice(5)
  if (fixedHolidays[key] && !(key === '12-24' && year < 2025) && !(key === '01-06' && year < 2011)) return fixedHolidays[key]
  const easter = easterSunday(year)
  if (day === easter) return 'Wielkanoc'
  if (day === addWorkDays(easter, 1)) return 'Poniedziałek Wielkanocny'
  if (day === addWorkDays(easter, 49)) return 'Zielone Świątki'
  if (day === addWorkDays(easter, 60)) return 'Boże Ciało'
  return null
}
export function cycleIndex(schedule: WorkSchedule, day: string): number | null {
  if (day < schedule.startDay || !isDateKey(day)) return null
  return (dayNumber(day) - dayNumber(schedule.startDay)) % schedule.days.length
}
export function scheduledDay(schedule: WorkSchedule, day: string): { shifts: WorkShift[]; source: PersonWorkDay['source']; cycleIndex: number } | null {
  const index = cycleIndex(schedule, day)
  if (index === null) return null
  const override = schedule.overrides[day]
  if (override) return {shifts: override.shifts, source: override.kind, cycleIndex: index}
  if (schedule.holidaysOff && polishHoliday(day)) return {shifts: [], source: 'holiday', cycleIndex: index}
  return {shifts: schedule.days[index], source: 'cycle', cycleIndex: index}
}

function clip(start: number, end: number): TimeWindow | null {
  const window = {start: Math.max(0, start), end: Math.min(DAY_MINUTES, end)}
  return window.end > window.start ? window : null
}
export function mergeWindows(windows: TimeWindow[]): TimeWindow[] {
  const sorted = [...windows].sort((a,b) => a.start-b.start || a.end-b.end)
  const result: TimeWindow[] = []
  for (const window of sorted) {
    const last = result.at(-1)
    if (last && last.end >= window.start) last.end = Math.max(last.end, window.end)
    else result.push({...window})
  }
  return result
}
function complement(blocked: TimeWindow[]): TimeWindow[] {
  const result: TimeWindow[] = []
  let current = 0
  for (const window of mergeWindows(blocked)) {
    if (window.start > current) result.push({start: current, end: window.start})
    current = Math.max(current, window.end)
  }
  if (current < DAY_MINUTES) result.push({start: current, end: DAY_MINUTES})
  return result
}
export function personWorkDay(schedule: WorkSchedule | null | undefined, day: string): PersonWorkDay | null {
  return isWorkSchedule(schedule) ? projectPerson(schedule, day) : null
}

function projectPerson(schedule: WorkSchedule, day: string): PersonWorkDay | null {
  const own = scheduledDay(schedule, day)
  if (!own) return null
  const work: WorkWindow[] = []
  const blocked: TimeWindow[] = []
  // Max shift and buffer are each 24 h; previous two starts and tomorrow's start can overlap today.
  for (let offset = -2; offset <= 1; offset++) {
    const origin = scheduledDay(schedule, addWorkDays(day, offset))
    if (!origin) continue
    for (const shift of origin.shifts) {
      const start = offset * DAY_MINUTES + shift.start
      const end = start + shift.duration
      const night = shift.start + shift.duration > DAY_MINUTES
      const after = night ? Math.max(schedule.after, schedule.nightAfter) : schedule.after
      const actual = clip(start, end)
      if (actual) work.push({
        ...actual, kind: shift.kind, fromYesterday: offset < 0,
        shiftEnd: night ? shiftEnd(shift) : actual.end,
      })
      const unavailable = clip(start - schedule.before, end + after)
      if (unavailable) blocked.push(unavailable)
    }
  }
  return {
    work: work.sort((a,b) => a.start-b.start || a.end-b.end),
    blocked: mergeWindows(blocked), free: complement(blocked),
    source: own.source, cycleIndex: own.cycleIndex,
  }
}
export function workProjection(
  profiles: Profile[], availability: Availability[], day: string,
): WorkProjection {
  const known = profiles.map(p => personWorkDay(p.work_schedule, day)).filter((p): p is PersonWorkDay => p !== null)
  const ids = new Set(profiles.map(p => p.id))
  const hasVeto = availability.some(a => a.day === day && ids.has(a.user_id) && a.status === 'unavailable')
  return projectGroup(known, profiles.length, hasVeto)
}

function projectGroup(known: PersonWorkDay[], size: number, hasVeto: boolean): WorkProjection {
  const complete = size > 0 && known.length === size
  const commonFree = complete ? complement(known.flatMap(person => person.blocked)) : []
  const full = commonFree.length === 1 && commonFree[0].start === 0 && commonFree[0].end === DAY_MINUTES
  const meetingWindows = commonFree.map(w => ({start: Math.max(w.start, MEETING_START), end: w.end}))
    .filter(w => w.end - w.start >= MIN_MEETING_MINUTES)
  return {
    knownCount: known.length, commonFree, meetingWindows, hasVeto,
    kind: hasVeto ? null : full ? 'full' : meetingWindows.length ? 'partial' : null,
  }
}

// Work shifts are defined in Polish local civil time.
const warsawClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
export function warsawNow(now = new Date()): {day: string; minute: number} {
  const parts = Object.fromEntries(warsawClock.formatToParts(now).map(p => [p.type, p.value]))
  return {day: `${parts.year}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute)}
}
export function remainingMeetingWindows(windows: TimeWindow[], minute: number): TimeWindow[] {
  return windows.map(w => ({start: Math.max(w.start, minute), end: w.end}))
    .filter(w => w.end - w.start >= MIN_MEETING_MINUTES)
}

export function findWorkSuggestions(profiles: Profile[], availability: Availability[], now = warsawNow(), limit = 4, horizon = DEFAULT_WORK_DAYS_AHEAD + 1): WorkSuggestion[] {
  if (!profiles.length || limit <= 0) return []
  // Validate each schedule once, even when a long search finds no common date.
  const schedules = profiles.map(p => p.work_schedule).filter(isWorkSchedule)
  if (schedules.length !== profiles.length) return []
  const ids = new Set(profiles.map(p => p.id))
  const vetoDays = new Set(availability.filter(a => a.status === 'unavailable' && ids.has(a.user_id)).map(a => a.day))
  const result: WorkSuggestion[] = []
  const firstOffset = Math.max(0, ...schedules.map(s => dayNumber(s.startDay) - dayNumber(now.day)))
  for (let offset = firstOffset; offset < horizon && result.length < limit; offset++) {
    const day = addWorkDays(now.day, offset)
    if (vetoDays.has(day)) continue
    const known = schedules.map(s => projectPerson(s, day)).filter((p): p is PersonWorkDay => p !== null)
    const projection = projectGroup(known, profiles.length, false)
    if (!projection.kind) continue
    const windows = offset === 0 ? remainingMeetingWindows(projection.meetingWindows, now.minute) : projection.meetingWindows
    if (!windows.length) continue
    result.push({day, kind: projection.kind, windows, remainingToday: offset === 0})
  }
  return result
}
export function formatMinute(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
}
export function formatWindow(window: TimeWindow): string {
  return `${formatMinute(window.start)}–${formatMinute(window.end)}`
}
export function formatWindows(windows: TimeWindow[]): string {
  return windows.length ? windows.map(formatWindow).join(', ') : 'brak'
}

export function personalWorkLabel(day: PersonWorkDay, view: 'calendar' | 'details' = 'calendar'): string {
  const details = view === 'details'
  if (!day.work.length) {
    if (details) return 'Brak zmiany w tym dniu'
    if (day.blocked.length) return 'Bufor'
    return day.source === 'leave' ? 'Urlop' : 'Wolne'
  }
  let visible = day.work
  if (!details) {
    // Night shifts are already labelled on their start date. Keep the separate duty reminder.
    const starts = day.work.filter(w => !w.fromYesterday)
    visible = starts.length ? starts : day.work.filter(w => w.kind === 'duty')
    // This label describes the lack of a new shift. The previous night still blocks availability.
    if (!visible.length) return day.source === 'leave' ? 'Urlop' : 'Wolne'
  }
  return visible.map(w => {
    const duty = w.kind === 'duty'
    if (w.fromYesterday) {
      const label = duty ? 'Dyżur z wczoraj' : 'Nocka z wczoraj'
      return `${label} do ${formatMinute(w.end)}`
    }
    const prefix = details ? (duty ? 'Dyżur ' : 'Praca ') : (duty ? 'D ' : '')
    const range = formatWindow({start: w.start, end: w.shiftEnd})
    return prefix + range + (w.shiftEnd === w.start ? ' (24 h)' : '')
  }).join(', ')
}
