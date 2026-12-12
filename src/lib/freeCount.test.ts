import { describe, expect, it } from 'vitest'
import {
  countFreePeople,
  rankBestDays,
  resolveMemberStatus,
  resolveMemberTimeline,
  type AvailabilityRow,
} from './freeCount'
import { ALL_DAY, nextStopStart } from './timeRanges'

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
