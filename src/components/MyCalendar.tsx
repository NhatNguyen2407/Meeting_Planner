import { useRef, useState } from 'react'
import type { AvailabilityRow, AvailabilityStatus } from '../lib/freeCount'
import { datesBetween, formatDate, monthCalendar, parseDate } from '../lib/timeRanges'
import DayEditor, { STATUS_OPTIONS } from './DayEditor'
import type { AvailabilityEdit } from './DayEditor'

type MyCalendarProps = {
  memberId: string
  memberName: string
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

function statusLabel(status: AvailabilityStatus) {
  return STATUS_OPTIONS.find(({ value }) => value === status)?.label
}

export default function MyCalendar({ memberId, memberName, availability, onChange }: MyCalendarProps) {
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
      <header className="mb-5 sm:mb-6">
        <h2 id="calendar-heading" className="section-title">Lịch của tôi</h2>
        <p className="muted mt-1 text-sm">{memberName}, chọn ngày để cập nhật thời gian rảnh của bạn.</p>
      </header>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:gap-5">
        <section className="panel min-w-0 p-2 sm:p-5" aria-labelledby="calendar-month">
          <div className="flex items-center justify-between gap-2 px-1 pb-3 sm:px-0">
            <h3 id="calendar-month" className="text-lg font-bold sm:text-xl" aria-live="polite">Tháng {monthIndex + 1}, {year}</h3>
            <div className="flex gap-1.5">
              <button type="button" className="button grid size-11 min-w-0 place-items-center px-0 text-xl leading-none" aria-label="Tháng trước" onClick={() => changeMonth(-1)}>
                <span aria-hidden="true">‹</span>
              </button>
              <button type="button" className="button grid size-11 min-w-0 place-items-center px-0 text-xl leading-none" aria-label="Tháng sau" onClick={() => changeMonth(1)}>
                <span aria-hidden="true">›</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-0.5 sm:gap-1.5" aria-label="Lịch tháng">
            {WEEKDAYS.map(([short, full]) => (
              <div key={short} aria-label={full} className="pb-1 text-center text-[11px] font-semibold text-[var(--muted)] sm:text-xs">{short}</div>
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
                  className="flex min-h-12 min-w-0 flex-col items-center justify-start gap-1 overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--surface)] px-0.5 py-1.5 text-xs font-semibold transition enabled:hover:border-[var(--accent)] disabled:opacity-40 aria-pressed:border-[var(--accent)] aria-pressed:bg-[var(--accent-soft)] sm:min-h-[4.1rem] sm:items-start sm:rounded-xl sm:px-1.5 sm:py-1.5 sm:text-sm"
                >
                  <span className={`grid size-6 shrink-0 place-items-center rounded-full ${date === today ? 'bg-[var(--accent)] text-[var(--on-accent,#fff)]' : ''}`}>
                    {Number(date.slice(-2))}
                  </span>
                  {statuses.length > 0 && (
                    <span className="flex max-w-full items-center gap-0.5 sm:px-1" aria-hidden="true">
                      {statuses.map((status) => (
                        <span
                          key={status}
                          className="flex min-w-0 items-center gap-1 rounded-full px-0.5 sm:px-1.5 sm:py-0.5"
                          style={{ color: `var(--${status})`, backgroundColor: `var(--${status}-soft)` }}
                        >
                          <span className="size-1.5 shrink-0 rounded-full bg-current" />
                          {statuses.length === 1 && <span className="hidden truncate text-[10px] leading-3 xl:block">{statusLabel(status)}</span>}
                        </span>
                      ))}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[var(--line)] pt-2.5 sm:mt-4 sm:pt-3">
            <ul className="flex flex-wrap gap-x-3 gap-y-1.5 px-1 text-xs text-[var(--muted)] sm:px-0" aria-label="Chú thích trạng thái">
              {STATUS_OPTIONS.map(({ value, label }) => (
                <li key={value} className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full" aria-hidden="true" style={{ backgroundColor: `var(--${value})` }} />
                  {label}
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="button min-h-11 text-xs whitespace-nowrap aria-pressed:border-[var(--accent)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)] sm:text-sm"
              aria-pressed={rangeMode}
              onClick={toggleRangeMode}
            >
              Chọn nhiều ngày
            </button>
          </div>
          {rangeMode && (
            <p className="mt-2 px-1 text-xs font-medium text-[var(--accent)] sm:px-0" aria-live="polite">
              {anchor ? 'Chọn ngày kết thúc khoảng ngày.' : 'Chọn ngày bắt đầu, rồi chọn ngày kết thúc.'}
            </p>
          )}
        </section>

        <div ref={editor} className="min-w-0 scroll-mb-24">
          {anchor ? (
            <section className="panel p-5 sm:p-6">
              <h3 className="text-lg font-bold">Chọn ngày kết thúc</h3>
              <p className="muted mt-1 text-sm">Ngày bắt đầu {SHORT_DATE.format(parseDate(anchor))}</p>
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
