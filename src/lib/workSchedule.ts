export const DAY_MINUTES = 1440
export const MAX_CYCLE_DAYS = 366
export const MAX_SHIFTS_PER_DAY = 4
export const MAX_OVERRIDES = 1000
export const DEFAULT_WORK_DAYS_AHEAD = 365
export const MAX_WORK_DAYS_AHEAD = 3650

// Keep the version 1 JSON shape for existing profiles and older clients.
// Only legacy entries lack a user-selected shift type.
export type ShiftType = 'day' | 'afternoon' | 'night'
export const shiftNames = {
  day: 'Dniówka',
  afternoon: 'Popołudniówka',
  night: 'Nocka',
} as const

export interface WorkShift {
  start: number
  duration: number
  kind: 'work' | 'duty'
  shiftType?: ShiftType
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
  // Required by the v1 validator. Kept for round trips only.
  before: number
  after: number
  nightAfter: number
  overrides: Record<string, WorkOverride>
}

export interface PersonWorkDay {
  shifts: WorkShift[]
  source: 'cycle' | 'holiday' | WorkOverride['kind']
  cycleIndex: number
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

// The last date is inclusive. Historical shifts stay visible.
export function workRange(today: string, daysAhead = DEFAULT_WORK_DAYS_AHEAD) {
  if (!isValidWorkRange(daysAhead)) throw new RangeError('Nieprawidłowy zakres grafiku')
  return {today, daysAhead, throughDay: addWorkDays(today, daysAhead)}
}

function validShifts(value: unknown): value is WorkShift[] {
  return Array.isArray(value) && value.length <= MAX_SHIFTS_PER_DAY && value.every(
    shift => object(shift) && integer(shift.start, 0, DAY_MINUTES - 1) &&
      integer(shift.duration, 1, DAY_MINUTES) && (shift.kind === 'work' || shift.kind === 'duty') &&
      (shift.shiftType === undefined || isShiftType(shift.shiftType)),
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

export function isShiftType(value: unknown): value is ShiftType {
  return value === 'day' || value === 'afternoon' || value === 'night'
}

// The old API stores start and duration. Convert only on input/output.
export function shiftFromTimes(start: number, end: number, shiftType: ShiftType): WorkShift {
  const duration = end > start ? end - start : DAY_MINUTES - start + end
  return {start, duration, kind: 'work', shiftType}
}
export function shiftEnd(shift: WorkShift): number {
  return (shift.start + shift.duration) % DAY_MINUTES
}

export function shiftTypeOf(shift: WorkShift): ShiftType {
  if (shift.shiftType) return shift.shiftType
  // Older schedules only recorded times. Never relabel an explicit selection.
  if (shift.start + shift.duration > DAY_MINUTES || shift.start >= 18 * 60 || shift.start < 4 * 60) return 'night'
  return shift.start >= 12 * 60 ? 'afternoon' : 'day'
}

const initialHours: Record<ShiftType, [number, number]> = {
  day: [7, 15], afternoon: [15, 23], night: [23, 7],
}

export function shiftForSelection(type: ShiftType, days: WorkShift[][]): WorkShift {
  // Suggest this person's hours when the same shift appears again in the cycle.
  for (const shifts of days) {
    const match = shifts.find(s => s.kind === 'work' && shiftTypeOf(s) === type)
    if (match) return {...match, shiftType: type}
  }
  const [start, end] = initialHours[type]
  return shiftFromTimes(start * 60, end * 60, type)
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
export function scheduledDay(schedule: WorkSchedule, day: string): PersonWorkDay | null {
  const index = cycleIndex(schedule, day)
  if (index === null) return null
  const override = schedule.overrides[day]
  if (override) return {shifts: override.shifts, source: override.kind, cycleIndex: index}
  if (schedule.holidaysOff && polishHoliday(day)) return {shifts: [], source: 'holiday', cycleIndex: index}
  return {shifts: schedule.days[index], source: 'cycle', cycleIndex: index}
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

export function formatMinute(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
}

function shiftName(shift: WorkShift): string {
  return shift.kind === 'duty' ? 'Dyżur' : shiftNames[shiftTypeOf(shift)]
}

export function shiftLabel(shift: WorkShift): string {
  return `${shiftName(shift)} (${formatMinute(shift.start)}–${formatMinute(shiftEnd(shift))})`
}

export function personalWorkLabel(day: PersonWorkDay): string {
  // A night is shown in full on its starting date only.
  if (!day.shifts.length) return day.source === 'leave' ? 'Urlop' : 'Wolne'
  return day.shifts.map(shiftLabel).join(', ')
}

const shiftCodes = {day: 'D', afternoon: 'P', night: 'N'} as const

// The month shows only the code. Give screen readers the name without the times.
export function calendarWorkMark(day: PersonWorkDay) {
  if (!day.shifts.length) return {code: 'W', name: personalWorkLabel(day)}
  const codes = day.shifts.map(shift => shiftCodes[shiftTypeOf(shift)])
  return {
    code: [...new Set(codes)].join(' '),
    name: day.shifts.map(shiftName).join(', '),
  }
}
