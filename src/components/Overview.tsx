import { useState } from 'react'
import { countFreePeople, rankBestDays } from '../lib/freeCount'
import type { Availability, Member } from '../lib/storage'
import { useLanguage } from '../lib/theme'
import { ALL_DAY, PRESETS, formatDate, formatTime, monthCalendar, parseDate, parseTime } from '../lib/timeRanges'
import type { TimeRange } from '../lib/timeRanges'
import DayTimeline from './DayTimeline'

const weekdays = {
  vi: ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'],
  en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
}
const quarterHours = Array.from({ length: 97 }, (_, index) => formatTime(index * 15))
const heatColors = [
  'var(--surface)',
  'var(--free-soft)',
  'color-mix(in srgb, var(--free) 17%, var(--surface))',
  'color-mix(in srgb, var(--free) 29%, var(--surface))',
]

interface OverviewProps {
  members: Member[]
  availability: Availability[]
  onPlan?: (date: string, window: TimeRange) => void
}

export default function Overview({ members, availability, onPlan }: OverviewProps) {
  const { language, locale, t } = useLanguage()
  const [month, setMonth] = useState(() => new Date())
  const [selectedDate, setSelectedDate] = useState(() => formatDate(new Date()))
  const [timeFilter, setTimeFilter] = useState('all')
  const [customWindow, setCustomWindow] = useState<TimeRange>({ start_time: '18:00', end_time: '20:00' })
  const [minPeople, setMinPeople] = useState(1)
  const [dateStart, setDateStart] = useState('')
  const [dateEnd, setDateEnd] = useState('')

  const monthLabel = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' })
  const longDate = new Intl.DateTimeFormat(locale, { dateStyle: 'full' })
  const bestDayLabel = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'short' })
  const timeFilters = [
    { id: 'all', label: t('Cả ngày', 'All day') },
    ...PRESETS.map(({ id, label, labelEn }) => ({ id, label: t(label, labelEn) })),
    { id: 'custom', label: t('Tùy chỉnh', 'Custom') },
  ]
  const memberNoun = members.length === 1 ? 'person' : 'people'
  const year = month.getFullYear()
  const monthIndex = month.getMonth()
  const firstDay = formatDate(new Date(year, monthIndex, 1))
  const lastDay = formatDate(new Date(year, monthIndex + 1, 0))
  const filterStart = dateStart || firstDay
  const filterEnd = dateEnd || lastDay
  const today = formatDate(new Date())
  const activeWindow = timeFilter === 'custom' ? customWindow : PRESETS.find((preset) => preset.id === timeFilter) ?? ALL_DAY
  const memberIds = members.map((member) => member.id)
  const candidateDates = [...new Set(availability
    .filter((row) => row.status === 'free' && row.date >= filterStart && row.date <= filterEnd)
    .map((row) => row.date))]
  const bestDays = rankBestDays(availability, memberIds, candidateDates, activeWindow, minPeople)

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

  function selectDay(date: string, tapped: boolean) {
    setSelectedDate(date)

    if (tapped && window.matchMedia('(max-width: 1023px)').matches) {
      requestAnimationFrame(() => document.getElementById('day-timeline')?.scrollIntoView({
        block: 'nearest',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      }))
    }
  }

  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(18.5rem,0.46fr)] lg:items-start">
      <div className="min-w-0 space-y-4">
        <section className="panel min-w-0 overflow-hidden" aria-labelledby="heatmap-heading">
          <header className="border-b border-[var(--line)] px-3.5 py-3.5 sm:px-5">
            <h2 id="heatmap-heading" className="section-title">{t('Lịch rảnh của nhóm', 'Group availability')}</h2>
          </header>
          <fieldset className="min-w-0 border-b border-[var(--line)] bg-[var(--surface-soft)] px-3.5 py-2.5 sm:px-5">
            <legend className="sr-only">{t('Khung giờ', 'Time window')}</legend>
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
              <span className="text-xs font-semibold muted" aria-hidden="true">{t('Khung giờ', 'Time window')}</span>
              <div className="grid w-full min-w-0 grid-cols-3 gap-1.5 sm:flex sm:w-auto sm:flex-wrap">
                {timeFilters.map((filter) => (
                  <button
                    key={filter.id}
                    type="button"
                    className={`min-h-11 whitespace-nowrap rounded-full border px-1.5 text-xs font-medium transition-colors sm:min-h-9 sm:px-2.5 sm:text-sm ${timeFilter === filter.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--muted)]'}`}
                    aria-pressed={timeFilter === filter.id}
                    onClick={() => setTimeFilter(filter.id)}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>
            </div>
            {timeFilter === 'custom' && (
              <div className="mt-2.5 grid max-w-sm grid-cols-2 gap-2.5">
                <label className="grid min-w-0 gap-1 text-xs font-semibold">
                  {t('Bắt đầu', 'Start')}
                  <select className="field min-w-0" value={customWindow.start_time} onChange={(event) => changeCustomStart(event.target.value)}>
                    {quarterHours.slice(0, -1).map((time) => <option key={time}>{time}</option>)}
                  </select>
                </label>
                <label className="grid min-w-0 gap-1 text-xs font-semibold">
                  {t('Kết thúc', 'End')}
                  <select className="field min-w-0" value={customWindow.end_time} onChange={(event) => changeCustomEnd(event.target.value)}>
                    {quarterHours.slice(1).map((time) => <option key={time}>{time}</option>)}
                  </select>
                </label>
              </div>
            )}
          </fieldset>

          <div className="px-3.5 pb-3.5 pt-2.5 sm:px-5 sm:pb-4">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold first-letter:uppercase sm:text-base" aria-live="polite">{monthLabel.format(month)}</h3>
              <div className="flex gap-1.5">
                <button className="button size-11 !p-0" type="button" aria-label={t('Tháng trước', 'Previous month')} onClick={() => changeMonth(-1)}>
                  <span className="text-xl leading-none" aria-hidden="true">‹</span>
                </button>
                <button className="button size-11 !p-0" type="button" aria-label={t('Tháng sau', 'Next month')} onClick={() => changeMonth(1)}>
                  <span className="text-xl leading-none" aria-hidden="true">›</span>
                </button>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-[var(--line)]">
              <div className="grid grid-cols-7 border-b border-[var(--line)] bg-[var(--surface-soft)]">
                {weekdays[language].map((day) => <div key={day} className="py-2 text-center text-xs font-semibold muted">{day}</div>)}
              </div>
              <div className="grid grid-cols-7 gap-px bg-[var(--line)]">
                {monthCalendar(year, monthIndex).map((date) => {
                  const inMonth = date >= firstDay && date <= lastDay
                  const dayNumber = Number(date.slice(-2))
                  if (!inMonth) {
                    return <span key={date} className="min-h-12 bg-[var(--surface-soft)] px-1.5 pt-1.5 text-xs tabular-nums muted sm:min-h-14 sm:p-2" aria-hidden="true">{dayNumber}</span>
                  }
                  const count = countFreePeople(availability, memberIds, date, activeWindow)
                  const intensity = count === 0 ? 0 : Math.ceil((count / members.length) * 3)
                  const selected = selectedDate === date
                  const countLabel = t(`${count} trên ${members.length} người rảnh`, `${count} of ${members.length} ${memberNoun} free`)
                  return (
                    <button
                      key={date}
                      type="button"
                      className={`flex min-h-12 min-w-0 flex-col items-start justify-between px-1.5 py-1.5 text-left leading-tight tabular-nums transition-shadow focus-visible:-outline-offset-2 sm:min-h-14 sm:p-2 ${selected
                        ? 'shadow-[inset_0_0_0_2px_var(--accent)]'
                        : 'hover:shadow-[inset_0_0_0_1px_var(--accent)]'}`}
                      style={{ backgroundColor: heatColors[intensity] }}
                      aria-label={`${longDate.format(parseDate(date))}, ${countLabel}`}
                      aria-controls="day-timeline"
                      aria-pressed={selected}
                      aria-current={date === today ? 'date' : undefined}
                      onClick={(event) => selectDay(date, event.detail !== 0)}
                    >
                      <span className={`-ml-0.5 inline-grid size-5 place-items-center rounded-full text-xs font-semibold sm:size-6 sm:text-sm ${date === today ? 'bg-[var(--accent)] text-[var(--on-accent)]' : ''}`}>{dayNumber}</span>
                      <span className={`max-w-full truncate text-[0.6875rem] font-medium sm:text-xs ${count > 0 ? 'text-[var(--free)]' : 'muted'}`}>
                        {count}/{members.length}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            <p className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs muted">
              <span>{t('Rảnh trọn khung giờ', 'Free for the entire window')}</span>
              <span className="flex items-center gap-1" aria-hidden="true">
                {t('Ít', 'Fewer')}
                {heatColors.map((color) => <span key={color} className="size-3 rounded-xs border border-[var(--line)]" style={{ backgroundColor: color }} />)}
                {t('Nhiều', 'More')}
              </span>
            </p>
          </div>
        </section>
        <DayTimeline date={selectedDate} members={members} availability={availability} />
      </div>

      <section className="panel min-w-0 overflow-hidden" aria-labelledby="best-days-heading">
        <header className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 border-b border-[var(--line)] px-3.5 py-3.5 sm:px-4">
          <h2 id="best-days-heading" className="section-title">{t('Ngày phù hợp nhất', 'Best days')}</h2>
          <span className="text-xs font-medium tabular-nums muted">{activeWindow.start_time}–{activeWindow.end_time}</span>
        </header>
        <div className="space-y-2.5 border-b border-[var(--line)] px-3.5 py-3 sm:px-4">
          <label className="grid min-w-0 gap-1 text-xs font-semibold">
            {t('Số người rảnh tối thiểu', 'Minimum people free')}
            <select className="field min-w-0" value={minPeople} onChange={(event) => setMinPeople(Number(event.target.value))}>
              {Array.from({ length: Math.max(members.length, 1) }, (_, index) => (
                <option key={index + 1} value={index + 1}>{t(`${index + 1} người`, `${index + 1} ${index === 0 ? 'person' : 'people'}`)}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2.5">
            <label className="grid min-w-0 gap-1 text-xs font-semibold">
              {t('Từ ngày', 'From date')}
              <input className="field min-w-0 w-full" type="date" value={filterStart} onChange={(event) => setDateStart(event.target.value)} />
            </label>
            <label className="grid min-w-0 gap-1 text-xs font-semibold">
              {t('Đến ngày', 'To date')}
              <input className="field min-w-0 w-full" type="date" value={filterEnd} onChange={(event) => setDateEnd(event.target.value)} />
            </label>
          </div>
        </div>
        {filterStart > filterEnd && (
          <p className="px-3.5 py-3 text-sm text-[var(--busy)] sm:px-4" role="alert">{t('Ngày kết thúc cần từ ngày bắt đầu trở đi.', 'Choose an end date on or after the start date.')}</p>
        )}
        {filterStart <= filterEnd && (bestDays.length === 0 ? (
          <p className="px-3.5 py-4 text-sm muted sm:px-4" aria-live="polite">{t('Chưa có ngày nào đủ người rảnh trong khung giờ này.', 'No dates meet your filters yet.')}</p>
        ) : (
          <ol className="max-h-[32rem] divide-y divide-[var(--line)] overflow-y-auto" aria-label={t('Các ngày theo số người rảnh', 'Days ranked by availability')}>
            {bestDays.map(({ date, freeCount }) => (
              <li key={date} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 px-3.5 py-2.5 sm:px-4">
                <div className="min-w-0">
                  <p className="text-sm font-semibold first-letter:uppercase" title={longDate.format(parseDate(date))}>{bestDayLabel.format(parseDate(date))}</p>
                  <p className="text-xs font-medium tabular-nums text-[var(--free)]">{freeCount}/{members.length} {t('người rảnh', `${memberNoun} free`)}</p>
                </div>
                {onPlan && (
                  <button
                    type="button"
                    className="button shrink-0 whitespace-nowrap border-[var(--accent-soft)] bg-[var(--accent-soft)] px-2.5 text-[var(--accent)] hover:border-[var(--accent)]"
                    aria-label={`${t('Lên lịch hẹn', 'Plan a hangout for')} ${longDate.format(parseDate(date))}`}
                    onClick={() => onPlan(date, activeWindow)}
                  >
                    {t('Lên lịch hẹn', 'Plan a hangout')}
                  </button>
                )}
              </li>
            ))}
          </ol>
        ))}
      </section>
    </div>
  )
}
