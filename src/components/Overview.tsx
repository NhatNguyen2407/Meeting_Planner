import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { rankBestDays, suggestSlots } from '../lib/freeCount'
import { storage, type Availability, type Board, type BoardItem, type BoardTheme, type GroupData, type Member, type ToolAction } from '../lib/storage'
import { mapUrl, RemoveItem, Plans, Expenses, Memories, Wrapped, type EventPlan } from './Events'
import { useLanguage } from '../lib/theme'
import { ALL_DAY, PRESETS, formatDate, formatTime, monthCalendar, parseDate, parseTime, shiftedDate } from '../lib/timeRanges'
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
  // The calendar and ranked list share one calculation, including when the date filter spans months.
  const ranked = useMemo(() => {
    const dates = new Set<string>()
    for (const {date, status} of availability) {
      if (status === 'free' && ((date >= firstDay && date <= lastDay) || (date >= filterStart && date <= filterEnd))) dates.add(date)
    }
    return rankBestDays(availability, members.map((member) => member.id), [...dates], activeWindow)
  }, [availability, members, firstDay, lastDay, filterStart, filterEnd, activeWindow])
  const counts = new Map(ranked.map(({date, freeCount}) => [date, freeCount]))
  const bestDays = ranked.filter(({date, freeCount}) => date >= filterStart && date <= filterEnd && freeCount >= minPeople)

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
                  const count = counts.get(date) ?? 0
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

const tools = {
  match: ['Cùng chọn', 'Group Match', 'Mỗi người chọn riêng, chỉ hiện ý tưởng chung.', 'Swipe privately and reveal shared favorites.', 'M12 21 4 13C-3 6 6 0 12 7c6-7 15-1 8 6Z'],
  poll: ['Bình chọn', 'Polls', 'Chọn ngày, món ăn hoặc điểm đến.', 'Vote on a date, meal or destination.', 'M4 5v15h16M8 16v-5m5 5V4m5 12V8'],
  place: ['Nơi muốn đến', 'Places wishlist', 'Lưu địa điểm, giá và liên kết bản đồ.', 'Keep places, prices and map links together.', 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0'],
  surprise: ['Gợi ý bất ngờ', 'Surprise me', 'Tìm một ý tưởng phù hợp giờ rảnh và chi phí.', 'Find a plan that fits your time and budget.', 'm10 3 2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM19 2v5m-2.5-2.5h5M19 16v6m-3-3h6'],
  trip: ['Lên lịch chuyến đi', 'Trip planner', 'Tạo lịch trình nhiều ngày từ các địa điểm đã lưu.', 'Build a multi-day itinerary from saved places.', 'M3 6 9 3l6 3 6-3v15l-6 3-6-3-6 3ZM9 3v15m6-12v15'],
  series: ['Hẹn định kỳ', 'Recurring hangouts', 'Hẹn hằng tuần, cách tuần hoặc hằng tháng.', 'Plan weekly, fortnightly or monthly meetings.', 'm16 2 4 4-4 4M4 11V9a3 3 0 0 1 3-3h13M8 22l-4-4 4-4m12-1v2a3 3 0 0 1-3 3H4'],
  expense: ['Chia tiền', 'Split expenses', 'Ghi chi phí và xem ai cần trả ai.', 'Track shared bills and see who owes whom.', 'M5 3h14v18l-3-2-4 2-4-2-3 2ZM9 8h6m-6 4h4'],
  goal: ['Điều muốn làm', 'Bucket list', 'Đánh dấu những việc cả nhóm đã làm.', 'Check off goals you complete together.', 'M4 21V4q4-3 8 0t8 0v10q-4 3-8 0t-8 0'],
  memory: ['Kỷ niệm', 'Memories', 'Lưu ảnh và lời nhắn về những lần gặp.', 'Add photos and notes to past hangouts.', 'M3 5h18v14H3ZM3 16l6-6 6 6m-2-2 3-3 5 5M17 8h.01'],
  recap: ['Nhìn lại một năm', 'Hangout Wrapped', 'Tạo thẻ tổng kết để chia sẻ khi muốn.', 'Make a year-in-review card you can share.', 'M12 3v9h9A9 9 0 1 1 12 3ZM16 3a7 7 0 0 1 5 5h-5Z'],
  settings: ['Quyền riêng tư và giao diện', 'Privacy & appearance', 'Lịch cá nhân, màu nhóm và đồng bộ lịch.', 'Schedule visibility, group colors and calendar sync.', 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM8.5 11.5l2.5 2.5 5-5'],
} as const
type Tool = keyof typeof tools

function ToolIcon({ id }: { id: Tool | 'back' | 'time' | 'grid' }) {
  const path = id === 'back' ? 'M20 12H4m7-7-7 7 7 7' : id === 'time' ? 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2'
    : id === 'grid' ? 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z' : tools[id][4]
  return <svg className="tool-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg>
}

export type ToolProps = {
  group: GroupData
  board: Board
  me: string
  working: boolean
  send: (input: ToolAction | { action: 'subscribe' }) => Promise<boolean | string>
  onPlan: (input: EventPlan) => void
  onAgenda: () => void
}

type GroupToolsProps = Omit<ToolProps, 'board' | 'me'> & {
  children: ReactNode
  me?: string
  board?: Board
  error: 'load' | 'save' | null
  refresh: () => void
}

export function GroupTools({ children, me, board, error, refresh, ...props }: GroupToolsProps) {
  const { t } = useLanguage()
  const [page, setPage] = useState<Tool | 'menu' | null>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const open = (next: typeof page) => {
    setPage(next)
    requestAnimationFrame(() => {
      title.current?.scrollIntoView({ block: 'start' })
      title.current?.focus({ preventScroll: true })
    })
  }
  if (!me) return children
  const message = error && <div className="tool-row mb-3 text-sm text-[var(--busy)]" role="alert">
    {error === 'load' ? t('Chưa tải được công cụ nhóm.', 'Group tools could not load.') :
      t('Chưa lưu được. Kiểm tra kết nối, dữ liệu và dung lượng rồi thử lại.', 'Could not save. Check your connection, entries and storage, then retry.')}
    {error === 'load' && <button type="button" className="button" onClick={refresh}>{t('Thử lại', 'Retry')}</button>}
  </div>
  if (!board) return <>{message}{children}</>
  const ctx = { ...props, board, me }
  if (!page) return <>
    <div className="tool-row between mb-4">
      <FreeNow {...ctx} />
      <button className="button" onClick={() => open('menu')}><ToolIcon id="grid"/>{t('Công cụ nhóm', 'Group tools')}</button>
    </div>
    {message}{children}
  </>
  const menu = t('Công cụ nhóm', 'Group tools')
  const sections: [string, Tool[]][] = [
    [t('Chọn hoạt động', 'Pick an activity'), ['match', 'poll', 'place', 'surprise']],
    [t('Lên kế hoạch', 'Make a plan'), ['trip', 'series', 'expense']],
    [t('Cùng nhau', 'Together'), ['goal', 'memory', 'recap', 'settings']],
  ]
  const paid = board.level === 'plus' || board.level === 'pilot'
  const locked = (id: Tool) => (id === 'series' && !paid) || (['expense','trip'].includes(id) && board.level === 'free')
  return <section className="tools tool-stack">
    <header className="tool-row">
      <button className="tool-back" aria-label={page === 'menu' ? t('Về lịch nhóm', 'Back to group') : menu} onClick={() => open(page === 'menu' ? null : 'menu')}><ToolIcon id="back"/></button>
      <h2 className="section-title min-w-0 flex-1 scroll-mt-4" ref={title} tabIndex={-1}>{page === 'menu' ? menu : t(tools[page][0],tools[page][1])}</h2>
      <button className="tool-link" disabled={props.working} onClick={refresh}>{t('Làm mới','Refresh')}</button>
    </header>
    {message}
    {page === 'menu' && sections.map(([label, ids]) => (
      <section key={label}>
        <h3 className="mb-2 text-sm font-semibold muted">{label}</h3>
        <div className="panel tool-list">
          {ids.map((id) => {
            const [vi, en, descVi, descEn] = tools[id]
            const count = board.items.filter((item) => item.kind === id && !item.done_at).length
            return <button key={id} onClick={() => open(id)}>
              <ToolIcon id={id}/><span className="min-w-0 flex-1"><strong className="block font-semibold">{t(vi,en)}</strong>
                <span className="tool-note">{t(descVi,descEn)}</span></span>
              {locked(id) ? <span className="tool-pill">Plus</span> : count > 0 && <span className="tool-pill">{count}</span>}
              <span className="muted text-xl" aria-hidden="true">›</span>
            </button>
          })}
        </div>
      </section>
    ))}
    {(page === 'match' || page === 'poll') && <Decisions key={page} {...ctx} kind={page}/>}
    {(page === 'place' || page === 'goal') && <Lists key={page} {...ctx} kind={page}/>}
    {page === 'surprise' && <Surprise {...ctx}/>}
    {(page === 'series' || page === 'trip') && <Plans key={page} {...ctx} kind={page} locked={locked(page)}/>}
    {page === 'expense' && <Expenses {...ctx} locked={locked(page)}/>}
    {page === 'memory' && <Memories {...ctx}/>}
    {page === 'recap' && <Wrapped {...ctx}/>}
    {page === 'settings' && <GroupPreferences {...ctx}/>}
  </section>
}

function FreeNow({ board, group, me, send, working }: ToolProps) {
  const { t, locale } = useLanguage()
  const [minutes, setMinutes] = useState(60)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000)
    return () => window.clearInterval(timer)
  }, [])
  const present = board.members.filter((m) => m.free_until && Date.parse(m.free_until) > now)
  const mine = present.find((m) => m.id === me)
  if (group.group.archived_at && !mine) return null
  return <div className="grid min-w-0 gap-1">
    <div className="tool-row">
      <button className="button button-primary" disabled={working} aria-pressed={!!mine} onClick={() => void send(mine ? { action:'stop' } : { action:'free', minutes })}>
        <ToolIcon id="time"/>{mine ? t('Ngừng chia sẻ', 'Stop sharing') : t('Đang rảnh', 'Free right now')}
      </button>
      {!mine && <select className="field" aria-label={t('Rảnh trong','Free for')} value={minutes} onChange={(e) => setMinutes(+e.target.value)}>
        {[30,60,120,180].map((n) => <option key={n} value={n}>{n === 30 ? t('30 phút','30 min') : (n / 60) + t(' giờ',' h')}</option>)}
      </select>}
    </div>
    <p className="tool-note wrap-anywhere" role="status">{present.length ? present.map((m) => {
      const name = group.members.find((person) => person.id === m.id)?.name ?? t('Thành viên','Member')
      return name + t(' đến ', ' until ') + new Date(m.free_until!).toLocaleTimeString(locale,{ hour:'2-digit',minute:'2-digit', hour12:false })
    }).join(' · ') : t('Chỉ thành viên nhóm thấy khi bạn chia sẻ.', 'Only group members see when you share.')}</p>
  </div>
}

function useIdeaPlan({ group, onPlan }: ToolProps) {
  return (title: string, location = '', map?: string | null) => {
    const slot = suggestSlots(group.availability, 60, new Date(), group.events)[0]
    onPlan({ title, location, map_link: map ?? null, ...(slot ?? { date: shiftedDate(formatDate(new Date()), 1), start_time: '18:00' }) })
  }
}

function Decisions(props: ToolProps & { kind: 'match' | 'poll' }) {
  const { kind, board, send, working, me } = props
  const { t } = useLanguage()
  const plan = useIdeaPlan(props)
  const active = !props.group.group.archived_at
  const match = kind === 'match'
  const items = board.items.filter((i) => i.kind === kind)
  const [creating, setCreating] = useState(!items.length)
  const [title, setTitle] = useState(match ? t('Cuối tuần làm gì?', 'What should we do this weekend?') : '')
  const [text, setText] = useState(match ? t('Cà phê\nDã ngoại\nXem phim\nChơi board game','Coffee\nPicnic\nCinema\nBoard games') : '')
  const options = text.split('\n').map((v) => v.trim()).filter(Boolean)
  const valid = options.length >= 2 && options.length <= 10 && options.every((v) => v.length <= 80) &&
    new Set(options.map((v) => v.toLowerCase())).size === options.length
  const places = board.items.filter((i) => i.kind === 'place' && !i.done_at)
  const [editing, setEditing] = useState('')
  return <>
    {match && <p className="tool-note">{t('Mỗi người chọn riêng. Khi có từ hai người trả lời, bạn chỉ thấy các lựa chọn mà tất cả người đã trả lời đều thích.', 'Choose privately. After two or more people respond, you’ll see only what everyone who voted likes.')}</p>}
    {active && (creating ? <form className="panel tool-section tool-stack" onSubmit={async (e) => {
      e.preventDefault()
      if (valid && title.trim() && await send({ action:'add',kind,title,options })) {
        setCreating(false); setTitle(''); setText('')
      }
    }}>
      <label>{t('Câu hỏi','Question')}<input className="field" value={title} maxLength={120} required onChange={(e) => setTitle(e.target.value)} placeholder={t('Đi đâu tối nay?', 'Where should we go tonight?')}/></label>
      <label>{t('Lựa chọn, mỗi dòng một ý','Choices, one per line')}
        <textarea className="field py-2" rows={4} maxLength={820} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Thứ sáu\nThứ bảy', 'Friday\nSaturday')}/>
      </label>
      <p className="tool-note">{t('Từ 2 đến 10 lựa chọn khác nhau, tối đa 80 ký tự mỗi dòng.', 'Enter 2–10 different choices, up to 80 characters each.')}</p>
      {places.length >= 2 && <button className="tool-link" type="button" onClick={() => setText(places.slice(0,10).map((p) => p.title).join('\n'))}>{t('Dùng danh sách nơi muốn đến','Use places wishlist')}</button>}
      <div className="tool-row">
        <button className="button button-primary" disabled={working || !title.trim() || !valid}>{match ? t('Bắt đầu chọn','Start match') : t('Tạo bình chọn','Create poll')}</button>
        {items.length>0 && <button className="button" type="button" onClick={() => setCreating(false)}>{t('Hủy','Cancel')}</button>}
      </div>
    </form> : <button className="button justify-self-start" onClick={() => setCreating(true)}>{match ? t('Vòng mới','New match') : t('Bình chọn mới','New poll')}</button>)}
    {!items.length && !active && <p className="tool-note">{t('Chưa có lựa chọn nào.', 'No decisions yet.')}</p>}
    {items.map((item) => {
      const choices = item.details.options ?? []
      const open = active && !item.done_at
      const best = Math.max(...item.counts)
      const results = choices.filter((_, i) => item.counts[i] > 0 && item.counts[i] === best)
      return <article className="panel tool-section tool-stack" key={item.id}>
        <header className="tool-row between">
          <h3 className="section-title">{item.title}</h3>
          <span className="tool-pill">{item.voters} {t('đã chọn','voted')}{item.done_at && t(' · Đã đóng',' · Closed')}</span>
        </header>
        {match ? open && (!item.mine || editing === item.id)
          ? <SwipeMatch item={item} working={working} submit={async (choices) => {
            if (await send({action:'vote',id:item.id,choices})) setEditing('')
          }}/>
          : <>
            <p role="status">{!item.mine ? t('Bạn chưa tham gia vòng này.', 'You did not join this round.') : item.voters < 2
              ? t('Đã lưu. Cần thêm một người chọn.', 'Saved. Waiting for a second vote.')
              : results.length ? t('Cả nhóm đều thích', 'Everyone picked') : t('Chưa có lựa chọn chung.', 'No shared favorites yet.')}</p>
            {open && <button className="tool-link" onClick={() => setEditing(item.id)}>{t('Chọn lại','Vote again')}</button>}
          </>
          : <div className="tool-stack">{choices.map((option,i) => (
            <button key={i} className="tool-choice" aria-pressed={item.mine?.includes(i) ?? false} disabled={!open || working}
              onClick={() => void send({action:'vote',id:item.id,choices:[i]})}>
              <span>{option}</span><span className="tabular-nums">{item.counts[i]}</span>
            </button>
          ))}</div>}
        {results.map((name) => {
          const place = places.find((p) => p.title === name)
          return <div key={name} className="tool-row between">
            <strong className="text-[var(--accent)]">{name}</strong>
            {active && <button className="button" onClick={() => plan(name,place?.title,place?.details.map)}>{t('Lên lịch','Plan event')}</button>}
          </div>
        })}
        {active && item.owner_id===me && <div className="tool-row between">
          <button className="tool-link" disabled={working} onClick={() => void send({action:'done',id:item.id,done:!item.done_at})}>
            {item.done_at ? t('Mở lại','Reopen') : t('Đóng bình chọn','Close voting')}
          </button>
          <RemoveItem {...props} item={item}/>
        </div>}
      </article>
    })}
  </>
}

function SwipeMatch({ item, working, submit }: { item: BoardItem; working: boolean; submit: (choices:number[]) => Promise<void> }) {
  const { t } = useLanguage()
  const [answers, setAnswers] = useState<boolean[]>([])
  const origin = useRef(0)
  const [dx, setDx] = useState(0)
  const options = item.details.options ?? []
  const choices = answers.flatMap((yes,i) => yes ? [i] : [])
  const pick = (yes:boolean) => setAnswers((prev) => prev.length < options.length ? [...prev,yes] : prev)
  return <div className="tool-stack">
    {answers.length < options.length ? <>
      <div className="tool-match" onPointerDown={(e) => {
        origin.current = e.clientX
        e.currentTarget.setPointerCapture(e.pointerId)
      }} onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) setDx(e.clientX-origin.current)
      }} onPointerCancel={() => setDx(0)} onPointerUp={(e) => {
        const diff = e.clientX - origin.current
        if (Math.abs(diff)>48) pick(diff>0)
        setDx(0)
      }}>
        <span className="text-sm tabular-nums">{answers.length+1} / {options.length}</span>
        <h4 className="motion-safe:translate-x-[var(--shift)]" style={{'--shift':Math.max(-20,Math.min(20,dx/3))+'px'} as React.CSSProperties} aria-live="polite">{options[answers.length]}</h4>
        <p className="text-sm">{dx < -48 ? t('Bỏ qua','Pass') : dx > 48 ? t('Thích','Like') : t('Vuốt trái để bỏ qua, phải để thích','Swipe left to pass, right to like')}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <button className="button" onClick={() => pick(false)}><span aria-hidden="true">×</span> {t('Bỏ qua','Pass')}</button>
        <button className="button button-primary" onClick={() => pick(true)}><ToolIcon id="match"/>{t('Thích','Like')}</button>
      </div>
    </> : <>
      <p>{choices.length ? choices.map((i) => options[i]).join(' · ') : t('Không thích lựa chọn nào.', 'No favorites this round.')}</p>
      <button className="button button-primary" disabled={working} onClick={() => void submit(choices)}>{t('Lưu lựa chọn','Save picks')}</button>
    </>}
    {answers.length>0 && <button className="tool-link" disabled={working} onClick={() => setAnswers(answers.slice(0,-1))}>{t('Quay lại một bước','Undo last pick')}</button>}
  </div>
}

function Budget({ value, set, cap=false }: { value:number; set:(v:number) => void; cap?:boolean }) {
  const { t } = useLanguage()
  return <label>{cap ? t('Ngân sách tối đa', 'Maximum budget') : t('Mức chi', 'Cost')}
    <select className="field" value={value} onChange={(e) => set(+e.target.value)}>
      {[t('Miễn phí', 'Free'), t('Tiết kiệm','Low cost'), cap ? t('Không giới hạn','Any budget') : t('Cao hơn','Higher cost')].map((name,i) =>
        <option value={i} key={i}>{name}</option>)}
    </select>
  </label>
}

function Lists(props: ToolProps & { kind: 'place' | 'goal' }) {
  const { t } = useLanguage()
  const plan = useIdeaPlan(props)
  const { board, kind, send, working, group } = props
  const items = board.items.filter((i) => i.kind===kind)
  const places = kind === 'place'
  const active = !group.group.archived_at
  const [title, setTitle] = useState('')
  const [map, setMap] = useState('')
  const [cost, setCost] = useState(1)
  const clean = mapUrl(map.trim())
  const invalid = !!map.trim() && !clean
  const done = items.filter((i) => !!i.done_at).length
  return <>
    {active && <form className="panel tool-section tool-stack" onSubmit={async (e) => {
      e.preventDefault()
      if (!invalid && title.trim() && await send({ action:'add',kind,title:title.trim(),cost,map:clean })) {
        setTitle(''); setMap(''); setCost(1)
      }
    }}>
      <label>{places ? t('Tên địa điểm', 'Place name') : t('Điều muốn làm', 'Group goal')}
        <input className="field" required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)}
          placeholder={places ? t('Quán cà phê Mơ','Mơ Coffee') : t('Cắm trại bên hồ','Camp by the lake')}/>
      </label>
      {places && <div className="tool-columns">
        <label>{t('Bản đồ (không bắt buộc)','Map link (optional)')}
          <input type="url" className="field" placeholder="https://" maxLength={1024} value={map} onChange={(e) => setMap(e.target.value)} aria-invalid={invalid}/>
        </label>
        <Budget value={cost} set={setCost}/>
      </div>}
      {invalid && <p className="text-[var(--busy)]" role="alert">{t('Dùng liên kết HTTP hoặc HTTPS hợp lệ.','Use a valid HTTP or HTTPS link.')}</p>}
      <button className="button button-primary justify-self-start" disabled={working || invalid || !title.trim()}>
        {places ? t('Lưu địa điểm','Save place') : t('Thêm mục tiêu','Add goal')}
      </button>
    </form>}
    {items.length>0 && <div className="tool-stack">
      <p className="tool-note">{done}/{items.length} {places ? t('đã đến','visited') : t('đã hoàn thành','completed')}</p>
      <progress className="w-full h-2 accent-[var(--accent)]" aria-label={t('Tiến độ','Progress')} value={done} max={items.length}/>
    </div>}
    {items.map((item) => {
      const link = mapUrl(item.details.map ?? null)
      return <article className="panel tool-section" key={item.id}>
        <label className="tool-choice">
          <input type="checkbox" disabled={!active || working} checked={!!item.done_at} onChange={() => void send({action:'done', id:item.id, done:!item.done_at})}/>
          <strong className={item.done_at ? 'muted line-through' : ''}>{item.title}</strong>
        </label>
        <div className="tool-row between">
          {places && <span className="tool-note">{[t('Miễn phí','Free'),t('Tiết kiệm','Low cost'),t('Cao hơn','Higher cost')][item.details.cost ?? 1]}</span>}
          {link && <a className="tool-link" target="_blank" rel="noreferrer" href={link}>{t('Mở bản đồ','Open map')}</a>}
          {active && <button className="tool-link" onClick={() => plan(item.title,places ? item.title : '',link)}>{t('Lên lịch','Plan event')}</button>}
          <RemoveItem {...props} item={item}/>
        </div>
      </article>
    })}
  </>
}

function Surprise({ board, group, onPlan }: ToolProps) {
  const { t, locale } = useLanguage()
  const [budget, setBudget] = useState(1)
  const [index, setIndex] = useState(() => Math.floor(Math.random()*1000))
  const slots = useMemo(() => suggestSlots(group.availability,60,new Date(),group.events), [group.availability,group.events])
  const slot = slots[index % Math.max(1,slots.length)]
  const places = board.items.filter((i) => i.kind === 'place' && !i.done_at && (i.details.cost ?? 1)<=budget)
  const favorites = new Set(board.items.filter((i) => i.kind === 'match').flatMap((item) =>
    item.details.options?.filter((_,i) => item.counts[i]===1) ?? []))
  const liked = places.filter((i) => favorites.has(i.title))
  const pool = liked.length ? liked : places
  const place = pool[index % pool.length]
  const activities = [t('Đi dạo','Go for a walk'),t('Ngắm hoàng hôn','Watch the sunset'),t('Chơi bài','Play cards')]
  if (budget>0) activities.push(t('Uống cà phê','Grab coffee'),t('Ăn vặt','Grab a snack'))
  const title = place?.title ?? activities[index % activities.length]
  return <div className="panel tool-stack tool-section">
    <Budget value={budget} set={setBudget} cap/>
    <div className="tool-match">
      <ToolIcon id="surprise"/><h4>{title}</h4>
      {slot ? <p>{parseDate(slot.date).toLocaleDateString(locale,{dateStyle:'medium'})} · {slot.start_time}–{slot.end_time}<br/>{slot.count}/{group.members.length} {t('rảnh','free')}</p>
        : <p>{t('Chưa có giờ rảnh trong 30 ngày tới. Chọn giờ thủ công khi lên lịch.', 'No availability in the next 30 days. Pick a time when you plan.')}</p>}
    </div>
    <p className="tool-note">{liked.length ? t('Địa điểm cả nhóm thích trong mức chi đã chọn.', 'A shared favorite within your budget.') : place ?
      t('Từ danh sách nơi muốn đến.', 'From your group wishlist.') : t('Chưa có địa điểm phù hợp. Đây là một ý tưởng để bắt đầu.', 'No matching places yet. Here’s an activity to try.')}</p>
    <div className="tool-row between">
      {(pool.length !== 1 || slots.length > 1) && <button className="button" onClick={() => setIndex(index+1)}>{t('Gợi ý khác','Try another')}</button>}
      {!group.group.archived_at && <button className="button button-primary" onClick={() => onPlan({
        title,location:place?.title,map_link:place?.details.map, ...(slot ?? { date:shiftedDate(formatDate(new Date()),1), start_time:'18:00' }),
      })}>{t('Lên lịch','Plan event')}</button>}
    </div>
  </div>
}

function GroupPreferences({ board, me, group, send, working }: ToolProps) {
  const { t } = useLanguage()
  const [link,setLink] = useState('')
  const [copied,setCopied] = useState(false)
  const paid = ['pilot','plus'].includes(board.level)
  const archived = !!group.group.archived_at
  const themes: [BoardTheme,string,string][] = [
    ['plum',t('Mận','Plum'),'#684578'],['jade',t('Ngọc bích','Jade'),'#236b5c'],
    ['blue',t('Biển','Ocean'),'#255995'],['rose',t('Hoa hồng','Rose'),'#9d4666'],['clay',t('Đất nung','Clay'),'#954c2e'],
  ]
  return <>
    <section className="panel tool-section tool-stack">
      <h3 className="section-title">{t('Quyền riêng tư trong nhóm','Your privacy in this group')}</h3>
      <label className="tool-choice"><input type="checkbox" disabled={working} checked={board.private_schedule}
        onChange={(e) => void send({action:'privacy', private_schedule:e.target.checked})}/>
        {t('Chỉ cho thành viên xem giờ rảnh của tôi','Show my availability only to members')}</label>
      <label className="tool-choice"><input type="checkbox" disabled={working} checked={board.members.some((m) => m.id===me && m.recap)}
        onChange={(e) => void send({action:'privacy',recap:e.target.checked})}/>
        {t('Cho phép nêu tên tôi trong tổng kết của nhóm','Allow my name in the group recap')}</label>
      <p className="tool-note">{t('Người có liên kết vẫn có thể tham gia và xem nhóm. Ảnh, chi phí và bình chọn chỉ dành cho thành viên.', 'Anyone with an invite can still join. Only members can see photos, expenses and polls.')}</p>
    </section>
    <section className="panel tool-section tool-stack">
      <h3 className="section-title">{t('Màu chủ đạo của nhóm','Group accent')}</h3>
      <div className="tool-row">{themes.map(([key,label,color],i) =>
        <button key={key} aria-pressed={board.theme===key} className="button" disabled={working || archived || (i>1 && !paid)}
          onClick={() => void send({action:'theme',theme:key})}>
          <span aria-hidden="true" className="grid size-5 place-items-center rounded-full text-white" style={{ background:color }}>{board.theme===key ? '✓' : ''}</span>
          {label}
        </button>)}</div>
    </section>
    <section className="panel tool-section tool-stack">
      <h3 className="section-title">{t('Đồng bộ lịch','Calendar sync')}</h3>
      <p className="tool-note">{storage.isLocal ? t('Đồng bộ lịch cần kết nối Supabase.', 'Calendar subscriptions require Supabase.') :
        t('Dán địa chỉ riêng tư vào mục đăng ký lịch bằng URL. Người có địa chỉ này sẽ thấy tên, giờ và địa điểm các cuộc hẹn bạn chọn Sẽ đến. Ứng dụng lịch tự chọn lúc cập nhật.', 'Subscribe by URL in your calendar app. Anyone with this private URL sees titles, times and locations for events you mark Going. Your calendar app controls refresh timing.')}</p>
      {!storage.isLocal && paid && !archived && <button className="button" disabled={working} onClick={async () => {
        const result = await send({action:'subscribe'})
        if (typeof result==='string') { setLink(result); setCopied(false) }
      }}>{board.feed ? t('Thay liên kết cũ bằng liên kết mới','Replace existing calendar link') : t('Tạo liên kết riêng','Create private calendar link')}</button>}
      {link && board.feed && <>
        <input className="field" value={link} readOnly aria-label={t('Địa chỉ lịch','Calendar URL')} onFocus={(e) => e.target.select()}/>
        <button className="button" onClick={async () => {
          try { await navigator.clipboard.writeText(link); setCopied(true) } catch { setCopied(false) }
        }}>{copied ? t('Đã sao chép','Copied') : t('Sao chép địa chỉ lịch','Copy calendar URL')}</button>
      </>}
      {board.feed && <button className="tool-link text-[var(--busy)]" disabled={working} onClick={async () => {
        if (await send({ action:'revoke' })) setLink('')
      }}>{t('Hủy liên kết lịch','Revoke calendar link')}</button>}
    </section>
    <p className="tool-note">{board.level === 'pilot' ? t('Tất cả công cụ đều miễn phí trong giai đoạn thử nghiệm.', 'All tools are free during the pilot.') :
      t('Gói của nhóm','Group plan') + ' · ' + board.level}</p>
  </>
}
