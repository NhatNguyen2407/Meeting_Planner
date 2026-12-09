import { useRef, useState } from 'react'
import type { AvailabilityRow, AvailabilityStatus } from '../lib/freeCount'
import { datesBetween, formatDate, monthCalendar, parseDate } from '../lib/timeRanges'
import DayEditor, { STATUS_OPTIONS } from './DayEditor'
import type { AvailabilityEdit } from './DayEditor'

type MyCalendarProps = {
  memberId: string
  availability: readonly AvailabilityRow[]
  onChange: (dates: string[], ranges: AvailabilityEdit[]) => Promise<void>
}

const WEEKDAYS = [
  ['T2', 'Thứ hai'],
  ['T3', 'Thứ ba'],
  ['T4', 'Thứ tư'],
  ['T5', 'Thứ năm'],
  ['T6', 'Thứ sáu'],
  ['T7', 'Thứ bảy'],
  ['CN', 'Chủ nhật'],
]

const DAY_LABEL = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full' })
const SHORT_DATE = new Intl.DateTimeFormat('vi-VN', { day: 'numeric', month: 'numeric', year: 'numeric' })
const STATUS_MARKERS: Record<AvailabilityStatus, string> = {
  free: 'rounded-full bg-current',
  busy: 'rounded-[1px] bg-current',
  unsure: 'rotate-45 rounded-[1px] border border-current',
}

function statusLabel(status: AvailabilityStatus) {
  return STATUS_OPTIONS.find(({ value }) => value === status)?.label
}

export default function MyCalendar({ memberId, availability, onChange }: MyCalendarProps) {
  const today = formatDate(new Date())
  const [month, setMonth] = useState(() => parseDate(today))
  const [selection, setSelection] = useState<[string, string]>([today, today])
  const [rangeMode, setRangeMode] = useState(false)
  const [anchor, setAnchor] = useState<string | null>(null)
  const editor = useRef<HTMLDivElement>(null)

  const year = month.getFullYear()
  const monthIndex = month.getMonth()
  const monthPrefix = formatDate(new Date(year, monthIndex, 1)).slice(0, 7)
  const days = monthCalendar(year, monthIndex)
  const dates = datesBetween(...selection)
  const rowsByDate = new Map<string, AvailabilityEdit[]>()

  for (const row of availability) {
    if (row.member_id !== memberId) continue
    const rows = rowsByDate.get(row.date) ?? []
    rows.push({ start_time: row.start_time, end_time: row.end_time, status: row.status })
    rowsByDate.set(row.date, rows)
  }

  const dateLabel = dates.length === 1
    ? DAY_LABEL.format(parseDate(selection[0]))
    : `${SHORT_DATE.format(parseDate(selection[0]))} – ${SHORT_DATE.format(parseDate(selection[1]))}`

  function changeMonth(offset: number) {
    setMonth(new Date(year, monthIndex + offset, 1))
  }

  function selectDay(date: string) {
    if (rangeMode && !anchor) {
      setAnchor(date)
      setSelection([date, date])
      return
    }

    if (rangeMode && anchor) {
      setSelection(anchor <= date ? [anchor, date] : [date, anchor])
      setAnchor(null)
    } else {
      setSelection([date, date])
    }

    if (window.matchMedia('(max-width: 1023px)').matches) {
      requestAnimationFrame(() => editor.current?.scrollIntoView({
        block: 'nearest',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      }))
    }
  }

  function toggleRangeMode() {
    if (rangeMode) {
      setSelection([selection[0], selection[0]])
      setAnchor(null)
    }
    setRangeMode(!rangeMode)
  }

  return (
    <section aria-labelledby="calendar-heading">
      <header className="mb-3 sm:mb-4">
        <h2 id="calendar-heading" className="section-title">Lịch của tôi</h2>
      </header>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-5">
        <section className="panel min-w-0" aria-labelledby="calendar-month">
          <div className="flex items-center justify-between gap-2 px-3 py-2 sm:px-4">
            <h3 id="calendar-month" className="text-base font-semibold tabular-nums" aria-live="polite">Tháng {monthIndex + 1}, {year}</h3>
            <div className="flex gap-1">
              <button type="button" className="button size-11 min-w-0 px-0" aria-label="Tháng trước" onClick={() => changeMonth(-1)}>
                <span className="size-2 rotate-45 border-b-[1.5px] border-l-[1.5px]" aria-hidden="true" />
              </button>
              <button type="button" className="button size-11 min-w-0 px-0" aria-label="Tháng sau" onClick={() => changeMonth(1)}>
                <span className="size-2 -rotate-45 border-r-[1.5px] border-b-[1.5px]" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-px border-y border-[var(--line)] bg-[var(--line)]" aria-label="Lịch tháng">
            {WEEKDAYS.map(([short, full]) => (
              <div key={short} aria-label={full} className="bg-[var(--surface-soft)] py-2 text-center text-xs font-medium text-[var(--muted)]">{short}</div>
            ))}
            {days.map((date) => {
              const inMonth = date.startsWith(monthPrefix)
              const selected = date >= selection[0] && date <= selection[1]
              const statuses = [...new Set(rowsByDate.get(date)?.map((row) => row.status))]
              const label = DAY_LABEL.format(parseDate(date))

              return (
                <button
                  key={date}
                  type="button"
                  disabled={!inMonth}
                  aria-label={statuses.length ? `${label}, ${statuses.map(statusLabel).join(', ')}` : label}
                  aria-pressed={selected && inMonth}
                  aria-current={date === today ? 'date' : undefined}
                  onClick={() => selectDay(date)}
                  className="flex min-h-11 min-w-0 flex-col items-center gap-1 bg-[var(--surface)] px-0.5 py-1.5 text-sm tabular-nums transition-colors enabled:hover:bg-[var(--surface-soft)] focus-visible:outline-offset-[-2px] disabled:bg-[var(--surface-soft)] disabled:text-[var(--muted)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:font-semibold aria-pressed:text-[var(--accent)] aria-pressed:hover:bg-[var(--accent-soft)] sm:min-h-15 sm:items-start sm:px-2"
                >
                  <span className={`grid size-6 shrink-0 place-items-center rounded-md ${date === today ? 'bg-[var(--accent)] font-semibold text-[var(--on-accent,#fff)]' : ''}`}>
                    {Number(date.slice(-2))}
                  </span>
                  {statuses.length > 0 && (
                    <span className="flex items-center gap-1 sm:pl-1.5" aria-hidden="true">
                      {statuses.map((status) => (
                        <span
                          key={status}
                          className={`size-1.5 shrink-0 ${STATUS_MARKERS[status]}`}
                          style={{ color: `var(--${status})` }}
                        />
                      ))}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2.5 sm:px-4">
            <ul className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-[var(--muted)]" aria-label="Chú thích trạng thái">
              {STATUS_OPTIONS.map(({ value, label }) => (
                <li key={value} className="flex items-center gap-1.5">
                  <span className={`size-2 ${STATUS_MARKERS[value]}`} aria-hidden="true" style={{ color: `var(--${value})` }} />
                  {label}
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="button min-h-11 px-2.5 text-xs whitespace-nowrap aria-pressed:border-[var(--accent)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)] sm:px-3 sm:text-sm"
              aria-pressed={rangeMode}
              onClick={toggleRangeMode}
            >
              Chọn nhiều ngày
            </button>
            {rangeMode && (
              <p className="w-full text-xs text-[var(--muted)]" aria-live="polite">
                {anchor ? 'Chọn ngày kết thúc.' : 'Chọn ngày bắt đầu, rồi chọn ngày kết thúc.'}
              </p>
            )}
          </div>
        </section>

        <div ref={editor} className="min-w-0 scroll-mb-24">
          {anchor ? (
            <section className="panel p-3.5 sm:p-4">
              <h3 className="text-base font-semibold">Từ ngày {SHORT_DATE.format(parseDate(anchor))}</h3>
            </section>
          ) : (
            <DayEditor
              key={`${memberId}:${selection[0]}:${selection[1]}`}
              dates={dates}
              dateLabel={dateLabel}
              initialRows={dates.length === 1 ? rowsByDate.get(dates[0]) ?? [] : []}
              onChange={onChange}
            />
          )}
        </div>
      </div>
    </section>
  )
}
