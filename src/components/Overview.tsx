import { useState } from 'react'
import { countFreePeople, rankBestDays } from '../lib/freeCount'
import type { Availability, Member } from '../lib/storage'
import { ALL_DAY, PRESETS, formatDate, formatTime, monthCalendar, parseDate, parseTime } from '../lib/timeRanges'
import type { TimeRange } from '../lib/timeRanges'
import DayTimeline from './DayTimeline'

const weekdayLabels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const monthLabel = new Intl.DateTimeFormat('vi-VN', { month: 'long', year: 'numeric' })
const longDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full' })
const bestDayLabel = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'short' })
const quarterHours = Array.from({ length: 97 }, (_, index) => formatTime(index * 15))
const timeFilters = [
  { id: 'all', label: 'Cả ngày' },
  ...PRESETS,
  { id: 'custom', label: 'Tùy chỉnh' },
]
const heatColors = [
  'var(--surface-soft)',
  'color-mix(in srgb, var(--free) 12%, var(--surface))',
  'color-mix(in srgb, var(--free) 21%, var(--surface))',
  'color-mix(in srgb, var(--free) 32%, var(--surface))',
]

interface OverviewProps {
  members: Member[]
  availability: Availability[]
  onPlan: (date: string, window: TimeRange) => void
}

export default function Overview({ members, availability, onPlan }: OverviewProps) {
  const [month, setMonth] = useState(() => new Date())
  const [selectedDate, setSelectedDate] = useState(() => formatDate(new Date()))
  const [timeFilter, setTimeFilter] = useState('all')
  const [customWindow, setCustomWindow] = useState<TimeRange>({ start_time: '18:00', end_time: '20:00' })
  const [minPeople, setMinPeople] = useState(1)
  const [dateStart, setDateStart] = useState('')
  const [dateEnd, setDateEnd] = useState('')

  const year = month.getFullYear()
  const monthIndex = month.getMonth()
  const firstDay = formatDate(new Date(year, monthIndex, 1))
  const lastDay = formatDate(new Date(year, monthIndex + 1, 0))
  const filterStart = dateStart || firstDay
  const filterEnd = dateEnd || lastDay
  const today = formatDate(new Date())
  const window = timeFilter === 'custom' ? customWindow : PRESETS.find((preset) => preset.id === timeFilter) ?? ALL_DAY
  const memberIds = members.map((member) => member.id)
  const candidateDates = [...new Set(availability
    .filter((row) => row.status === 'free' && row.date >= filterStart && row.date <= filterEnd)
    .map((row) => row.date))]
  const bestDays = rankBestDays(availability, memberIds, candidateDates, window, minPeople)

  function changeMonth(offset: number) {
    const next = new Date(year, monthIndex + offset, 1)
    const nextKey = formatDate(next)
    setMonth(next)
    setSelectedDate(today.startsWith(nextKey.slice(0, 7)) ? today : nextKey)
  }

  function changeCustomStart(start: string) {
    setCustomWindow((previous) => ({
      start_time: start,
      end_time: start < previous.end_time ? previous.end_time : formatTime(parseTime(start) + 15),
    }))
  }

  function changeCustomEnd(end: string) {
    setCustomWindow((previous) => ({
      start_time: previous.start_time < end ? previous.start_time : formatTime(parseTime(end) - 15),
      end_time: end,
    }))
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(19rem,0.56fr)] lg:items-start">
      <div className="min-w-0 space-y-4">
        <section className="panel min-w-0 p-4 sm:p-6" aria-labelledby="heatmap-heading">
          <h2 id="heatmap-heading" className="section-title">Lịch rảnh của nhóm</h2>
          <fieldset className="mt-4 min-w-0">
            <legend className="mb-2 text-sm font-semibold">Khung giờ</legend>
            <div className="flex flex-wrap gap-2">
              {timeFilters.map((filter) => (
                <button
                  key={filter.id}
                  type="button"
                  className={`min-h-11 rounded-xl border px-3 text-sm font-semibold transition-colors ${timeFilter === filter.id
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-soft)]'}`}
                  aria-pressed={timeFilter === filter.id}
                  onClick={() => setTimeFilter(filter.id)}
                >
                  {filter.label}
                </button>
              ))}
            </div>
            {timeFilter === 'custom' && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <label className="grid gap-1 text-sm font-semibold">
                  Bắt đầu
                  <select className="field min-w-0" value={customWindow.start_time} onChange={(event) => changeCustomStart(event.target.value)}>
                    {quarterHours.slice(0, -1).map((time) => <option key={time}>{time}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-sm font-semibold">
                  Kết thúc
                  <select className="field min-w-0" value={customWindow.end_time} onChange={(event) => changeCustomEnd(event.target.value)}>
                    {quarterHours.slice(1).map((time) => <option key={time}>{time}</option>)}
                  </select>
                </label>
              </div>
            )}
          </fieldset>

          <div className="mt-5 flex items-center justify-between border-t border-[var(--line)] pt-4">
            <h3 className="text-base font-bold first-letter:uppercase sm:text-lg" aria-live="polite">{monthLabel.format(month)}</h3>
            <div className="flex gap-1.5">
              <button className="button size-11 !p-0 text-xl" type="button" aria-label="Tháng trước" onClick={() => changeMonth(-1)}>
                <span aria-hidden="true">‹</span>
              </button>
              <button className="button size-11 !p-0 text-xl" type="button" aria-label="Tháng sau" onClick={() => changeMonth(1)}>
                <span aria-hidden="true">›</span>
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-7 gap-1 sm:gap-2">
            {weekdayLabels.map((day) => <div key={day} className="py-1 text-center text-xs font-semibold muted">{day}</div>)}
            {monthCalendar(year, monthIndex).map((date) => {
              const inMonth = date >= firstDay && date <= lastDay
              const dayNumber = Number(date.slice(-2))
              if (!inMonth) {
                return <span key={date} className="min-h-11 pt-1.5 text-center text-xs muted opacity-55 sm:pt-2" aria-hidden="true">{dayNumber}</span>
              }
              const count = countFreePeople(availability, memberIds, date, window)
              const intensity = count === 0 ? 0 : Math.ceil((count / members.length) * 3)
              const selected = selectedDate === date
              return (
                <button
                  key={date}
                  type="button"
                  className={`grid min-h-12 min-w-0 place-content-center gap-0.5 rounded-xl border px-0.5 text-center leading-tight transition-shadow hover:ring-1 hover:ring-[var(--accent)] sm:min-h-15 ${selected ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : 'border-transparent'}`}
                  style={{ backgroundColor: heatColors[intensity] }}
                  aria-label={`${longDate.format(parseDate(date))}, ${count} trên ${members.length} người rảnh`}
                  aria-controls="day-timeline"
                  aria-pressed={selected}
                  aria-current={date === today ? 'date' : undefined}
                  onClick={() => setSelectedDate(date)}
                >
                  <span className={`text-xs font-bold sm:text-sm ${date === today ? 'text-[var(--accent)]' : ''}`}>{dayNumber}</span>
                  <span className={`text-[0.625rem] font-semibold tabular-nums sm:text-xs ${count > 0 ? 'text-[var(--ink)]' : 'muted'}`}>
                    {count}/{members.length}
                  </span>
                </button>
              )
            })}
          </div>

          <p className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs muted">
            <span>Số người rảnh trong cả khung giờ</span>
            <span className="flex items-center gap-1" aria-hidden="true">
              Ít
              {heatColors.map((color) => <span key={color} className="size-3 rounded-sm" style={{ backgroundColor: color }} />)}
              Nhiều
            </span>
          </p>
        </section>
        <DayTimeline date={selectedDate} members={members} availability={availability} />
      </div>

      <section className="panel min-w-0 p-4 sm:p-6" aria-labelledby="best-days-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <h2 id="best-days-heading" className="section-title">Ngày phù hợp nhất</h2>
          <span className="text-xs font-semibold tabular-nums muted">Khung giờ {window.start_time}–{window.end_time}</span>
        </div>
        <div className="mt-4 space-y-3">
          <label className="grid gap-1 text-sm font-semibold">
            Số người rảnh tối thiểu
            <select className="field min-w-0" value={minPeople} onChange={(event) => setMinPeople(Number(event.target.value))}>
              {Array.from({ length: Math.max(members.length, 1) }, (_, index) => (
                <option key={index + 1} value={index + 1}>{index + 1} người</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="grid min-w-0 gap-1 text-sm font-semibold">
              Từ ngày
              <input className="field min-w-0 w-full" type="date" value={filterStart} onChange={(event) => setDateStart(event.target.value)} />
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-semibold">
              Đến ngày
              <input className="field min-w-0 w-full" type="date" value={filterEnd} onChange={(event) => setDateEnd(event.target.value)} />
            </label>
          </div>
        </div>
        {filterStart > filterEnd && (
          <p className="mt-4 text-sm text-[var(--busy)]" role="alert">Ngày kết thúc cần từ ngày bắt đầu trở đi.</p>
        )}
        {filterStart <= filterEnd && (bestDays.length === 0 ? (
          <p className="mt-4 rounded-xl bg-[var(--surface-soft)] p-3 text-sm muted" aria-live="polite">Chưa có ngày nào đủ người rảnh trong khung giờ này.</p>
        ) : (
          <ol className="mt-4 max-h-[32rem] space-y-2 overflow-y-auto" aria-label="Các ngày theo số người rảnh">
            {bestDays.map(({ date, freeCount }) => (
              <li key={date} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--line)] p-2.5">
                <div>
                  <p className="text-sm font-bold first-letter:uppercase" title={longDate.format(parseDate(date))}>{bestDayLabel.format(parseDate(date))}</p>
                  <p className="text-xs font-semibold tabular-nums text-[var(--free)]">{freeCount}/{members.length} người rảnh</p>
                </div>
                <button
                  type="button"
                  className="button text-sm"
                  aria-label={`Lên lịch hẹn ${longDate.format(parseDate(date))}`}
                  onClick={() => onPlan(date, window)}
                >
                  Lên lịch hẹn
                </button>
              </li>
            ))}
          </ol>
        ))}
      </section>
    </div>
  )
}
