import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addWorkDays, cycleIndex, easterSunday, findWorkSuggestions, formatWindow, isDateKey, isWorkSchedule,
  newWorkSchedule, personalWorkLabel, personWorkDay, polishHoliday, presetDays, scheduledDay, shiftFromTimes,
  warsawNow, workProjection, workRange, isValidWorkRange,
} from '../src/lib/workSchedule.ts'

const start = '2027-01-01'
const make = (days, extra = {}) => ({...newWorkSchedule(start), days, ...extra})
const shift = (from, to, kind = 'work') => shiftFromTimes(from * 60, to * 60, kind)
const windows = values => values.map(formatWindow)
const profile = (id, work_schedule) => ({id, work_schedule})
const row = (day, user_id, status) => ({day, user_id, status})

test('8-day shift cycle repeats with nights continuing into the next date', () => {
  const schedule = make(presetDays('eight'))
  assert.equal(schedule.days.length, 8)
  assert.deepEqual(schedule.days.map(d => d.length), [1,1,0,1,1,0,0,0])
  assert.deepEqual(windows(personWorkDay(schedule, '2027-01-01').free), ['00:00–07:00','19:00–24:00'])
  assert.deepEqual(windows(personWorkDay(schedule, '2027-01-03').free), ['00:00–24:00'])
  assert.deepEqual(windows(personWorkDay(schedule, '2027-01-04').work), ['19:00–24:00'])
  assert.deepEqual(windows(personWorkDay(schedule, '2027-01-05').work), ['00:00–07:00','19:00–24:00'])
  assert.deepEqual(windows(personWorkDay(schedule, '2027-01-06').work), ['00:00–07:00'])
  assert.deepEqual(windows(personWorkDay(schedule, '2027-01-06').free), ['07:00–24:00'])
  assert.deepEqual(windows(personWorkDay(schedule, '2027-01-07').free), ['00:00–24:00'])
  assert.equal(cycleIndex(schedule, '2027-01-09'), 0)
  assert.equal(personWorkDay(schedule, '2026-12-31'), null)
})

test('consecutive nights display full shifts on their start dates while availability stays per date', () => {
  for (const [from, to, label, until, gap] of [
    [19, 7, '19:00–07:00', '07:00', '07:00–19:00'],
    [23, 7, '23:00–07:00', '07:00', '07:00–23:00'],
    [21.5, 6.25, '21:30–06:15', '06:15', '06:15–21:30'],
  ]) {
    const schedule = make([[shift(from,to)], [shift(from,to)], [], []], {startDay:'2027-01-31'})
    const first = personWorkDay(schedule, '2027-01-31')
    const second = personWorkDay(schedule, '2027-02-01')
    const morning = personWorkDay(schedule, '2027-02-02')
    assert.equal(personalWorkLabel(first), label)
    assert.equal(personalWorkLabel(second), label)
    assert.equal(personalWorkLabel(second, 'details'), `Nocka z wczoraj do ${until}, Praca ${label}`)
    assert.equal(personalWorkLabel(morning), 'Wolne')
    assert.equal(personalWorkLabel(morning, 'details'), `Nocka z wczoraj do ${until}`)
    assert.equal(personalWorkLabel(personWorkDay(schedule, '2027-02-03')), 'Wolne')
    assert.deepEqual(windows(second.free), [gap])
    assert.deepEqual(windows(morning.free), [`${until}–24:00`])
  }
})

test('Wolne after a night shift preserves rest and partial group availability', () => {
  const night = make([[shift(23,7)], []], {nightAfter: 180})
  const day = '2027-01-02'
  const morning = personWorkDay(night, day)
  assert.equal(personalWorkLabel(morning), 'Wolne')
  assert.deepEqual(windows(morning.work), ['00:00–07:00'])
  assert.deepEqual(windows(morning.free), ['10:00–24:00'])
  const group = workProjection([profile('a', night), profile('b', make([[]]))], [], day)
  assert.equal(group.kind, 'partial')
  assert.deepEqual(windows(group.meetingWindows), ['10:00–24:00'])
})

test('a new shift or explicit leave takes precedence over Wolne after a night', () => {
  const second = '2027-01-02'
  const schedule = make([[shift(19,7)], [shift(16,21)]])
  assert.equal(personalWorkLabel(personWorkDay(schedule, second)), '16:00–21:00')
  schedule.overrides[second] = {kind: 'leave', shifts: []}
  const onLeave = personWorkDay(schedule, second)
  assert.equal(personalWorkLabel(onLeave), 'Urlop')
  assert.deepEqual(windows(onLeave.free), ['07:00–24:00'])
})

test('a shift starting at midnight is not a continuation of a night shift', () => {
  assert.equal(personalWorkLabel(personWorkDay(make([[shift(0,7)]]), start)), '00:00–07:00')
  assert.equal(personalWorkLabel(personWorkDay(make([[shift(19,0)],[]]), start)), '19:00–24:00')
})

test('21-day rotations and 7-day weekday schedules use the full cycle', () => {
  const monday = '2027-01-04'
  const three = make(presetDays('three'), {startDay: monday})
  const week = make(presetDays('week'), {startDay: monday})
  assert.equal(three.days.length, 21)
  assert.equal(week.days.length, 7)
  assert.deepEqual(windows(personWorkDay(three, monday).work), ['06:00–14:00'])
  assert.deepEqual(windows(personWorkDay(three, '2027-01-11').work), ['22:00–24:00'])
  assert.deepEqual(windows(personWorkDay(three, '2027-01-16').work), ['00:00–06:00'])
  assert.deepEqual(windows(personWorkDay(three, '2027-01-17').work), [])
  assert.deepEqual(windows(personWorkDay(three, '2027-01-18').work), ['14:00–22:00'])
  assert.deepEqual(windows(personWorkDay(three, '2027-01-25').work), ['06:00–14:00'])
  assert.deepEqual(windows(personWorkDay(week, '2027-01-09').work), [])
})

test('buffers account for previous two dates, following date, and overnight rest', () => {
  const night = make(presetDays('eight'), {before:60, after:60, nightAfter:480})
  assert.deepEqual(windows(personWorkDay(night, '2027-01-05').free), ['15:00–18:00'])
  assert.deepEqual(windows(personWorkDay(night, '2027-01-06').work), ['00:00–07:00'])
  assert.deepEqual(windows(personWorkDay(night, '2027-01-06').free), ['15:00–24:00'])
  const day = make([[shift(20,20,'duty')],[],[],[shift(3,8)]], {after:1440, before:1440})
  assert.deepEqual(windows(personWorkDay(day, '2027-01-03').blocked), ['00:00–24:00'])
  const split = make([[shift(7,11), shift(14,18,'duty')],[]])
  assert.deepEqual(windows(personWorkDay(split, start).free), ['00:00–07:00','11:00–14:00','18:00–24:00'])
  assert.equal(personWorkDay(split, start).work[1].kind, 'duty')
})

test('24h duty with non-midnight start crosses dates and never counts a full free day', () => {
  const schedule = make([[shift(7,7,'duty')],[],[]])
  assert.equal(schedule.days[0][0].duration,1440)
  assert.equal(personalWorkLabel(personWorkDay(schedule,start)), 'D 07:00–07:00 (24 h)')
  assert.equal(personalWorkLabel(personWorkDay(schedule,'2027-01-02')), 'Dyżur z wczoraj do 07:00')
  assert.deepEqual(windows(personWorkDay(schedule,start).work), ['07:00–24:00'])
  assert.deepEqual(windows(personWorkDay(schedule,'2027-01-02').work), ['00:00–07:00'])
  assert.deepEqual(windows(personWorkDay(schedule,'2027-01-03').free), ['00:00–24:00'])
  const full = make([[shift(0,0,'duty')],[]])
  assert.deepEqual(windows(personWorkDay(full,start).free), [])
})

test('named holidays are opt-in exceptions, preserve cycle phase and previous night', () => {
  assert.equal(easterSunday(2027),'2027-03-28')
  assert.equal(polishHoliday('2027-03-29'),'Poniedziałek Wielkanocny')
  assert.equal(polishHoliday('2027-05-16'),'Zielone Świątki')
  assert.equal(polishHoliday('2027-05-27'),'Boże Ciało')
  assert.equal(polishHoliday('2027-12-24'),'Wigilia Bożego Narodzenia')
  assert.equal(polishHoliday('2024-12-24'),null)
  assert.equal(polishHoliday('2027-01-03'),null)
  const schedule = make([[shift(22,6)]], {holidaysOff:true})
  const holiday = personWorkDay(schedule,'2027-01-06')
  assert.equal(holiday.source,'holiday')
  assert.deepEqual(windows(holiday.work), ['00:00–06:00'])
  assert.deepEqual(windows(personWorkDay({...schedule,holidaysOff:false},'2027-01-06').work), ['00:00–06:00','22:00–24:00'])
  const withOverride = {...schedule,overrides:{'2027-01-06':{kind:'modified',shifts:[shift(7,19,'duty')]}}}
  assert.deepEqual(windows(personWorkDay(withOverride,'2027-01-06').work), ['00:00–06:00','07:00–19:00'])
  assert.equal(cycleIndex(withOverride,'2027-01-07'),0)
  const holidayCycle=make(presetDays('week'),{startDay:'2027-01-04',holidaysOff:true})
  assert.equal(scheduledDay(holidayCycle,'2027-01-06').shifts.length,0)
  assert.equal(cycleIndex(holidayCycle,'2027-01-07'),3)
  assert.equal(scheduledDay(holidayCycle,'2027-01-07').shifts.length,1)
})

test('day override replaces only shifts starting on that date and can be removed', () => {
  const schedule = make(presetDays('eight'),{overrides:{'2027-01-05':{kind:'leave',shifts:[]}}})
  assert.equal(personWorkDay(schedule,'2027-01-05').source,'leave')
  assert.deepEqual(windows(personWorkDay(schedule,'2027-01-05').work),['00:00–07:00'])
  assert.deepEqual(windows(personWorkDay(schedule,'2027-01-06').work),[])
  const restored={...schedule,overrides:{}}
  assert.deepEqual(windows(personWorkDay(restored,'2027-01-06').work),['00:00–07:00'])
})

test('DST transitions & month/year boundaries never shift civil cycle index', () => {
  process.env.TZ='Europe/Warsaw'
  const schedule=make(presetDays('eight'),{startDay:'2027-03-26'})
  assert.equal(cycleIndex(schedule,'2027-03-28'),2)
  assert.equal(cycleIndex(schedule,'2027-03-29'),3)
  assert.equal(addWorkDays('2027-12-31',1),'2028-01-01')
  assert.equal(addWorkDays('2028-02-28',1),'2028-02-29')
  assert.equal(addWorkDays('2027-10-31',1),'2027-11-01')
  assert.equal(warsawNow(new Date('2027-03-28T01:30:00Z')).minute,210)
})

test('group projections require every schedule, distinguish full and partial, honor veto', () => {
  const a=profile('a',make([[shift(7,19)],[]]))
  const b=profile('b',make([[shift(6,14)],[]]))
  const c=profile('c',make([[shift(7,15)],[]]))
  const profiles=[a,b,c]
  const partial=workProjection(profiles,[],start)
  assert.equal(partial.kind,'partial')
  assert.deepEqual(windows(partial.commonFree),['00:00–06:00','19:00–24:00'])
  assert.deepEqual(windows(partial.meetingWindows),['19:00–24:00'])
  assert.equal(workProjection(profiles,[],'2027-01-02').kind,'full')
  const veto=workProjection(profiles,[row(start,'b','unavailable')],start)
  assert.equal(veto.kind,null)
  assert.equal(veto.hasVeto,true)
  assert.equal(workProjection(profiles,[row(start,'other','unavailable')],start).kind,'partial')
  assert.equal(workProjection([a,profile('b',null)],[],start).kind,null)
  assert.equal(workProjection([a,profile('b',make([[]],{startDay:'2027-01-02'}))],[],start).kind,null)
  const nightOnly=workProjection([profile('a',make([[shift(8,0)]]))],[],start)
  assert.deepEqual(windows(nightOnly.commonFree), ['00:00–08:00'])
  assert.equal(nightOnly.kind,null)
})

test('suggestions do not show past time, vetoed days, or windows shorter than two hours', () => {
  const p=profile('a',make([[shift(7,19)],[],[]]))
  const dates=findWorkSuggestions([p],[row('2027-01-02','a','unavailable')],{day:start,minute:23*60},4,4)
  assert.deepEqual(dates.map(d=>d.day),['2027-01-03','2027-01-04'])
  assert.equal(dates[0].kind,'full')
  const today=findWorkSuggestions([p],[],{day:start,minute:20*60},1,1)[0]
  assert.deepEqual(windows(today.windows),['20:00–24:00'])
  assert.equal(today.remainingToday,true)
  assert.deepEqual(findWorkSuggestions([p,profile('b',undefined)],[],{day:start,minute:0}),[])
  const tooShort=profile('a',make([[shift(0,23)]]))
  assert.equal(workProjection([tooShort],[],start).kind,null)
})

test('reject invalid data and invalid calendar dates', () => {
  const base=make(presetDays('eight'))
  assert.ok(isWorkSchedule(base))
  assert.equal(isDateKey('2027-02-29'),false)
  assert.equal(isDateKey('2028-02-29'),true)
  for(const s of [
    {...base,startDay:'2027-02-30'}, {...base,version:2}, {...base,days:[]},
    {...base,after:1441}, {...base,before:-1}, {...base,nightAfter:1.5},
    {...base,days:[[{start:1440,duration:1,kind:'work'}]]}, {...base,days:[[{start:0,duration:0,kind:'work'}]]},
    {...base,overrides:{'2027-01-01':{kind:'free',shifts:[shift(7,15)]}}},
    {...base,overrides:{'2027-01-01':{kind:'modified',shifts:[]}}},
    {...base,holidaysOff:'yes'}, {...base,overrides:null},
  ]) assert.equal(isWorkSchedule(s),false)
})

test('work range accepts only whole numbers of days from 1 to 3650', () => {
  for (const n of [1, 365, 3650]) assert.equal(isValidWorkRange(n), true)
  for (const n of [0, -1, 1.5, 3651, NaN, Infinity, '365', true, null, undefined]) {
    assert.equal(isValidWorkRange(n), false)
  }
})

test('suggestions include the last visible day and never fall through to the next day after a veto', () => {
  const now = {day: start, minute: 0}
  for (const [range, days, last] of [
    [workRange(start), 365, '2028-01-01'],
    [workRange(start, 7), 7, '2027-01-08'],
    [workRange(start, 730), 730, '2028-12-31'],
  ]) {
    assert.deepEqual(range, {today: start, daysAhead: days, throughDay: last, horizon: days + 1})
    const group = [profile('a', make([[]])), profile('b', make([[]], {startDay: last}))]
    assert.equal(workProjection(group, [], addWorkDays(last, 1)).kind, 'full')
    const dates = findWorkSuggestions(group, [], now, 4, range.horizon)
    assert.deepEqual(dates.map(s => s.day), [last])
    assert.deepEqual(findWorkSuggestions(group, [row(last, 'a', 'unavailable')], now, 4, range.horizon), [])
  }
})

test('the last visible day advances at Warsaw midnight after the spring clock change', () => {
  const before = warsawNow(new Date('2027-03-28T21:59:59Z'))
  const after = warsawNow(new Date('2027-03-28T22:00:00Z'))
  const group = [profile('a', make([[]], {startDay: '2027-03-30'}))]
  for (const [now, last, expected] of [[before, '2027-03-29', []], [after, '2027-03-30', ['2027-03-30']]]) {
    const range = workRange(now.day, 1)
    assert.equal(range.throughDay, last)
    assert.deepEqual(findWorkSuggestions(group, [], now, 4, range.horizon).map(s => s.day), expected)
  }
})

test('a shift at +366 still blocks preparation time on the visible day at +365', () => {
  const range = workRange(start)
  const schedule = make([[], [shift(0.5, 8)]], {startDay: range.throughDay, before: 120})
  const group = [profile('a', schedule)]
  const dates = findWorkSuggestions(group, [], {day: start, minute: 0}, 4, range.horizon)
  assert.deepEqual(dates.map(s => s.day), ['2028-01-01'])
  assert.equal(dates[0].kind, 'partial')
  assert.deepEqual(dates[0].windows, [{start: 480, end: 1350}])
})
