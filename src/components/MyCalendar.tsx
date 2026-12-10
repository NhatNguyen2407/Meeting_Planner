import { useRef, useState } from 'react'
import type { AvailabilityRow, AvailabilityStatus } from '../lib/freeCount'
import { useLanguage } from '../lib/theme'
import { datesBetween, formatDate, monthCalendar, parseDate } from '../lib/timeRanges'
import DayEditor, { STATUS_LABELS, STATUS_OPTIONS } from './DayEditor'
import type { AvailabilityEdit } from './DayEditor'

type MyCalendarProps = {
  memberId: string
  availability: readonly AvailabilityRow[]
  onChange: (dates: string[], ranges: AvailabilityEdit[]) => Promise<void>
  readOnly?: boolean
}

const WEEKDAYS = [
  { vi: ['T2', 'Thứ hai'], en: ['Mon', 'Monday'] },
  { vi: ['T3', 'Thứ ba'], en: ['Tue', 'Tuesday'] },
  { vi: ['T4', 'Thứ tư'], en: ['Wed', 'Wednesday'] },
  { vi: ['T5', 'Thứ năm'], en: ['Thu', 'Thursday'] },
  { vi: ['T6', 'Thứ sáu'], en: ['Fri', 'Friday'] },
  { vi: ['T7', 'Thứ bảy'], en: ['Sat', 'Saturday'] },
  { vi: ['CN', 'Chủ nhật'], en: ['Sun', 'Sunday'] },
] as const

const STATUS_MARKERS: Record<AvailabilityStatus, string> = {
  free: 'rounded-full bg-current',
  busy: 'rounded-[1px] bg-current',
  unsure: 'rotate-45 rounded-[1px] border border-current',
}

export default function MyCalendar({ memberId, availability, onChange, readOnly = false }: MyCalendarProps) {
  const { language, locale, t } = useLanguage()
  const dayFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'full' })
  const shortDateFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'numeric', year: 'numeric' })
  const monthFormat = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' })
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
  const dates = readOnly ? [] : datesBetween(...selection)
  const rowsByDate = new Map<string, AvailabilityEdit[]>()
  const DayCell = readOnly ? 'div' : 'button'

  for (const row of availability) {
    if (row.member_id !== memberId) continue
    const rows = rowsByDate.get(row.date) ?? []
    rows.push({ start_time: row.start_time, end_time: row.end_time, status: row.status })
    rowsByDate.set(row.date, rows)
  }

  const dateLabel = dates.length === 1
    ? dayFormat.format(parseDate(selection[0]))
    : `${shortDateFormat.format(parseDate(selection[0]))} – ${shortDateFormat.format(parseDate(selection[1]))}`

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
        <h2 id="calendar-heading" className="section-title">{t('Lịch của tôi', 'My Calendar')}</h2>
      </header>

      <div className={readOnly ? undefined : 'grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-5'}>
        <section className="panel min-w-0 overflow-hidden" aria-labelledby="calendar-month">
          <div className="flex items-center justify-between gap-2 px-3 py-2.5 sm:px-4">
            <h3 id="calendar-month" className="text-base font-semibold tabular-nums first-letter:uppercase" aria-live="polite">{monthFormat.format(month)}</h3>
            <div className="flex gap-1">
              <button type="button" className="button size-11 min-w-0 rounded-full px-0" aria-label={t('Tháng trước', 'Previous month')} onClick={() => changeMonth(-1)}>
                <span className="size-2 rotate-45 border-b-[1.5px] border-l-[1.5px]" aria-hidden="true" />
              </button>
              <button type="button" className="button size-11 min-w-0 rounded-full px-0" aria-label={t('Tháng sau', 'Next month')} onClick={() => changeMonth(1)}>
                <span className="size-2 -rotate-45 border-r-[1.5px] border-b-[1.5px]" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div role="group" className="grid grid-cols-7 gap-px border-y border-[var(--line)] bg-[var(--line)]" aria-label={t('Lịch tháng', 'Month calendar')}>
            {WEEKDAYS.map((weekday) => {
              const [short, full] = weekday[language]
              return <div key={weekday.en[0]} aria-label={full} className="bg-[var(--surface-soft)] py-2 text-center text-xs font-medium text-[var(--muted)]">{short}</div>
            })}
            {days.map((date) => {
              const inMonth = date.startsWith(monthPrefix)
              const selected = !readOnly && inMonth && date >= selection[0] && date <= selection[1]
              const selectionEndpoint = selected && (date === selection[0] || date === selection[1])
              const badge = date === today
                ? 'bg-[var(--accent)] font-semibold text-[var(--on-accent)]'
                : selectionEndpoint ? 'bg-[var(--surface)] ring-1 ring-[var(--accent)]' : ''
              const statuses = [...new Set(rowsByDate.get(date)?.map((row) => row.status))]
              const statusLabels = statuses.map((status) => STATUS_LABELS[status][language])
              const label = [dayFormat.format(parseDate(date)), ...statusLabels].join(', ')
              const cellColor = inMonth ? 'bg-[var(--surface)]' : 'bg-[var(--surface-soft)] text-[var(--muted)]'
              const interactiveStyle = readOnly ? '' : 'transition-colors enabled:hover:bg-[var(--surface-soft)] focus-visible:outline-offset-[-2px] aria-pressed:bg-[var(--accent-soft)] aria-pressed:font-semibold aria-pressed:text-[var(--accent)] aria-pressed:hover:bg-[var(--accent-soft)]'
              const buttonProps = readOnly ? {} : {
                type: 'button' as const,
                disabled: !inMonth,
                'aria-label': label,
                'aria-pressed': selected,
                onClick: () => selectDay(date),
              }

              return (
                <DayCell
                  key={date}
                  aria-current={date === today ? 'date' : undefined}
                  className={`flex min-h-11 min-w-0 flex-col items-center gap-0.5 px-0.5 py-1 text-sm tabular-nums sm:min-h-15 sm:items-start sm:px-2 ${cellColor} ${interactiveStyle}`}
                  {...buttonProps}
                >
                  {readOnly && <span className="sr-only">{label}</span>}
                  <span className={`grid size-6 shrink-0 place-items-center rounded-full ${badge}`} aria-hidden={readOnly || undefined}>
                    {Number(date.slice(-2))}
                  </span>
                  {statuses.length > 0 && (
                    <span className="flex items-center gap-0.5 sm:pl-1.5" aria-hidden="true">
                      {statuses.map((status) => (
                        <span
                          key={status}
                          className="grid size-2.5 shrink-0 place-items-center rounded-full"
                          style={{ backgroundColor: `var(--${status}-soft)`, color: `var(--${status})` }}
                        >
                          <span className={`size-1.5 ${STATUS_MARKERS[status]}`} />
                        </span>
                      ))}
                    </span>
                  )}
                </DayCell>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2.5 sm:px-4">
            <ul className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-[var(--muted)]" aria-label={t('Chú thích trạng thái', 'Availability legend')}>
              {STATUS_OPTIONS.map((value) => (
                <li key={value} className="flex items-center gap-1.5">
                  <span className={`size-2 ${STATUS_MARKERS[value]}`} aria-hidden="true" style={{ color: `var(--${value})` }} />
                  {STATUS_LABELS[value][language]}
                </li>
              ))}
            </ul>
            {!readOnly && (
              <>
                <button
                  type="button"
                  className="button min-h-11 px-2.5 text-xs whitespace-nowrap aria-pressed:border-[var(--accent)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)] sm:px-3 sm:text-sm"
                  aria-pressed={rangeMode}
                  onClick={toggleRangeMode}
                >
                  {t('Chọn nhiều ngày', 'Select date range')}
                </button>
                {rangeMode && (
                  <p className="w-full text-xs text-[var(--muted)]" aria-live="polite">
                    {anchor
                      ? t('Chọn ngày kết thúc.', 'Select the end date.')
                      : t('Chọn ngày bắt đầu, rồi chọn ngày kết thúc.', 'Select a start date, then an end date.')}
                  </p>
                )}
              </>
            )}
          </div>
        </section>

        {!readOnly && (
          <div ref={editor} className="min-w-0 scroll-mb-24">
            {anchor ? (
              <section className="panel p-3.5 sm:p-4">
                <h3 className="text-base font-semibold">{t('Từ ngày', 'Starting on')} {shortDateFormat.format(parseDate(anchor))}</h3>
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
        )}
      </div>
    </section>
  )
}
