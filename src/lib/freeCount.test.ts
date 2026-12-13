import { describe, expect, it, vi } from 'vitest'
import {
  countFreePeople,
  groupAvailability,
  rankBestDays,
  resolveMemberStatus,
  resolveMemberTimeline,
  suggestSlots,
  type AvailabilityRow,
} from './freeCount'
import { ALL_DAY, nextRenewal, nextStopStart, formatTime, parseDate, parseTime, recurrence } from './timeRanges'
import { plusOffer, suggestedRegion } from '../components/WhoAreYou'
import { milestones, minorAmount, settle, yearReview } from '../components/Events'
import { storage, type BoardItem, type GroupData } from './storage'

const date = '2026-12-09'
const followingDate = '2026-12-10'
const allDayFree: AvailabilityRow = {
  member_id: 'mai',
  date,
  ...ALL_DAY,
  status: 'free',
}
const afternoonBusy: AvailabilityRow = {
  member_id: 'mai',
  date,
  start_time: '14:00',
  end_time: '16:30',
  status: 'busy',
}

it('clears a forgotten profile across tabs and never copies another profile’s recovery code', () => {
  const first = { id: crypto.randomUUID(), username: 'mai', key: 'a'.repeat(64) }
  const next = { id: crypto.randomUUID(), username: 'nam', key: 'b'.repeat(64) }
  const key = 'hangout-planner:profile:' + (storage.isLocal ? 'local' : 'supabase')
  let stored: string | null = JSON.stringify(first)
  vi.stubGlobal('localStorage', { getItem: () => stored })
  vi.stubGlobal('window', new EventTarget())
  const changed = vi.fn()
  const stop = storage.watchProfile(changed)
  try {
    expect(storage.getProfileCode(first.id)).toBe(`${first.id}.${first.key}`)
    stored = JSON.stringify(next)
    expect(storage.getProfileCode(first.id)).toBeNull()
    window.dispatchEvent(Object.assign(new Event('storage'), { key }))
    expect(changed).toHaveBeenLastCalledWith({ id: next.id, username: 'nam' })
    stored = null
    window.dispatchEvent(Object.assign(new Event('storage'), { key: null }))
    expect(changed).toHaveBeenLastCalledWith(null)
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

describe('Plus preview', () => {
  it('prices each region per person and charges ten months for a year', () => {
    expect(plusOffer('VN', 'monthly')).toEqual({ price: '20.000 ₫', method: 'MoMo' })
    expect(plusOffer('VN', 'yearly')).toEqual({ price: '200.000 ₫', method: 'MoMo' })
    expect(plusOffer('INTL', 'monthly')).toEqual({ price: '$2', method: 'PayPal' })
    expect(plusOffer('INTL', 'yearly')).toEqual({ price: '$20', method: 'PayPal' })
  })
  it('handles both Vietnamese time zone names independently of the app language', () => {
    expect(suggestedRegion('Asia/Saigon', 'en-US')).toBe('VN')
    expect(suggestedRegion('Asia/Ho_Chi_Minh', 'en-US')).toBe('VN')
    expect(suggestedRegion('Europe/Paris', 'vi-VN')).toBe('INTL')
    expect(suggestedRegion('UTC', 'vi-VN')).toBe('VN')
  })
  it('clamps short months, then returns to the original renewal day', () => {
    const due = (date: string) => nextRenewal('2027-01-31', 'monthly', parseDate(date))
    expect(due('2027-01-31')).toBe('2027-02-28')
    expect(due('2027-02-28')).toBe('2027-03-31')
    expect(due('2028-02-27')).toBe('2028-02-29')
    expect(nextRenewal('2028-02-29', 'yearly', parseDate('2028-02-29'))).toBe('2029-02-28')
    expect(nextRenewal('2028-02-29', 'yearly', parseDate('2031-02-28'))).toBe('2032-02-29')
  })
  it('expires a cancelled plan on its cutoff and ignores invalid data', () => {
    let data = JSON.stringify({region:'VN',period:'monthly',start:'2026-01-31',endsOn:'2026-02-28'})
    vi.stubGlobal('localStorage', { getItem: () => data })
    vi.useFakeTimers()
    try {
      vi.setSystemTime(parseDate('2026-02-27'))
      expect(storage.readPlan('test')?.region).toBe('VN')
      vi.setSystemTime(parseDate('2026-02-28'))
      expect(storage.readPlan('test')).toBeNull()
      data = 'broken'
      expect(storage.readPlan('test')).toBeNull()
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })
})

describe('agenda suggestions', () => {
  it('starts after the latest finish even when stops overlap', () => {
    expect(nextStopStart([
      { start_time: '12:00', end_time: '16:30' },
      { start_time: '14:00', end_time: '15:00' },
    ])).toBe('16:30')
  })

  it('allows an hour for an open-ended stop and stays on the same day', () => {
    expect(nextStopStart([{ start_time: '15:15', end_time: null }])).toBe('16:15')
    expect(nextStopStart([{ start_time: '23:00', end_time: '24:00' }])).toBeNull()
    expect(nextStopStart([{ start_time: '23:45', end_time: null }])).toBeNull()
    expect(nextStopStart([])).toBeNull()
  })
})

describe('availability counts', () => {
  it('excludes an overlapping busy window and includes an explicitly free evening', () => {
    const rows = [
      afternoonBusy,
      { ...allDayFree, start_time: '17:00', end_time: '21:00' },
    ]

    expect(countFreePeople(rows, ['mai'], date, { start_time: '15:00', end_time: '16:00' })).toBe(0)
    expect(countFreePeople(rows, ['mai'], date, { start_time: '18:00', end_time: '20:00' })).toBe(1)
  })

  it('gives busy priority over overlapping free time', () => {
    const rows = [allDayFree, afternoonBusy]
    const window = { start_time: '13:00', end_time: '15:00' }

    expect(resolveMemberStatus(rows, 'mai', date, window)).toBe('busy')
    expect(countFreePeople(rows, ['mai'], date, window)).toBe(0)
  })

  it('returns unknown and excludes an unmarked member', () => {
    expect(resolveMemberStatus([allDayFree], 'lan', date)).toBe('unknown')
    expect(countFreePeople([allDayFree], ['mai', 'lan'], date)).toBe(1)
    expect(countFreePeople([allDayFree], ['mai'], followingDate)).toBe(0)
  })

  it('requires the entire window to be free and joins adjacent free ranges', () => {
    const earlier = { ...allDayFree, start_time: '18:00', end_time: '19:00' }
    const later = { ...allDayFree, start_time: '19:00', end_time: '20:00' }
    const window = { start_time: '18:00', end_time: '20:00' }

    expect(countFreePeople([earlier], ['mai'], date, window)).toBe(0)
    expect(countFreePeople([earlier, later], ['mai'], date, window)).toBe(1)
  })

  it('resolves timeline boundaries without extending busy time', () => {
    const window = { start_time: '13:00', end_time: '17:00' }

    expect(resolveMemberTimeline([allDayFree, afternoonBusy], 'mai', date, window)).toEqual([
      { start_time: '13:00', end_time: '14:00', status: 'free' },
      { start_time: '14:00', end_time: '16:30', status: 'busy' },
      { start_time: '16:30', end_time: '17:00', status: 'free' },
    ])
  })

  it('ranks dates by free people, breaks ties by date, and applies the minimum', () => {
    const thirdDate = '2026-12-11'
    const unmarkedDate = '2026-12-12'
    const rows = [
      allDayFree,
      { ...allDayFree, date: followingDate },
      { ...allDayFree, date: followingDate, member_id: 'lan' },
      { ...allDayFree, date: thirdDate },
    ]

    expect(rankBestDays(rows, ['mai', 'lan'], [thirdDate, date, unmarkedDate, followingDate])).toEqual([
      { date: followingDate, freeCount: 2 },
      { date, freeCount: 1 },
      { date: thirdDate, freeCount: 1 },
    ])
    expect(rankBestDays(rows, ['mai', 'lan'], [date, followingDate], ALL_DAY, 2)).toEqual([
      { date: followingDate, freeCount: 2 },
    ])
  })
})

describe('planning tools', () => {
  it('indexes only the selected date or member without losing overlapping entries', () => {
    const other = { ...allDayFree, member_id: 'lan', date: followingDate }
    const history = [allDayFree, other, afternoonBusy]
    const day = groupAvailability(history, 'member_id', row => row.date === date)
    expect([...day.keys()]).toEqual(['mai'])
    expect(day.get('mai')).toEqual([allDayFree, afternoonBusy])
    const mine = groupAvailability(history, 'date', row => row.member_id === 'lan')
    expect([...mine]).toEqual([[followingDate, [other]]])
    expect(rankBestDays(history, ['mai'], [followingDate], ALL_DAY, 0)).toEqual([{ date: followingDate, freeCount: 0 }])
  })
  it('unlocks only group milestones actually reached', () => {
    expect(milestones(0,0,0)).toEqual([])
    expect(milestones(11,4,3).map((m) => m.id)).toEqual(['first','goals'])
    expect(milestones(12,5,3)).toHaveLength(4)
  })
  it('ignores malformed windows and counts only listed members', () => {
    const rows = [allDayFree,{...allDayFree, member_id:'outsider'}]
    expect(countFreePeople(rows,['mai'],date)).toBe(1)
    expect(countFreePeople(rows,['mai'],date,{start_time:'24:00',end_time:'00:00'})).toBe(0)
    expect(suggestSlots(rows,0,parseDate(date))).toEqual([])
    expect(suggestSlots(rows,15,parseDate('2026-10-01'))).toEqual([])
  })
  it('matches the existing whole-window resolver over randomized overlapping schedules', () => {
    let seed=123
    const random = () => ((seed=(seed*16807)%2147483647)%96)
    const now = parseDate('2026-12-08')
    const ids=['a','b','c','d']
    for (let k=0;k<30;k++) {
      const rows:AvailabilityRow[]=ids.flatMap((member_id) => Array.from({length:4},() => {
        const start=random()
        return {member_id,date,start_time:formatTime(start*15),end_time:formatTime(Math.min(96,start+1+random()%20)*15),
          status: (['busy','free','free','unsure'] as const)[random()%4]}
      }))
      const duration = [15,50,60,135][k%4]
      const actual=suggestSlots(rows,duration,now)[0]
      const counts=Array.from({length:Math.floor((1440-duration)/15)+1},(_,i) => countFreePeople(rows,ids,date,
        {start_time:formatTime(i*15),end_time:formatTime(i*15+duration)}))
      expect(actual?.count ?? 0).toBe(Math.max(...counts))
      if (actual) expect(counts[parseTime(actual.start_time)/15]).toBe(actual.count)
    }
  })
  it('never suggests the past, a booked overlap, or a time extending into tomorrow', () => {
    const now = parseDate(date)
    now.setHours(17,45)
    const booked = [{date,start_time:'18:00',end_time:'22:30'}]
    expect(suggestSlots([allDayFree],90,now,booked)).toEqual([{date,start_time:'22:30',end_time:'24:00',count:1}])
    expect(suggestSlots([allDayFree],91,now,booked)).toEqual([])
  })
  it('reserves the rest of an assumed hour across midnight, but allows touching times', () => {
    const rows = [{ ...allDayFree, date: followingDate, end_time: '01:15' }]
    const late = { date, start_time: '23:45', end_time: null }
    const now = parseDate(followingDate)
    expect(suggestSlots(rows, 30, now, [late], 0)[0]?.start_time).toBe('00:45')
    expect(suggestSlots(rows, 31, now, [late])).toEqual([])
    expect(suggestSlots(rows, 30, now, [{ ...late, end_time: '24:00' }], 0)[0]?.start_time).toBe('00:15')
  })
  it('repeats from the original anchor and clamps leap days', () => {
    expect(recurrence('2028-01-31','monthly',3)).toEqual(['2028-01-31','2028-02-29','2028-03-31'])
    expect(recurrence('2026-12-29','fortnightly',2)).toEqual(['2026-12-29','2027-01-12'])
    expect(recurrence('2026-06-20','weekly',1)).toEqual([])
  })
  it('uses minor units, keeps currencies separate and balances uneven splits', () => {
    expect(minorAmount('10.01','USD')).toBe(1001)
    expect(minorAmount('0,08','USD')).toBe(8)
    expect(minorAmount('1.001','USD')).toBeNull()
    expect(minorAmount('10.01','VND')).toBeNull()
    expect(minorAmount('1e3','VND')).toBeNull()
    expect(minorAmount('0','VND')).toBeNull()
    const items=[{owner_id:'a',kind:'expense',details:{currency:'VND',people:['c','b','a'],amount:10001}},
      {owner_id:'b',kind:'expense',details:{currency:'USD',people:['b','a'],amount:111}}] as BoardItem[]
    expect(settle(items,'VND')).toEqual([{from:'b',to:'a',amount:3334},{from:'c',to:'a',amount:3333}])
    expect(settle(items,'USD')).toEqual([{from:'a',to:'b',amount:56}])
  })
  it('counts elapsed plans only, excludes guessed durations and hides names by default', () => {
    const base={date, start_time:'12:00',end_time:'13:00',location:'Mơ Coffee'}
    const data={events:[{...base,id:'a'},{...base,id:'b',end_time:null,location:' mơ coffee  '},
      {...base,id:'c',date:'2026-12-29'}],members:[{id:'m',name:'Mina'}],
      rsvps:[{member_id:'m',event_id:'a',response:'going'}]} as GroupData
    const now=parseDate(followingDate)
    expect(yearReview(data,2026,now,[])).toMatchObject({total:2,minutes:60,places:1,regular:undefined})
    expect(yearReview(data,2026,now,['m']).regular).toBe('Mina')
  })
})
