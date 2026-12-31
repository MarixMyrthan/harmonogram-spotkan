import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addWorkDays, calendarWorkMark, cycleIndex, easterSunday, isDateKey, isWorkSchedule, isValidWorkRange, newWorkSchedule,
  personalWorkLabel, polishHoliday, scheduledDay, shiftEnd, shiftForSelection, shiftFromTimes,
  shiftLabel, shiftNames, shiftTypeOf, warsawNow, workRange,
} from '../src/lib/workSchedule.ts'

const start = '2027-01-01'
const make = (days, extra = {}) => ({...newWorkSchedule(start), days, ...extra})
const shift = (type, from, to) => shiftFromTimes(from * 60, to * 60, type)
const label = (schedule, day) => personalWorkLabel(scheduledDay(schedule, day))
const legacy = (from, to, kind = 'work') => ({
  start: from * 60, duration: ((to - from + 24) % 24 || 24) * 60, kind,
})
const eight = () => {
  const d = [legacy(7,19)], n = [legacy(19,7)]
  return [d,d,[],n,n,[],[],[]]
}

test('selected names survive saving and loading, for short, eight and twelve hour shifts', () => {
  assert.deepEqual(Object.values(shiftNames), ['Dniówka','Popołudniówka','Nocka'])
  const saved = make([
    [shift('day',7,19)], [shift('day',7,15)], [shift('afternoon',14,22)],
    [shift('night',19,7)], [shift('night',23,7)], [], [shiftFromTimes(675,980,'afternoon')],
  ])
  const loaded = JSON.parse(JSON.stringify(saved))
  assert.ok(isWorkSchedule(loaded))
  assert.deepEqual(loaded.days.map((_, i) => label(loaded, addWorkDays(start,i))), [
    'Dniówka (07:00–19:00)', 'Dniówka (07:00–15:00)', 'Popołudniówka (14:00–22:00)',
    'Nocka (19:00–07:00)', 'Nocka (23:00–07:00)', 'Wolne', 'Popołudniówka (11:15–16:20)',
  ])
})

test('custom hours never change the selected name', () => {
  for (const [type, name] of Object.entries(shiftNames)) {
    for (const [from,to] of [[420,1140],[1140,420],[0,480],[830,0],[360,360]]) {
      const current = shiftFromTimes(from,to,type)
      assert.equal(shiftEnd(current),to)
      assert.equal(shiftTypeOf(current),type)
      assert.ok(shiftLabel(current).startsWith(name + ' ('))
      assert.ok(isWorkSchedule(make([[current]])))
    }
  }
})

test('a repeated selection reuses the hours from the same cycle without modifying any other day', () => {
  const first = legacy(19,7)
  const repeated = shiftForSelection('night', [[legacy(8,12,'duty')], [first]])
  assert.equal(shiftLabel(repeated),'Nocka (19:00–07:00)')
  assert.notEqual(repeated,first)
  assert.equal(first.shiftType,undefined)
  assert.equal(shiftLabel(shiftForSelection('night', [[]])),'Nocka (23:00–07:00)')
  assert.equal(shiftLabel(shiftForSelection('day', [[legacy(7,19)]])),'Dniówka (07:00–19:00)')
  assert.equal(shiftLabel(shiftForSelection('afternoon', [[legacy(14,22)]])),'Popołudniówka (14:00–22:00)')
})

test('the existing eight day rotation shows whole shifts on the date they begin', () => {
  const schedule = make(eight(), {before:45,after:120,nightAfter:480})
  assert.equal(scheduledDay(schedule,'2026-12-31'), null)
  assert.equal(cycleIndex(schedule,'2027-01-09'),0)
  assert.deepEqual(schedule.days.map((_,i) => label(schedule,addWorkDays(start,i))), [
    'Dniówka (07:00–19:00)', 'Dniówka (07:00–19:00)', 'Wolne',
    'Nocka (19:00–07:00)', 'Nocka (19:00–07:00)', 'Wolne', 'Wolne', 'Wolne',
  ])
  assert.deepEqual(scheduledDay(schedule,'2027-01-06'),{shifts:[],source:'cycle',cycleIndex:5})
})

test('legacy weekday and three-shift cycles and nights spanning two months', () => {
  for (const [from,to,expected] of [
    [6,14,'Dniówka (06:00–14:00)'], [7,15,'Dniówka (07:00–15:00)'],
    [14,22,'Popołudniówka (14:00–22:00)'], [15,23,'Popołudniówka (15:00–23:00)'],
    [22,6,'Nocka (22:00–06:00)'], [23,7,'Nocka (23:00–07:00)'],
    [21.5,6.25,'Nocka (21:30–06:15)'], [0,7,'Nocka (00:00–07:00)'],
  ]) {
    const schedule = make([[legacy(from,to)],[]],{startDay:'2027-01-31'})
    assert.equal(label(schedule,'2027-01-31'),expected)
    assert.equal(label(schedule,'2027-02-01'),'Wolne')
  }
})

test('existing split shifts, duties and leave are still readable', () => {
  const schedule = make([[legacy(6,14),legacy(17,21,'duty')],[legacy(7,7,'duty')],[]],
    {overrides:{'2027-01-03':{kind:'leave',shifts:[]}}})
  assert.ok(isWorkSchedule(schedule))
  assert.equal(label(schedule,start),'Dniówka (06:00–14:00), Dyżur (17:00–21:00)')
  assert.equal(label(schedule,'2027-01-02'),'Dyżur (07:00–07:00)')
  assert.equal(label(schedule,'2027-01-03'),'Urlop')
})

test('a single day edit overrides the holiday and cycle without shifting following days', () => {
  const schedule = make([[shift('day',7,19)],[shift('night',19,7)],[]],{holidaysOff:true})
  assert.equal(label(schedule,start),'Wolne')
  schedule.overrides[start] = {kind:'modified',shifts:[shift('afternoon',15,23)]}
  assert.equal(label(schedule,start),'Popołudniówka (15:00–23:00)')
  assert.equal(label(schedule,'2027-01-02'),'Nocka (19:00–07:00)')
  schedule.overrides['2027-01-02'] = {kind:'free',shifts:[]}
  assert.equal(label(schedule,'2027-01-02'),'Wolne')
  delete schedule.overrides['2027-01-02']
  assert.equal(label(schedule,'2027-01-02'),'Nocka (19:00–07:00)')
  assert.equal(label(schedule,'2027-01-03'),'Wolne')
  assert.equal(label(schedule,'2027-01-04'),'Dniówka (07:00–19:00)')
})

test('fixed and movable holidays are independent of shift selection', () => {
  assert.equal(easterSunday(2027),'2027-03-28')
  assert.equal(polishHoliday('2027-03-29'),'Poniedziałek Wielkanocny')
  assert.equal(polishHoliday('2027-05-16'),'Zielone Świątki')
  assert.equal(polishHoliday('2027-05-27'),'Boże Ciało')
  assert.equal(polishHoliday('2027-12-24'),'Wigilia Bożego Narodzenia')
  assert.equal(polishHoliday('2024-12-24'),null)
  assert.equal(polishHoliday('2027-01-03'),null)
})

test('DST transitions & month/year boundaries never shift civil cycle index', () => {
  process.env.TZ='Europe/Warsaw'
  const schedule=make(eight(),{startDay:'2027-03-26'})
  assert.equal(cycleIndex(schedule,'2027-03-28'),2)
  assert.equal(cycleIndex(schedule,'2027-03-29'),3)
  assert.equal(addWorkDays('2027-12-31',1),'2028-01-01')
  assert.equal(addWorkDays('2028-02-28',1),'2028-02-29')
  assert.equal(addWorkDays('2027-10-31',1),'2027-11-01')
  assert.equal(warsawNow(new Date('2027-03-28T01:30:00Z')).minute,210)
})

test('reject invalid data and invalid calendar dates', () => {
  const base=make(eight())
  assert.ok(isWorkSchedule(base))
  assert.equal(isDateKey('2027-02-29'),false)
  assert.equal(isDateKey('2028-02-29'),true)
  for(const s of [
    {...base,days:[[{...legacy(7,15),shiftType:'bogus'}]]},
    {...base,days:[[{...legacy(7,15),shiftType:'free'}]]},
    {...base,startDay:'2027-02-30'}, {...base,version:2}, {...base,days:[]},
    {...base,after:1441}, {...base,before:-1}, {...base,nightAfter:1.5},
    {...base,days:[[{start:1440,duration:1,kind:'work'}]]}, {...base,days:[[{start:0,duration:0,kind:'work'}]]},
    {...base,overrides:{'2027-01-01':{kind:'free',shifts:[shift('day',7,15)]}}},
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

test('range includes the final configured day and moves at Warsaw midnight', () => {
  assert.equal(workRange(start).throughDay, '2028-01-01')
  assert.equal(workRange(start,7).throughDay, '2027-01-08')
  assert.equal(workRange(start,730).throughDay, '2028-12-31')
  assert.throws(() => workRange(start,0),RangeError)
  const before = warsawNow(new Date('2027-03-28T21:59:59Z'))
  const after = warsawNow(new Date('2027-03-28T22:00:00Z'))
  assert.equal(workRange(before.day,1).throughDay, '2027-03-29')
  assert.equal(workRange(after.day,1).throughDay, '2027-03-30')
})

test('month shows only shift codes, details keep the selected name and hours', () => {
  const schedule = make([
    [shift('day',7,19)], [shift('afternoon',14,22)], [shift('night',19,7)],
    [shift('night',23,7)], [], [shift('afternoon',11,19)],
  ])
  const days = schedule.days.map((_,i) => scheduledDay(schedule,addWorkDays(start,i)))
  assert.deepEqual(days.map(d => calendarWorkMark(d).code), ['D','P','N','N','W','P'])
  assert.deepEqual(days.map(d => calendarWorkMark(d).name),
    ['Dniówka','Popołudniówka','Nocka','Nocka','Wolne','Popołudniówka'])
  assert.deepEqual(days.map(personalWorkLabel), [
    'Dniówka (07:00–19:00)', 'Popołudniówka (14:00–22:00)', 'Nocka (19:00–07:00)',
    'Nocka (23:00–07:00)', 'Wolne', 'Popołudniówka (11:00–19:00)',
  ])
})

test('calendar codes respect holiday rules, exceptions and existing profiles', () => {
  const schedule = make([[legacy(7,19)], [legacy(19,7)], []], {holidaysOff:true})
  const mark = day => calendarWorkMark(scheduledDay(schedule,day)).code
  assert.equal(mark(start),'W')
  assert.equal(mark('2027-01-02'),'N')
  assert.equal(mark('2027-01-03'),'W')
  assert.equal(mark('2027-01-04'),'D')
  schedule.overrides[start] = {kind:'modified',shifts:[shift('afternoon',15,23)]}
  assert.equal(mark(start),'P')
  schedule.overrides[start] = {kind:'leave',shifts:[]}
  assert.equal(mark(start),'W')
  assert.equal(label(schedule,start),'Urlop')
})
