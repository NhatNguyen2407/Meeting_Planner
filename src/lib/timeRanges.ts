export interface TimeRange {
  start_time: string
  end_time: string
}

export const ALL_DAY: TimeRange = { start_time: '00:00', end_time: '24:00' }

export const PRESETS = [
  { id: 'morning', label: 'Sáng', labelEn: 'Morning', start_time: '06:00', end_time: '12:00' },
  { id: 'afternoon', label: 'Chiều', labelEn: 'Afternoon', start_time: '12:00', end_time: '17:00' },
  { id: 'evening', label: 'Tối', labelEn: 'Evening', start_time: '17:00', end_time: '21:00' },
  { id: 'night', label: 'Đêm', labelEn: 'Night', start_time: '21:00', end_time: '24:00' },
] as const

const clockTime = /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/

export function parseTime(time: string): number {
  if (!clockTime.test(time)) return NaN

  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
}

export function formatTime(minutes: number): string {
  const hours = String(Math.floor(minutes / 60)).padStart(2, '0')
  const remainder = String(minutes % 60).padStart(2, '0')
  return `${hours}:${remainder}`
}

export function isValidRange({ start_time, end_time }: TimeRange): boolean {
  return start_time < end_time && clockTime.test(start_time) && clockTime.test(end_time)
}

type Booking = { date: string; start_time: string; end_time: string | null }

export function bookedTimes(events: readonly Booking[]) {
  const days = new Map<string, { from: number; to: number }[]>()
  function add(date: string, from: number, to: number) {
    const spans = days.get(date) ?? []
    spans.push({ from, to })
    days.set(date, spans)
  }
  for (const event of events) {
    const from = parseTime(event.start_time)
    const to = event.end_time ? parseTime(event.end_time) : from + 60
    add(event.date, from, Math.min(to, 1440))
    if (to > 1440) add(shiftedDate(event.date, 1), 0, to - 1440)
  }
  return days
}

export function nextStopStart(day: readonly { start_time: string, end_time: string | null }[]): string | null {
  if (!day.length) return null
  let latest = 0
  for (const { start_time, end_time } of day) {
    const finish = end_time === null ? parseTime(start_time) + 60 : parseTime(end_time)
    latest = Math.max(latest, finish)
  }
  return latest < 1440 ? formatTime(latest) : null
}

export function rangesOverlap(left: TimeRange, right: TimeRange): boolean {
  return (
    isValidRange(left) &&
    isValidRange(right) &&
    left.start_time < right.end_time &&
    right.start_time < left.end_time
  )
}

export function mergeRanges(ranges: readonly TimeRange[]): TimeRange[] {
  const sorted = ranges
    .filter(isValidRange)
    .sort((left, right) => left.start_time.localeCompare(right.start_time))
  const merged: TimeRange[] = []

  for (const { start_time, end_time } of sorted) {
    const previous = merged[merged.length - 1]
    if (!previous || previous.end_time < start_time) {
      merged.push({ start_time, end_time })
    } else if (previous.end_time < end_time) {
      previous.end_time = end_time
    }
  }

  return merged
}

export function formatDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function parseDate(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(NaN)
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(0)
  date.setFullYear(year, month - 1, day)
  date.setHours(0, 0, 0, 0)
  return formatDate(date) === value ? date : new Date(NaN)
}

export function monthCalendar(year: number, monthIndex: number): string[] {
  const first = new Date(0)
  first.setFullYear(year, monthIndex, 1)
  first.setHours(0, 0, 0, 0)

  const last = new Date(first)
  last.setMonth(first.getMonth() + 1, 0)
  const offset = (first.getDay() + 6) % 7
  const length = Math.max(35, Math.ceil((offset + last.getDate()) / 7) * 7)

  return Array.from({ length }, (_, index) => {
    const date = new Date(first)
    date.setDate(1 + index - offset)
    return formatDate(date)
  })
}

export function datesBetween(start: string, end: string): string[] {
  const current = parseDate(start)
  const last = parseDate(end)
  const dates: string[] = []

  while (current <= last) {
    dates.push(formatDate(current))
    current.setDate(current.getDate() + 1)
    current.setHours(0, 0, 0, 0)
  }

  return dates
}

export function shiftedDate(first: string, days: number): string {
  const day = parseDate(first)
  day.setDate(day.getDate() + days)
  return formatDate(day)
}

export type Repeat = 'weekly' | 'fortnightly' | 'monthly'

function calendarMonth(anchor: Date, offset: number): string {
  const day = new Date(anchor)
  day.setMonth(anchor.getMonth() + offset + 1, 0)
  day.setDate(Math.min(day.getDate(), anchor.getDate()))
  return formatDate(day)
}

export function nextRenewal(start: string, period: 'monthly' | 'yearly', today = new Date()): string {
  const anchor = parseDate(start)
  const step = period === 'monthly' ? 1 : 12
  const elapsed = (today.getFullYear() - anchor.getFullYear()) * 12 + today.getMonth() - anchor.getMonth()
  const months = Math.max(step, Math.floor(elapsed / step) * step)
  const due = calendarMonth(anchor, months)
  return due > formatDate(today) ? due : calendarMonth(anchor, months + step)
}

export function recurrence(first: string, every: Repeat, count: number): string[] {
  const anchor = parseDate(first)
  if (Number.isNaN(+anchor) || !Number.isInteger(count) || count < 2 || count > 12) return []
  const result = Array.from({ length: count }, (_, i) => {
    if (every !== 'monthly') return shiftedDate(first, i * (every === 'weekly' ? 7 : 14))
    return calendarMonth(anchor, i)
  })
  return result.every((date) => date.length === 10) ? result : []
}
