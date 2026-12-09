import { ALL_DAY, isValidRange, mergeRanges, rangesOverlap, type TimeRange } from './timeRanges'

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

function resolveWindow(rows: readonly AvailabilityRow[], window: TimeRange): ResolvedStatus {
  const overlapping = rows.filter((row) => rangesOverlap(row, window))
  if (overlapping.some((row) => row.status === 'busy')) return 'busy'

  const free = mergeRanges(overlapping.filter((row) => row.status === 'free'))
  if (free.some((range) => range.start_time <= window.start_time && range.end_time >= window.end_time)) {
    return 'free'
  }

  return overlapping.some((row) => row.status === 'unsure') ? 'unsure' : 'unknown'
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
  const dayRows = rows.filter((row) => row.date === date)
  return memberIds.filter((memberId) => resolveMemberStatus(dayRows, memberId, date, window) === 'free').length
}

export function rankBestDays(
  rows: readonly AvailabilityRow[],
  memberIds: readonly string[],
  dates: readonly string[],
  window: TimeRange = ALL_DAY,
  minPeople = 1,
): { date: string; freeCount: number }[] {
  const rowsByDate = new Map<string, AvailabilityRow[]>()
  for (const row of rows) {
    const dayRows = rowsByDate.get(row.date)
    if (dayRows) {
      dayRows.push(row)
    } else {
      rowsByDate.set(row.date, [row])
    }
  }

  return dates
    .map((date) => ({
      date,
      freeCount: countFreePeople(rowsByDate.get(date) ?? [], memberIds, date, window),
    }))
    .filter(({ freeCount }) => freeCount >= minPeople)
    .sort((left, right) => right.freeCount - left.freeCount || left.date.localeCompare(right.date))
}
