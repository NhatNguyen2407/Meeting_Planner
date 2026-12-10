import { useState, type FormEvent } from 'react'
import type { EventInput, HangoutEvent, Member, RSVP } from '../lib/storage'
import { useLanguage } from '../lib/theme'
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
  readOnly?: boolean
  plan?: EventPlan | null
  onPlanConsumed?: () => void
  onSave: (input: EventInput, eventId?: string) => Promise<unknown>
  onDelete: (eventId: string) => Promise<unknown>
  onRsvp: (eventId: string, response: RSVP['response']) => Promise<unknown>
}

const responses = [
  { value: 'going', vi: 'Sẽ đến', en: 'Going', tone: 'free' },
  { value: 'maybe', vi: 'Có thể', en: 'Maybe', tone: 'unsure' },
  { value: 'cant', vi: 'Không thể', en: "Can't go", tone: 'busy' },
] as const

const formErrors = {
  title: { vi: 'Nhập tên cuộc hẹn.', en: 'Enter an event name.' },
  date: { vi: 'Chọn ngày hợp lệ.', en: 'Choose a valid date.' },
  start: { vi: 'Chọn giờ bắt đầu.', en: 'Choose a start time.' },
  end: { vi: 'Giờ kết thúc phải sau giờ bắt đầu.', en: 'The end time must be after the start time.' },
  map: { vi: 'Liên kết bản đồ cần bắt đầu bằng https:// hoặc http://.', en: 'The map link must start with https:// or http://.' },
  save: { vi: 'Chưa thể lưu cuộc hẹn. Vui lòng thử lại.', en: 'Could not save the event. Try again.' },
} as const

const cardErrors = {
  delete: { vi: 'Chưa thể xóa cuộc hẹn. Vui lòng thử lại.', en: 'Could not delete the event. Try again.' },
  rsvp: { vi: 'Chưa thể cập nhật phản hồi. Vui lòng thử lại.', en: 'Could not update your RSVP. Try again.' },
} as const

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
  const { t } = useLanguage()
  const [draft, setDraft] = useState(initial)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<keyof typeof formErrors | null>(null)

  function fieldError(field: keyof typeof formErrors) {
    return { 'aria-invalid': error === field || undefined, 'aria-describedby': error === field ? 'event-form-error' : undefined }
  }

  function update<Field extends keyof EventInput>(field: Field, value: EventInput[Field]) {
    setDraft((previous) => ({ ...previous, [field]: value }))
    setError(null)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const title = draft.title.trim()
    const mapLink = draft.map_link?.trim() ?? ''
    const safeUrl = mapUrl(mapLink)

    if (!title) {
      setError('title')
      return
    }
    if (draft.date < '0001-01-01' || Number.isNaN(parseDate(draft.date).getTime())) {
      setError('date')
      return
    }
    if (!isValidRange({ start_time: draft.start_time, end_time: '24:00' })) {
      setError('start')
      return
    }
    if (draft.end_time && !isValidRange({ start_time: draft.start_time, end_time: draft.end_time })) {
      setError('end')
      return
    }
    if (mapLink && !safeUrl) {
      setError('map')
      return
    }

    setIsSaving(true)
    setError(null)
    try {
      const { date, start_time, end_time, location, notes } = draft
      await onSubmit({ title, date, start_time, end_time, location: location.trim(), map_link: safeUrl, notes: notes.trim() })
    } catch {
      setError('save')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <section className="panel" aria-labelledby="event-form-title">
      <h3 id="event-form-title" className="border-b border-[var(--line)] px-4 py-3 text-base font-semibold sm:px-5">
        {isEditing ? t('Chỉnh sửa cuộc hẹn', 'Edit event') : t('Cuộc hẹn mới', 'New event')}
      </h3>
      <form className="grid gap-4 px-4 py-4 sm:px-5" noValidate onSubmit={submit}>
        <label className="grid gap-1 text-sm font-medium">
          {t('Tên cuộc hẹn', 'Event name')}
          <input className="field w-full" value={draft.title} onChange={(event) => update('title', event.target.value)} placeholder={t('Ví dụ Cà phê cuối tuần', 'e.g. Weekend coffee')} required {...fieldError('title')} />
        </label>
        <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)] sm:gap-4">
          <label className="col-span-2 grid min-w-0 gap-1 text-sm font-medium sm:col-span-1">
            {t('Ngày', 'Date')}
            <input className="field w-full min-w-0" type="date" min="0001-01-01" max="9999-12-31" value={draft.date} onChange={(event) => update('date', event.target.value)} required {...fieldError('date')} />
          </label>
          <label className="grid min-w-0 gap-1 text-sm font-medium">
            {t('Giờ bắt đầu', 'Start time')}
            <input className="field w-full min-w-0" type="time" value={draft.start_time} onChange={(event) => update('start_time', event.target.value)} required {...fieldError('start')} />
          </label>
          <div className="grid min-w-0 gap-1">
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              {t('Giờ kết thúc', 'End time')}
              {draft.end_time === '24:00' ? (
                <input className="field w-full min-w-0" value="24:00" readOnly {...fieldError('end')} />
              ) : (
                <input className="field w-full min-w-0" type="time" value={draft.end_time ?? ''} onChange={(event) => update('end_time', event.target.value || null)} {...fieldError('end')} />
              )}
            </label>
            <button type="button" className="min-h-11 justify-self-start rounded-lg px-1 text-left text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] sm:min-h-8" onClick={() => update('end_time', draft.end_time === '24:00' ? null : '24:00')}>
              {draft.end_time === '24:00' ? t('Bỏ giờ 24:00', 'Clear midnight') : t('Kết thúc lúc 24:00', 'End at midnight')}
            </button>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
          <label className="grid min-w-0 gap-1 text-sm font-medium">
            {t('Địa điểm', 'Location')}
            <input className="field w-full" value={draft.location} onChange={(event) => update('location', event.target.value)} />
          </label>
          <label className="grid min-w-0 gap-1 text-sm font-medium">
            {t('Liên kết bản đồ', 'Map link')}
            <input className="field w-full" type="url" value={draft.map_link ?? ''} onChange={(event) => update('map_link', event.target.value || null)} placeholder="https://" {...fieldError('map')} />
          </label>
        </div>
        <label className="grid gap-1 text-sm font-medium">
          {t('Ghi chú', 'Notes')}
          <textarea className="field w-full py-3" rows={3} value={draft.notes} onChange={(event) => update('notes', event.target.value)} />
        </label>
        {error && <p id="event-form-error" role="alert" className="text-sm text-[var(--busy)]">{t(formErrors[error].vi, formErrors[error].en)}</p>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--line)] pt-3">
          <button className="button" type="button" onClick={onCancel} disabled={isSaving}>{t('Hủy', 'Cancel')}</button>
          <button className="button button-primary" type="submit" disabled={isSaving}>
            {isSaving ? t('Đang lưu…', 'Saving…') : t('Lưu cuộc hẹn', 'Save event')}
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
  readOnly: boolean
  managementDisabled: boolean
  onEdit: (event: HangoutEvent) => void
  onDelete: EventsProps['onDelete']
  onRsvp: EventsProps['onRsvp']
}

function EventCard({ event, members, rsvps, memberId, readOnly, managementDisabled, onEdit, onDelete, onRsvp }: EventCardProps) {
  const { locale, t } = useLanguage()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [isWorking, setIsWorking] = useState(false)
  const [error, setError] = useState<keyof typeof cardErrors | null>(null)
  const eventDate = parseDate(event.date)
  const validDate = !Number.isNaN(eventDate.getTime())
  const dateLabel = validDate ? eventDate.toLocaleDateString(locale, { dateStyle: 'full' }) : event.date
  const weekdayLabel = validDate ? eventDate.toLocaleDateString(locale, { weekday: 'long' }) : event.date
  const showYear = validDate && eventDate.getFullYear() !== new Date().getFullYear()
  const mapLink = mapUrl(event.map_link)
  const eventResponses = rsvps.filter((rsvp) => rsvp.event_id === event.id)
  const myResponse = eventResponses.find((rsvp) => rsvp.member_id === memberId)?.response

  async function perform(action: () => Promise<unknown>, errorType: keyof typeof cardErrors) {
    setError(null)
    setIsWorking(true)
    try {
      await action()
    } catch {
      setError(errorType)
    } finally {
      setIsWorking(false)
    }
  }

  return (
    <article className="grid min-w-0 grid-cols-[3.25rem_minmax(0,1fr)] gap-x-3 gap-y-3 px-3 py-4 sm:grid-cols-[3.5rem_minmax(0,1fr)_auto] sm:gap-x-4 sm:px-4">
      {validDate && (
        <time dateTime={event.date} aria-label={dateLabel} className="col-start-1 row-start-1 grid content-start gap-0.5 self-start rounded-xl bg-[var(--accent-soft)] px-1 py-2 text-center tabular-nums">
          <span className="text-lg leading-none font-semibold text-[var(--accent)]">{eventDate.toLocaleDateString(locale, { day: 'numeric' })}</span>
          <span className="muted text-xs whitespace-nowrap capitalize">{eventDate.toLocaleDateString(locale, { month: 'short' })}</span>
          {showYear && <span className="muted text-xs">{eventDate.getFullYear()}</span>}
        </time>
      )}
      <div className={`col-start-2 row-start-1 min-w-0 ${readOnly ? 'sm:col-end-4' : ''}`}>
        <h3 className="mb-1 text-base leading-tight font-semibold break-words">{event.title}</h3>
        <p className="muted text-sm leading-relaxed">
          <span className="capitalize">{weekdayLabel}</span>
          <span aria-hidden="true"> · </span>
          <span className="whitespace-nowrap tabular-nums">{event.start_time}{event.end_time && `–${event.end_time}`}</span>
        </p>
        {event.location && <p className="mt-1 text-sm break-words">{event.location}</p>}
        {mapLink && <a className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-[var(--accent)] underline-offset-4 hover:underline sm:min-h-8" href={mapLink} target="_blank" rel="noopener noreferrer">{t('Mở bản đồ', 'Open map')} <span aria-hidden="true">↗</span></a>}
        {event.notes && <p className="muted mt-1 text-sm leading-relaxed break-words whitespace-pre-wrap">{event.notes}</p>}
      </div>

      {!readOnly && (
        <div className={`col-span-full flex flex-wrap items-start justify-end gap-2 text-sm ${confirmDelete ? 'sm:col-[2/4]' : 'sm:col-[3/4] sm:row-start-1'}`}>
          {confirmDelete ? (
            <>
              <p className="mr-auto self-center text-[var(--busy)]">{t('Xóa cuộc hẹn này?', 'Delete this event?')}</p>
              <button type="button" className="button sm:min-h-8" disabled={isWorking} onClick={() => setConfirmDelete(false)}>{t('Giữ lại', 'Keep event')}</button>
              <button type="button" className="button text-[var(--busy)] sm:min-h-8" disabled={isWorking || managementDisabled} onClick={() => void perform(() => onDelete(event.id), 'delete')}>{t('Xác nhận xóa', 'Confirm deletion')}</button>
            </>
          ) : (
            <>
              <button type="button" className="button sm:min-h-8" disabled={isWorking || managementDisabled} onClick={() => onEdit(event)}>{t('Chỉnh sửa', 'Edit')}</button>
              <button type="button" className="button text-[var(--busy)] sm:min-h-8" disabled={isWorking || managementDisabled} onClick={() => setConfirmDelete(true)}>{t('Xóa', 'Delete')}</button>
            </>
          )}
        </div>
      )}

      <div className="col-span-full border-t border-[var(--line)] pt-3 sm:col-[2/4]" role="group" aria-label={readOnly ? t('Phản hồi tham gia', 'RSVP responses') : t('Xác nhận tham gia', 'RSVP')}>
        <ul className="grid max-w-md grid-cols-3 items-start gap-2">
          {responses.map(({ value, vi, en, tone }) => {
            const memberIds = new Set(eventResponses.filter((rsvp) => rsvp.response === value).map((rsvp) => rsvp.member_id))
            const respondents = members.filter((member) => memberIds.has(member.id))
            const selected = myResponse === value
            const count = respondents.length.toLocaleString(locale)
            const label = t(vi, en)
            const responseLabel = t(`${label}, ${count} người`, `${label}, ${count} ${respondents.length === 1 ? 'person' : 'people'}`)
            const responseSummary = (
              <>
                <span aria-hidden="true">{label}</span>
                <span aria-hidden="true" className="text-xs font-semibold tabular-nums">{count}</span>
              </>
            )

            return (
              <li key={value} className="min-w-0">
                {readOnly ? (
                  <p className="flex min-h-9 flex-wrap items-center justify-between gap-1 rounded-lg bg-[var(--surface-soft)] px-2 py-1 text-xs font-medium sm:px-2.5 sm:text-sm">
                    <span className="sr-only">{responseLabel}</span>
                    {responseSummary}
                  </p>
                ) : (
                  <button
                    type="button"
                    className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-1 gap-y-0.5 rounded-lg border border-[var(--control-line)] px-2 py-1 text-left text-xs leading-tight font-medium transition-colors enabled:hover:bg-[var(--surface-soft)] disabled:opacity-60 sm:min-h-9 sm:px-2.5 sm:text-sm"
                    aria-label={responseLabel}
                    aria-pressed={selected}
                    style={selected ? { backgroundColor: `var(--${tone}-soft)`, borderColor: `var(--${tone})`, color: `var(--${tone})` } : undefined}
                    onClick={() => void perform(() => onRsvp(event.id, value), 'rsvp')}
                    disabled={isWorking}
                  >
                    {responseSummary}
                  </button>
                )}
                {respondents.length > 0 && (
                  <ul className="mt-1.5 space-y-1.5 px-1 text-xs leading-snug">
                    {respondents.map(({ id, name, username }) => (
                      <li key={id} className="min-w-0 break-words">
                        <span className="block">{name}</span>
                        {username && <span className="muted block break-all">{`@${username}`}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      </div>
      {error && !readOnly && <p role="alert" className="col-span-full text-sm text-[var(--busy)] sm:col-[2/4]">{t(cardErrors[error].vi, cardErrors[error].en)}</p>}
    </article>
  )
}

interface EventEditor {
  id?: string
  input: EventInput
}

export default function Events({ events, members, rsvps, memberId, readOnly = false, plan, onPlanConsumed, onSave, onDelete, onRsvp }: EventsProps) {
  const { locale, t } = useLanguage()
  const [editor, setEditor] = useState<EventEditor | null>(null)
  const activeEditor: EventEditor | null = readOnly ? null : editor ?? (plan ? { input: newEvent(plan) } : null)
  const now = currentLocalTime()
  const sortedEvents = [...events].sort((left, right) => `${left.date} ${left.start_time}`.localeCompare(`${right.date} ${right.start_time}`))
  const upcomingEvents = sortedEvents.filter((event) => `${event.date} ${event.end_time ?? event.start_time}` >= `${now.date} ${now.time}`)
  const upcomingIds = new Set(upcomingEvents.map((event) => event.id))
  const pastEvents = sortedEvents.filter((event) => !upcomingIds.has(event.id)).reverse()
  const pastCount = pastEvents.length.toLocaleString(locale)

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
        readOnly={readOnly}
        managementDisabled={Boolean(activeEditor)}
        onEdit={(current) => openEditor({ id: current.id, input: current })}
        onDelete={onDelete}
        onRsvp={onRsvp}
      />
    )
  }

  return (
    <section aria-labelledby="events-heading" className="grid gap-3 sm:gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="events-heading" className="section-title scroll-mt-6">{t('Cuộc hẹn sắp tới', 'Upcoming events')}</h2>
        {!readOnly && !activeEditor && <button type="button" className="button button-primary" onClick={() => openEditor({ input: newEvent() })}><span aria-hidden="true">+</span> {t('Tạo cuộc hẹn', 'Create event')}</button>}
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

      {upcomingEvents.length > 0 && <div className="panel divide-y divide-[var(--line)]">{upcomingEvents.map(renderCard)}</div>}
      {upcomingEvents.length === 0 && !activeEditor && (
        <div className="panel px-4 py-5 sm:px-5">
          <p className="muted text-sm">{t('Chưa có cuộc hẹn sắp tới.', 'No upcoming events.')}</p>
        </div>
      )}

      {pastEvents.length > 0 && (
        <details className="panel">
          <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-medium">{t(`Cuộc hẹn đã qua (${pastCount})`, `Past events (${pastCount})`)}</summary>
          <div className="divide-y divide-[var(--line)] border-t border-[var(--line)]">{pastEvents.map(renderCard)}</div>
        </details>
      )}
    </section>
  )
}
