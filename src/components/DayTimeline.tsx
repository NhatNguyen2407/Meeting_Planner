import { resolveMemberTimeline } from '../lib/freeCount'
import type { ResolvedStatus } from '../lib/freeCount'
import type { Availability, Member } from '../lib/storage'
import { formatTime, parseDate, parseTime } from '../lib/timeRanges'

const STATUS_LABELS: Record<ResolvedStatus, string> = {
  free: 'Rảnh',
  busy: 'Bận',
  unsure: 'Chưa chắc',
  unknown: 'Chưa điền',
}

const STATUS_COLORS: Record<ResolvedStatus, string> = {
  free: 'var(--free-soft)',
  busy: 'var(--busy-soft)',
  unsure: 'var(--unsure-soft)',
  unknown: 'var(--surface-soft)',
}

const STATUS_INK: Record<ResolvedStatus, string> = {
  free: 'var(--free)',
  busy: 'var(--busy)',
  unsure: 'var(--unsure)',
  unknown: 'var(--line)',
}

const daytime = { start_time: '06:00', end_time: '24:00' }
const firstMinute = 6 * 60
const totalMinutes = 18 * 60
const hours = [6, 9, 12, 15, 18, 21, 24]
const displayDate = new Intl.DateTimeFormat('vi-VN', {
  weekday: 'long', day: 'numeric', month: 'long',
})

interface DayTimelineProps {
  date: string
  members: Member[]
  availability: Availability[]
}

export default function DayTimeline({ date, members, availability }: DayTimelineProps) {
  const dayRows = availability.filter((row) => row.date === date)
  const filledIds = new Set(dayRows.map((row) => row.member_id))
  const missing = members.filter((member) => !filledIds.has(member.id))

  return (
    <section id="day-timeline" className="panel min-w-0 overflow-hidden" aria-labelledby="timeline-heading">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-[var(--line)] px-3.5 py-3.5 sm:px-5">
        <h2 id="timeline-heading" className="section-title">Lịch theo giờ</h2>
        <span className="muted text-sm first-letter:uppercase" aria-live="polite">{displayDate.format(parseDate(date))}</span>
      </header>

      <div className="min-w-0 overflow-x-auto focus-visible:-outline-offset-2" role="region" aria-label="Khung giờ từ 06:00 đến 24:00" tabIndex={0}>
        <div className="min-w-[32rem] divide-y divide-[var(--line)]">
          <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-center bg-[var(--surface-soft)] text-[0.6875rem] tabular-nums sm:grid-cols-[9rem_minmax(0,1fr)]">
            <span className="sticky left-0 z-10 border-r border-[var(--line)] bg-[var(--surface-soft)] px-3.5 py-2.5 font-semibold muted sm:px-5">Thành viên</span>
            <div className="relative mx-3.5 h-4 muted sm:mx-5" aria-hidden="true">
              {hours.map((hour, index) => (
                <span
                  key={hour}
                  className="absolute top-0 whitespace-nowrap"
                  style={{
                    left: `${((hour - 6) / 18) * 100}%`,
                    transform: `translateX(${index === 0 ? '0%' : index === hours.length - 1 ? '-100%' : '-50%'})`,
                  }}
                >
                  {formatTime(hour * 60)}
                </span>
              ))}
            </div>
          </div>
          {members.map((member) => {
            const segments = resolveMemberTimeline(dayRows, member.id, date, daytime)
            return (
              <div key={member.id} className="grid grid-cols-[7rem_minmax(0,1fr)] items-center sm:grid-cols-[9rem_minmax(0,1fr)]">
                <div className="sticky left-0 z-10 flex min-w-0 items-center gap-2 self-stretch border-r border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-sm font-medium sm:px-5">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: member.color }} aria-hidden="true" />
                  <span className="truncate" title={member.name}>{member.name}</span>
                </div>
                <div className="relative mx-3.5 my-2 min-h-6 overflow-hidden rounded-sm bg-[var(--surface-soft)] sm:mx-5">
                  <ul aria-label={`Khung giờ của ${member.name}`}>
                    {segments.map((segment) => {
                      const start = parseTime(segment.start_time)
                      const end = parseTime(segment.end_time)
                      const description = `${segment.start_time}–${segment.end_time} · ${STATUS_LABELS[segment.status]}`
                      return (
                        <li
                          key={segment.start_time}
                          className="absolute inset-y-0 border-b-2"
                          title={description}
                          style={{
                            left: `${((start - firstMinute) / totalMinutes) * 100}%`,
                            width: `${((end - start) / totalMinutes) * 100}%`,
                            backgroundColor: STATUS_COLORS[segment.status],
                            borderColor: STATUS_INK[segment.status],
                          }}
                        >
                          <span className="sr-only">{description}</span>
                        </li>
                      )
                    })}
                  </ul>
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      backgroundImage: 'linear-gradient(to right, var(--line) 1px, transparent 1px)',
                      backgroundSize: `${100 / 18}% 100%`,
                      opacity: 0.6,
                    }}
                    aria-hidden="true"
                  />
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <footer className="space-y-2 border-t border-[var(--line)] px-3.5 py-2.5 sm:px-5">
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs muted" role="group" aria-label="Chú thích trạng thái">
          {(Object.keys(STATUS_LABELS) as ResolvedStatus[]).map((status) => (
            <span key={status} className="flex items-center gap-1.5">
              <span
                className="size-2.5 rounded-xs border-b-2"
                style={{ backgroundColor: STATUS_COLORS[status], borderColor: STATUS_INK[status] }}
                aria-hidden="true"
              />
              {STATUS_LABELS[status]}
            </span>
          ))}
        </div>
        {missing.length > 0 && (
          <p className="break-words text-sm muted">
            <span className="font-medium text-[var(--ink)]">Chưa điền lịch</span> · {missing.map((member) => member.name).join(', ')}
          </p>
        )}
      </footer>
    </section>
  )
}
