import { ALL_DAY, bookedTimes, formatDate, formatTime, isValidRange, mergeRanges, parseTime, rangesOverlap, type TimeRange } from './timeRanges'

export type AvailabilityStatus = 'free' | 'busy' | 'unsure'
export type ResolvedStatus = AvailabilityStatus | 'unknown'

export interface AvailabilityRow extends TimeRange {
  member_id: string
  date: string
  status: AvailabilityStatus
}

interface TimelineSegment extends TimeRange {
  status: ResolvedStatus
}

// Index only the relevant rows once, even for a group with years of history.
export function groupAvailability(
  rows: readonly AvailabilityRow[],
  by: 'date' | 'member_id',
  include: (row: AvailabilityRow) => boolean,
) {
  const groups = new Map<string, AvailabilityRow[]>()
  for (const row of rows) {
    if (!include(row)) continue
    const bucket = groups.get(row[by])
    if (bucket) bucket.push(row)
    else groups.set(row[by], [row])
  }
  return groups
}

function resolveWindow(rows: readonly AvailabilityRow[], window: TimeRange): ResolvedStatus {
  if (!isValidRange(window)) return 'unknown'
  let covered = false, unsure = false
  const partial: TimeRange[] = []
  for (const row of rows) {
    if (row.end_time <= window.start_time || row.start_time >= window.end_time || !isValidRange(row)) continue
    if (row.status === 'busy') return 'busy'
    if (row.status === 'unsure') unsure = true
    if (row.status !== 'free' || covered) continue
    if (row.start_time <= window.start_time && row.end_time >= window.end_time) covered = true
    else partial.push(row)
  }
  if (covered || (partial.length > 1 && mergeRanges(partial).some((r) =>
    r.start_time <= window.start_time && r.end_time >= window.end_time))) return 'free'
  return unsure ? 'unsure' : 'unknown'
}

export function resolveMemberStatus(
  rows: readonly AvailabilityRow[],
  memberId: string,
  date: string,
  window: TimeRange = ALL_DAY,
): ResolvedStatus {
  return resolveWindow(rows.filter((row) => row.member_id === memberId && row.date === date), window)
}

export function resolveMemberTimeline(
  rows: readonly AvailabilityRow[],
  memberId: string,
  date: string,
  window: TimeRange,
): TimelineSegment[] {
  if (!isValidRange(window)) return []

  const memberRows = rows.filter(
    (row) => row.member_id === memberId && row.date === date && rangesOverlap(row, window),
  )
  const boundaries = new Set([window.start_time, window.end_time])
  for (const row of memberRows) {
    if (row.start_time > window.start_time) boundaries.add(row.start_time)
    if (row.end_time < window.end_time) boundaries.add(row.end_time)
  }

  const times = [...boundaries].sort()
  const segments: TimelineSegment[] = []
  for (let index = 1; index < times.length; index++) {
    const range = { start_time: times[index - 1], end_time: times[index] }
    const status = resolveWindow(memberRows, range)
    const previous = segments[segments.length - 1]
    if (previous?.status === status) {
      previous.end_time = range.end_time
    } else {
      segments.push({ ...range, status })
    }
  }

  return segments
}

export function countFreePeople(
  rows: readonly AvailabilityRow[],
  memberIds: readonly string[],
  date: string,
  window: TimeRange = ALL_DAY,
): number {
  const byMember = groupAvailability(rows, 'member_id', (row) => row.date === date)
  let count = 0
  for (const id of memberIds) {
    const spans = byMember.get(id)
    if (spans && resolveWindow(spans, window) === 'free') count++
  }
  return count
}

export function rankBestDays(
  rows: readonly AvailabilityRow[],
  memberIds: readonly string[],
  dates: readonly string[],
  window: TimeRange = ALL_DAY,
  minPeople = 1,
): { date: string; freeCount: number }[] {
  if (!dates.length) return []
  const wanted = new Set(dates)
  const rowsByDate = groupAvailability(rows, 'date', (row) => wanted.has(row.date))

  return dates
    .map((date) => ({
      date,
      freeCount: countFreePeople(rowsByDate.get(date) ?? [], memberIds, date, window),
    }))
    .filter(({ freeCount }) => freeCount >= minPeople)
    .sort((left, right) => right.freeCount - left.freeCount || left.date.localeCompare(right.date))
}

export type Slot = TimeRange & { date: string; count: number }

// Each continuous free interval contributes two boundaries instead of 96 separate availability checks.
export function suggestSlots(
  rows: readonly AvailabilityRow[], duration: number, now: Date,
  booked: readonly { date: string; start_time: string; end_time: string | null }[] = [],
  preferred = 1080,
): Slot[] {
  if (!Number.isInteger(duration) || duration < 1 || duration > 1440) return []
  const start = formatDate(now)
  const last = new Date(now)
  last.setDate(last.getDate() + 30)
  const end = formatDate(last)
  const days = groupAvailability(rows, 'date', (row) => row.date >= start && row.date <= end)
  const bookings = bookedTimes(booked)
  const result: Slot[] = []
  for (const [date, day] of days) {
    const members = groupAvailability(day, 'member_id', (row) => row.status !== 'unsure')
    const delta = new Int32Array(97)
    for (const [member, spans] of members) {
      for (const span of resolveMemberTimeline(spans, member, date, ALL_DAY)) {
        if (span.status !== 'free') continue
        const from = Math.ceil(parseTime(span.start_time) / 15)
        const to = Math.floor((parseTime(span.end_time) - duration) / 15)
        if (from <= to) { delta[from]++; delta[to + 1]-- }
      }
    }
    const dayEvents = bookings.get(date) ?? []
    const earliest = date === start ? now.getHours() * 60 + now.getMinutes() + 1 : 0
    let count = 0, best = 0, minute = 0
    for (let i = 0; i * 15 + duration <= 1440; i++) {
      count += delta[i]
      const time = i * 15
      if (time < earliest || !count || dayEvents.some((e) => time < e.to && time + duration > e.from)) continue
      if (count > best || (count === best && Math.abs(time - preferred) < Math.abs(minute - preferred))) {
        best = count
        minute = time
      }
    }
    if (best) result.push({ date, count: best, start_time: formatTime(minute), end_time: formatTime(minute + duration) })
  }
  return result.sort((a, b) => b.count - a.count || a.date.localeCompare(b.date)).slice(0, 3)
}
