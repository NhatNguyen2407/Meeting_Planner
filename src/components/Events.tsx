import { useRef, useState, type FormEvent } from 'react'
import { storage, type EventInput, type HangoutEvent, type Member, type RSVP } from '../lib/storage'
import { useLanguage } from '../lib/theme'
import { formatDate, formatTime, isValidRange, nextStopStart, parseDate } from '../lib/timeRanges'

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
  linkedEventId: string | null
  onShowAgenda: () => void
  joining: boolean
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
  map: { vi: 'Nhập liên kết bản đồ http:// hoặc https:// hợp lệ.', en: 'Enter a valid http:// or https:// map link.' },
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
  if (!value || !/^https?:\/\/[^\s/\\]+/i.test(value) || /[\s\\]/.test(value)) return null

  try {
    const url = new URL(value)
    return url.username || url.password ? null : url.href
  } catch {
    return null
  }
}

type GroupPlace = Pick<EventInput, 'location' | 'map_link'>

function groupPlaces(sorted: HangoutEvent[], editingId: string | undefined, now: string) {
  const visited = sorted.filter((event) => `${event.date} ${event.start_time}` <= now)
  const places = new Map<string, GroupPlace>()
  for (const event of [...visited.reverse(), ...sorted.slice(visited.length)]) {
    const location = event.location.trim()
    const key = location.normalize().toLowerCase().replace(/\s+/g, ' ')
    if (event.id === editingId || !key || places.has(key)) continue
    places.set(key, { location, map_link: mapUrl(event.map_link?.trim() ?? null) })
    if (places.size === 5) break
  }
  return [...places.values()]
}

function dateLabel(value: string, locale: string) {
  const date = parseDate(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(locale, { dateStyle: 'full' })
}

function timeLabel(event: HangoutEvent) {
  return event.start_time + (event.end_time ? `–${event.end_time}` : '')
}

interface EventFormProps {
  initial: EventInput
  isEditing: boolean
  places: GroupPlace[]
  onCancel: () => void
  onSubmit: (input: EventInput) => Promise<void>
}

function EventForm({ initial, isEditing, places, onCancel, onSubmit }: EventFormProps) {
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
        {places.length > 0 && (
          <label className="grid min-w-0 gap-1 text-sm font-medium">
            {t('Địa điểm của nhóm', 'Places from this group')}
            <select className="field w-full" value="" disabled={isSaving} onChange={(event) => {
              const place = places[Number(event.currentTarget.value)]
              if (!place) return
              setDraft((previous) => ({ ...previous, ...place }))
              setError(null)
            }}>
              <option disabled value="">{t('Dùng lại địa điểm và bản đồ', 'Reuse a location and map')}</option>
              {places.map((place, index) => <option key={place.location} value={index}>{place.location}</option>)}
            </select>
          </label>
        )}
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
        <div className="grid gap-1">
          <label className="text-sm font-medium" htmlFor="event-notes">{t('Ghi chú', 'Notes')}</label>
          <textarea className="field w-full py-3" id="event-notes" rows={3} value={draft.notes} onChange={(event) => update('notes', event.target.value)} />
        </div>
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

function ShareEvent({ event }: { event: HangoutEvent }) {
  const { t, locale } = useLanguage()
  const dialog = useRef<HTMLDialogElement>(null)
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual' | 'failed'>('idle')
  const url = `${window.location.origin}/g/${encodeURIComponent(event.group_id)}?event=${encodeURIComponent(event.id)}`
  const text = [event.title, `${dateLabel(event.date, locale)} · ${timeLabel(event)}`, event.location].filter(Boolean).join('\n')

  async function share() {
    try {
      await navigator.share({ title: event.title, text, url })
      dialog.current?.close()
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setStatus('failed')
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url)
      setStatus('copied')
    } catch {
      setStatus('manual')
    }
  }

  return (
    <>
      <button type="button" aria-label={t(`Chia sẻ ${event.title}`, `Share ${event.title}`)} title={t('Chia sẻ cuộc hẹn', 'Share event')}
        className="grid size-11 shrink-0 place-items-center rounded-xl text-[var(--accent)] hover:bg-[var(--accent-soft)]"
        onClick={() => dialog.current?.showModal()}>
        <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="m8.6 10.6 6.8-4.1m-6.8 6.9 6.8 4.1"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/>
        </svg>
      </button>
      <dialog ref={dialog} className="panel m-auto w-[min(26rem,calc(100%-2rem))] p-5 text-[var(--ink)] backdrop:bg-black/40"
        aria-labelledby={`share-${event.id}`} onClose={() => setStatus('idle')}>
        <h4 className="section-title" id={`share-${event.id}`}>{t('Chia sẻ cuộc hẹn', 'Share event')}</h4>
        <p className="mt-3 text-sm font-medium wrap-anywhere whitespace-pre-line">{text}</p>
        <p className="muted my-4 text-sm">
          {storage.isLocal
            ? t('Liên kết này chỉ mở được trong trình duyệt đang lưu nhóm.', 'This link only works in the browser where this group is saved.')
            : t('Ai có liên kết này cũng có thể xem cả nhóm và tham gia khi nhóm đang hoạt động.', 'Anyone with this link can see the whole group and join while it’s active.')}
        </p>
        {status === 'manual' && (
          <label className="mb-3 grid gap-1 text-sm font-semibold">
            {t('Sao chép liên kết này', 'Copy this link')}
            <input className="field w-full" readOnly value={url} autoFocus onFocus={(e) => e.currentTarget.select()} />
          </label>
        )}
        {status === 'failed' && <p className="mb-3 text-sm text-[var(--busy)]" role="alert">{t('Không thể chia sẻ. Hãy thử sao chép liên kết.', 'Could not share. Try copying the link.')}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="button" onClick={() => dialog.current?.close()}>{t('Đóng', 'Close')}</button>
          <button type="button" className="button" onClick={() => void copyLink()} aria-live="polite">
            {status === 'copied' ? t('Đã sao chép', 'Link copied') : t('Sao chép liên kết', 'Copy link')}
          </button>
          {typeof navigator.share === 'function' && <button className="button button-primary" type="button" onClick={() => void share()}>{t('Chia sẻ', 'Share')}</button>}
        </div>
      </dialog>
    </>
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
    <article aria-labelledby={`event-${event.id}`} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 px-3 py-3 sm:grid-cols-[8.5rem_minmax(0,1fr)_auto] sm:px-5 sm:py-4">
      <p className="flex min-h-11 flex-wrap items-center gap-x-1.5 text-sm font-semibold text-[var(--accent)] tabular-nums">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
        <span>{timeLabel(event)}</span>
      </p>
      <div className="col-span-full min-w-0 wrap-anywhere sm:col-[2/3] sm:row-start-1 sm:pt-2.5">
        <h4 id={`event-${event.id}`} className="text-base leading-tight font-semibold">{event.title}</h4>
        {mapLink ? (
          <a className="inline-flex min-h-11 max-w-full items-center gap-1.5 text-sm font-medium text-[var(--accent)] underline-offset-4 hover:underline" href={mapLink} target="_blank" rel="noopener noreferrer">
            <svg aria-hidden="true" className="shrink-0" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.4"/></svg>
            <span className="min-w-0">{event.location || t('Mở bản đồ', 'Open map')}</span>
            {event.location && <span className="sr-only">{t('Mở bản đồ', 'Open map')}</span>}
            <svg aria-hidden="true" className="shrink-0" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 18 18 6M6 6h12v12"/></svg>
          </a>
        ) : event.location && <p className="mt-1 text-sm">{event.location}</p>}
        {event.notes && <p className="muted mt-1 text-sm leading-relaxed whitespace-pre-wrap">{event.notes}</p>}
      </div>
      <div className="col-start-2 row-start-1 flex items-center justify-end sm:col-start-3">
        <ShareEvent event={event} />
        {!readOnly && !confirmDelete && (
          <>
            <button type="button" className="muted grid size-11 place-items-center rounded-xl hover:bg-[var(--surface-soft)] disabled:opacity-50"
              title={t('Chỉnh sửa', 'Edit')} aria-label={t('Chỉnh sửa', 'Edit')} disabled={isWorking || managementDisabled} onClick={() => onEdit(event)}>
              <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m15 5 4 4M4 16 16.5 3.5a2.8 2.8 0 0 1 4 4L8 20l-5 1z"/></svg>
            </button>
            <button type="button" className="muted grid size-11 place-items-center rounded-xl hover:bg-[var(--busy-soft)] hover:text-[var(--busy)] disabled:opacity-50"
              title={t('Xóa', 'Delete')} aria-label={t('Xóa', 'Delete')} disabled={isWorking || managementDisabled} onClick={() => setConfirmDelete(true)}>
              <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M9 6V3h6v3M5 6l1 13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-13M10 10v7m4-7v7"/></svg>
            </button>
          </>
        )}
      </div>
      {confirmDelete && !readOnly && (
        <div role="alert" className="col-span-full mt-3 flex flex-wrap items-center justify-end gap-2 text-sm">
          <p className="mr-auto text-[var(--busy)]">{t('Xóa cuộc hẹn này?', 'Delete this event?')}</p>
          <button type="button" className="button" disabled={isWorking} onClick={() => setConfirmDelete(false)}>{t('Giữ lại', 'Keep event')}</button>
          <button type="button" className="button text-[var(--busy)]" disabled={isWorking || managementDisabled} onClick={() => void perform(() => onDelete(event.id), 'delete')}>{t('Xác nhận xóa', 'Confirm deletion')}</button>
        </div>
      )}

      <div className="col-span-full mt-3 sm:col-[2/4]" role="group" aria-label={readOnly ? t('Phản hồi tham gia', 'RSVP responses') : t('Xác nhận tham gia', 'RSVP')}>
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
                    className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-1 gap-y-0.5 rounded-lg border border-[var(--control-line)] px-2 py-1 text-left text-xs leading-tight font-medium transition-colors enabled:hover:bg-[var(--surface-soft)] disabled:opacity-60 sm:px-2.5 sm:text-sm"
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
      {error && !readOnly && <p role="alert" className="col-span-full text-sm text-[var(--busy)]">{t(cardErrors[error].vi, cardErrors[error].en)}</p>}
    </article>
  )
}

interface EventEditor {
  id?: string
  input: EventInput
}

export default function Events({ events, members, rsvps, memberId, readOnly = false, linkedEventId, onShowAgenda, joining, plan, onPlanConsumed, onSave, onDelete, onRsvp }: EventsProps) {
  const { locale, t } = useLanguage()
  const [editor, setEditor] = useState<EventEditor | null>(null)
  const activeEditor: EventEditor | null = readOnly ? null : editor ?? (plan ? { input: newEvent(plan) } : null)
  const { date, time } = currentLocalTime()
  const now = `${date} ${time}`
  const shared = linkedEventId ? events.find((event) => event.id === linkedEventId) : null
  const sorted = [...events].sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time) || a.id.localeCompare(b.id))
  const upcoming = new Map<string, HangoutEvent[]>()
  const past = new Map<string, HangoutEvent[]>()
  let pastCount = 0
  for (const event of sorted) {
    const days = `${event.date} ${event.end_time ?? event.start_time}` >= now ? upcoming : past
    if (days === past) pastCount++
    const day = days.get(event.date)
    if (day) day.push(event)
    else days.set(event.date, [event])
  }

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

  function renderDay(day: HangoutEvent[], allowNext = false) {
    const date = day[0].date
    const next = allowNext && !readOnly && !activeEditor ? nextStopStart(day) : null
    return (
      <section className="min-w-0" key={date}>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <svg aria-hidden="true" className="shrink-0 text-[var(--accent)]" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="3.5" y="5.5" width="17" height="15" rx="3"/><path d="M8 3v5m8-5v5M3.5 10h17"/></svg>
          <time dateTime={date} className="first-letter:uppercase">{dateLabel(date, locale)}</time>
          <span aria-hidden="true" className="h-px grow bg-[var(--line)]" />
        </h3>
        <div className="panel divide-y divide-[var(--line)]">
          {day.map(renderCard)}
          {next && (
            <button type="button"
              className="flex min-h-12 w-full items-center gap-1.5 rounded-b-xl px-3 text-left text-sm font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] sm:px-5"
              onClick={() => openEditor({ input: newEvent({ date, start_time: next }) })}>
              <span aria-hidden="true" className="text-lg">+</span>
              {t('Thêm điểm hẹn', 'Add next stop')} · {next}
            </button>
          )}
        </div>
      </section>
    )
  }

  if (joining && !shared) {
    return <p className="muted mb-4 text-sm" role="status">{t('Không tìm thấy cuộc hẹn được chia sẻ.', 'The shared event is unavailable.')}</p>
  }

  return (
    <section aria-labelledby="events-heading" className="mb-4 grid min-w-0 grid-cols-1 gap-4 sm:gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="events-heading" className="section-title scroll-mt-6">
          {shared ? t('Cuộc hẹn được chia sẻ', 'Shared event') : t('Lịch hẹn', 'Agenda')}
        </h2>
        {!readOnly && !activeEditor && !shared && <button type="button" className="button button-primary" onClick={() => openEditor({ input: newEvent() })}><span aria-hidden="true">+</span> {t('Tạo cuộc hẹn', 'Create event')}</button>}
      </header>
      {linkedEventId && !shared && <p className="muted text-sm" role="status">{t('Không tìm thấy cuộc hẹn được chia sẻ.', 'The shared event is unavailable.')}</p>}

      {activeEditor && (
        <EventForm
          key={activeEditor.id ?? (plan ? `${plan.date}-${plan.start_time}` : 'new')}
          initial={activeEditor.input}
          isEditing={Boolean(activeEditor.id)}
          places={groupPlaces(sorted, activeEditor.id, now)}
          onCancel={closeEditor}
          onSubmit={async (input) => {
            await onSave(input, activeEditor.id)
            closeEditor()
          }}
        />
      )}

      {shared ? (
        <>
          {renderDay([shared])}
          {joining ? (
            <p className="muted text-sm">{t('Tham gia nhóm để phản hồi cuộc hẹn này.', 'Join the group to RSVP to this event.')}</p>
          ) : (
            <button type="button" className="button justify-self-start" onClick={onShowAgenda}>{t('Xem tất cả cuộc hẹn', 'Show all events')}</button>
          )}
        </>
      ) : [...upcoming.values()].map((day) => renderDay(day, true))}
      {!shared && upcoming.size === 0 && !activeEditor && (
        <div className="panel px-4 py-5 sm:px-5">
          <p className="muted text-sm">{t('Chưa có cuộc hẹn sắp tới.', 'No upcoming events.')}</p>
        </div>
      )}

      {!shared && past.size > 0 && (
        <details>
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">{t(`Cuộc hẹn đã qua (${pastCount})`, `Past events (${pastCount})`)}</summary>
          <div className="grid grid-cols-1 gap-4">{[...past.values()].reverse().map((day) => renderDay(day))}</div>
        </details>
      )}
    </section>
  )
}
