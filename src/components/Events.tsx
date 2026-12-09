import { useState, type FormEvent } from 'react'
import type { EventInput, HangoutEvent, Member, RSVP } from '../lib/storage'
import { formatDate, formatTime, isValidRange, parseDate } from '../lib/timeRanges'

export interface EventPlan {
  date: string
  start_time: string
  end_time?: string | null
}

interface EventsProps {
  events: HangoutEvent[]
  members: Member[]
  rsvps: RSVP[]
  memberId: string
  plan?: EventPlan | null
  onPlanConsumed?: () => void
  onSave: (input: EventInput, eventId?: string) => Promise<unknown>
  onDelete: (eventId: string) => Promise<unknown>
  onRsvp: (eventId: string, response: RSVP['response']) => Promise<unknown>
}

const responses = [
  { value: 'going', label: 'Sẽ đến', color: 'var(--free)', background: 'var(--free-soft)' },
  { value: 'maybe', label: 'Có thể', color: 'var(--unsure)', background: 'var(--unsure-soft)' },
  { value: 'cant', label: 'Không thể', color: 'var(--busy)', background: 'var(--busy-soft)' },
] as const

const dateFormatter = new Intl.DateTimeFormat('vi-VN', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

function currentLocalTime() {
  const now = new Date()
  return {
    date: formatDate(now),
    time: formatTime(now.getHours() * 60 + now.getMinutes()),
  }
}

function newEvent(plan?: EventPlan): EventInput {
  return {
    title: '',
    date: plan?.date ?? currentLocalTime().date,
    start_time: plan?.start_time ?? '18:00',
    end_time: plan?.end_time ?? null,
    location: '',
    map_link: null,
    notes: '',
  }
}

function mapUrl(value: string | null) {
  if (!value) return null

  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}

interface EventFormProps {
  initial: EventInput
  isEditing: boolean
  onCancel: () => void
  onSubmit: (input: EventInput) => Promise<void>
}

function EventForm({ initial, isEditing, onCancel, onSubmit }: EventFormProps) {
  const [draft, setDraft] = useState(initial)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')

  function update<Field extends keyof EventInput>(field: Field, value: EventInput[Field]) {
    setDraft((previous) => ({ ...previous, [field]: value }))
    setError('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const title = draft.title.trim()
    const mapLink = draft.map_link?.trim() ?? ''
    const safeUrl = mapUrl(mapLink)

    if (!title) {
      setError('Nhập tên cuộc hẹn.')
      return
    }
    if (draft.end_time && !isValidRange({ start_time: draft.start_time, end_time: draft.end_time })) {
      setError('Giờ kết thúc phải sau giờ bắt đầu.')
      return
    }
    if (mapLink && !safeUrl) {
      setError('Liên kết bản đồ cần bắt đầu bằng https:// hoặc http://.')
      return
    }

    setIsSaving(true)
    setError('')
    try {
      const { date, start_time, end_time, location, notes } = draft
      await onSubmit({ title, date, start_time, end_time, location: location.trim(), map_link: safeUrl, notes: notes.trim() })
    } catch {
      setError('Chưa thể lưu cuộc hẹn. Vui lòng thử lại.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <section className="panel p-4 sm:p-6" aria-labelledby="event-form-title">
      <h3 id="event-form-title" className="section-title mb-5">
        {isEditing ? 'Chỉnh sửa cuộc hẹn' : 'Cuộc hẹn mới'}
      </h3>
      <form className="grid gap-4" onSubmit={submit}>
        <label className="grid gap-1.5 text-sm font-semibold">
          Tên cuộc hẹn
          <input className="field w-full" value={draft.title} onChange={(event) => update('title', event.target.value)} placeholder="Ví dụ Cà phê cuối tuần" required />
        </label>
        <label className="grid gap-1.5 text-sm font-semibold">
          Ngày
          <input className="field w-full min-w-0" type="date" min="0001-01-01" max="9999-12-31" value={draft.date} onChange={(event) => update('date', event.target.value)} required />
        </label>
        <div className="grid grid-cols-2 items-start gap-3 sm:gap-4">
          <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
            Giờ bắt đầu
            <input className="field w-full min-w-0" type="time" value={draft.start_time} onChange={(event) => update('start_time', event.target.value)} required />
          </label>
          <div className="grid min-w-0 gap-1.5">
            <label className="grid gap-1.5 text-sm font-semibold">
              Giờ kết thúc
              {draft.end_time === '24:00' ? (
                <input className="field w-full min-w-0" value="24:00" readOnly />
              ) : (
                <input className="field w-full min-w-0" type="time" value={draft.end_time ?? ''} onChange={(event) => update('end_time', event.target.value || null)} />
              )}
            </label>
            <button type="button" className="min-h-11 justify-self-start rounded-lg px-2 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]" onClick={() => update('end_time', draft.end_time === '24:00' ? null : '24:00')}>
              {draft.end_time === '24:00' ? 'Bỏ giờ 24:00' : 'Kết thúc lúc 24:00'}
            </button>
          </div>
        </div>
        <label className="grid gap-1.5 text-sm font-semibold">
          Địa điểm
          <input className="field w-full" value={draft.location} onChange={(event) => update('location', event.target.value)} />
        </label>
        <label className="grid gap-1.5 text-sm font-semibold">
          Liên kết bản đồ
          <input className="field w-full" type="url" value={draft.map_link ?? ''} onChange={(event) => update('map_link', event.target.value || null)} placeholder="https://" />
        </label>
        <label className="grid gap-1.5 text-sm font-semibold">
          Ghi chú
          <textarea className="field w-full py-3" rows={3} value={draft.notes} onChange={(event) => update('notes', event.target.value)} />
        </label>
        {error && <p role="alert" className="text-sm text-[var(--busy)]">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button className="button" type="button" onClick={onCancel} disabled={isSaving}>Hủy</button>
          <button className="button button-primary" type="submit" disabled={isSaving}>
            {isSaving ? 'Đang lưu…' : 'Lưu cuộc hẹn'}
          </button>
        </div>
      </form>
    </section>
  )
}

interface EventCardProps {
  event: HangoutEvent
  members: Member[]
  rsvps: RSVP[]
  memberId: string
  managementDisabled: boolean
  onEdit: (event: HangoutEvent) => void
  onDelete: EventsProps['onDelete']
  onRsvp: EventsProps['onRsvp']
}

function EventCard({ event, members, rsvps, memberId, managementDisabled, onEdit, onDelete, onRsvp }: EventCardProps) {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [isWorking, setIsWorking] = useState(false)
  const [error, setError] = useState('')
  const eventDate = parseDate(event.date)
  const validDate = !Number.isNaN(eventDate.getTime())
  const dateLabel = validDate ? dateFormatter.format(eventDate) : event.date
  const mapLink = mapUrl(event.map_link)
  const eventResponses = rsvps.filter((rsvp) => rsvp.event_id === event.id)
  const myResponse = eventResponses.find((rsvp) => rsvp.member_id === memberId)?.response

  async function perform(action: () => Promise<unknown>, failureMessage: string) {
    setError('')
    setIsWorking(true)
    try {
      await action()
    } catch {
      setError(failureMessage)
    } finally {
      setIsWorking(false)
    }
  }

  return (
    <article className="panel p-4 sm:p-5">
      <div className="flex items-start gap-3 sm:gap-4">
        {validDate && (
          <div className="flex h-15 w-15 shrink-0 flex-col items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]" aria-hidden="true">
            <span className="text-[10px] font-bold tracking-wider">THG {eventDate.getMonth() + 1}</span>
            <span className="text-2xl leading-tight font-semibold tabular-nums">{eventDate.getDate()}</span>
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="mb-1 text-lg leading-tight font-semibold break-words sm:text-xl">{event.title}</h3>
          <p className="muted text-sm leading-relaxed"><span className="capitalize">{dateLabel}</span> · <span className="whitespace-nowrap tabular-nums">{event.start_time}{event.end_time && `–${event.end_time}`}</span></p>
          {event.location && <p className="mt-1 text-sm break-words">{event.location}</p>}
          {mapLink && <a className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--accent)] underline-offset-4 hover:underline" href={mapLink} target="_blank" rel="noopener noreferrer">Mở bản đồ <span aria-hidden="true">↗</span></a>}
          {event.notes && <p className="muted mt-2 text-sm leading-relaxed break-words whitespace-pre-wrap">{event.notes}</p>}
        </div>
      </div>

      <div className="mt-4 border-t border-[var(--line)] pt-4" role="group" aria-label="Xác nhận tham gia">
        <ul className="grid grid-cols-3 items-start gap-2 sm:gap-3">
          {responses.map(({ value, label, color, background }) => {
            const memberIds = new Set(eventResponses.filter((rsvp) => rsvp.response === value).map((rsvp) => rsvp.member_id))
            const names = members.filter((member) => memberIds.has(member.id)).map((member) => member.name)
            const selected = myResponse === value

            return (
              <li key={value} className="min-w-0">
                <button
                  type="button"
                  className="flex min-h-11 w-full flex-wrap items-center justify-center gap-x-1 gap-y-0.5 rounded-xl border px-1.5 py-1 text-xs leading-tight font-semibold transition-colors hover:bg-[var(--surface-soft)] disabled:opacity-60 sm:gap-x-2 sm:text-sm"
                  aria-pressed={selected}
                  style={{ background: selected ? background : undefined, borderColor: selected ? color : 'var(--line)', color: selected ? color : undefined }}
                  onClick={() => void perform(() => onRsvp(event.id, value), 'Chưa thể cập nhật phản hồi. Vui lòng thử lại.')}
                  disabled={isWorking}
                >
                  {label}
                  <span className="min-w-5 rounded-md px-1 text-center text-xs leading-5 font-semibold tabular-nums" style={{ background, color }}>{names.length}</span>
                </button>
                {names.length > 0 && <p className="muted mt-2 px-1 text-xs leading-relaxed break-words">{names.join(', ')}</p>}
              </li>
            )
          })}
        </ul>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-end gap-x-1 text-sm">
        {confirmDelete ? (
          <>
            <p className="mr-auto py-2 text-[var(--busy)]">Xóa cuộc hẹn này?</p>
            <button type="button" className="button" disabled={isWorking} onClick={() => setConfirmDelete(false)}>Giữ lại</button>
            <button type="button" className="button text-[var(--busy)]" disabled={isWorking || managementDisabled} onClick={() => void perform(() => onDelete(event.id), 'Chưa thể xóa cuộc hẹn. Vui lòng thử lại.')}>Xác nhận xóa</button>
          </>
        ) : (
          <>
            <button type="button" className="min-h-11 rounded-lg px-3 font-semibold text-[var(--accent)] enabled:hover:bg-[var(--accent-soft)] disabled:opacity-50" disabled={isWorking || managementDisabled} onClick={() => onEdit(event)}>Chỉnh sửa</button>
            <button type="button" className="min-h-11 rounded-lg px-3 font-semibold text-[var(--busy)] enabled:hover:bg-[var(--busy-soft)] disabled:opacity-50" disabled={isWorking || managementDisabled} onClick={() => setConfirmDelete(true)}>Xóa</button>
          </>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-[var(--busy)]">{error}</p>}
    </article>
  )
}

interface EventEditor {
  id?: string
  input: EventInput
}

export default function Events({ events, members, rsvps, memberId, plan, onPlanConsumed, onSave, onDelete, onRsvp }: EventsProps) {
  const [editor, setEditor] = useState<EventEditor | null>(null)
  const activeEditor: EventEditor | null = editor ?? (plan ? { input: newEvent(plan) } : null)
  const now = currentLocalTime()
  const sortedEvents = [...events].sort((left, right) => `${left.date} ${left.start_time}`.localeCompare(`${right.date} ${right.start_time}`))
  const upcomingEvents = sortedEvents.filter((event) => `${event.date} ${event.end_time ?? event.start_time}` >= `${now.date} ${now.time}`)
  const upcomingIds = new Set(upcomingEvents.map((event) => event.id))
  const pastEvents = sortedEvents.filter((event) => !upcomingIds.has(event.id)).reverse()

  function closeEditor() {
    setEditor(null)
    if (plan) onPlanConsumed?.()
  }

  function openEditor(next: EventEditor) {
    if (plan) onPlanConsumed?.()
    setEditor(next)
    document.getElementById('events-heading')?.scrollIntoView({ block: 'start' })
  }

  function renderCard(event: HangoutEvent) {
    return (
      <EventCard
        key={event.id}
        event={event}
        members={members}
        rsvps={rsvps}
        memberId={memberId}
        managementDisabled={Boolean(activeEditor)}
        onEdit={(current) => openEditor({ id: current.id, input: current })}
        onDelete={onDelete}
        onRsvp={onRsvp}
      />
    )
  }

  return (
    <section aria-labelledby="events-heading" className="grid gap-4 sm:gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="events-heading" className="section-title scroll-mt-6">Cuộc hẹn sắp tới</h2>
        {!activeEditor && <button type="button" className="button button-primary" onClick={() => openEditor({ input: newEvent() })}><span aria-hidden="true">+</span> Tạo cuộc hẹn</button>}
      </header>

      {activeEditor && (
        <EventForm
          key={activeEditor.id ?? (plan ? `${plan.date}-${plan.start_time}` : 'new')}
          initial={activeEditor.input}
          isEditing={Boolean(activeEditor.id)}
          onCancel={closeEditor}
          onSubmit={async (input) => {
            await onSave(input, activeEditor.id)
            closeEditor()
          }}
        />
      )}

      {upcomingEvents.map(renderCard)}
      {upcomingEvents.length === 0 && !activeEditor && (
        <div className="panel grid min-h-32 place-items-center px-5 py-8 text-center">
          <p className="muted text-sm">Chưa có cuộc hẹn sắp tới.</p>
        </div>
      )}

      {pastEvents.length > 0 && (
        <details className="panel px-4 sm:px-5">
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Cuộc hẹn đã qua ({pastEvents.length})</summary>
          <div className="grid gap-3 pb-4">{pastEvents.map(renderCard)}</div>
        </details>
      )}
    </section>
  )
}
