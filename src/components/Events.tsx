import { useMemo, useRef, useState, type FormEvent } from 'react'
import { suggestSlots, type AvailabilityRow } from '../lib/freeCount'
import type { BoardItem, Currency, GroupData } from '../lib/storage'
import type { ToolProps } from './Overview'
import { storage, type EventInput, type HangoutEvent, type Member, type RSVP } from '../lib/storage'
import { useLanguage } from '../lib/theme'
import { bookedTimes, formatDate, formatTime, isValidRange, nextStopStart, parseDate, parseTime, recurrence, shiftedDate, type Repeat } from '../lib/timeRanges'

export interface EventPlan {
  title?: string
  location?: string
  map_link?: string | null
  date: string
  start_time: string
  end_time?: string | null
}

interface EventsProps {
  availability: AvailabilityRow[]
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
    title: plan?.title ?? '',
    date: plan?.date ?? currentLocalTime().date,
    start_time: plan?.start_time ?? '18:00',
    end_time: plan?.end_time ?? null,
    location: plan?.location ?? '',
    map_link: plan?.map_link ?? null,
    notes: '',
  }
}

export function mapUrl(value: string | null) {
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
  availability: AvailabilityRow[]
  events: HangoutEvent[]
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

function EventCard({ event, members, rsvps, memberId, readOnly, managementDisabled, onEdit, onDelete, onRsvp, availability, events }: EventCardProps) {
  const { locale, t } = useLanguage()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [isWorking, setIsWorking] = useState(false)
  const [error, setError] = useState<keyof typeof cardErrors | null>(null)
  const mapLink = mapUrl(event.map_link)
  const eventResponses = rsvps
  const myResponse = eventResponses.find((rsvp) => rsvp.member_id === memberId)?.response
  const declined = eventResponses.filter((rsvp) => rsvp.response === 'cant').length
  const {date: today, time} = currentLocalTime()
  const future = event.date > today || (event.date === today && event.start_time > time)
  const needsChange = !readOnly && future && declined >= Math.max(1, Math.min(2, Math.ceil(members.length / 2)))
  const options = useMemo(() => {
    if (!needsChange) return []
    const start = parseTime(event.start_time)
    return suggestSlots(availability, event.end_time ? parseTime(event.end_time) - start : 60, new Date(), events, start)
  }, [availability, event, events, needsChange, today, time])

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
      {needsChange && (
        <aside className="col-span-full mt-3 grid gap-2 rounded-xl bg-[var(--surface-soft)] p-3 text-sm sm:col-[2/4]">
          <strong>{t('Thử đổi giờ?', 'Rain check?')}</strong>
          {options.length ? <>
            <p className="muted">{t('Chọn giờ để xem lại trước khi lưu. Phản hồi hiện tại sẽ được giữ.', 'Review a new time before saving. Existing RSVPs will be kept.')}</p>
            {options.map(({ count, ...slot }) => (
              <button type="button" key={slot.date} className="button text-left" disabled={managementDisabled || isWorking} onClick={() => onEdit({ ...event, ...slot })}>
                {parseDate(slot.date).toLocaleDateString(locale, { day: 'numeric', month: 'short' })} · {slot.start_time}–{slot.end_time} · {count} {t('rảnh', 'free')}
              </button>
            ))}
          </> : <p className="muted">{t('Chưa có giờ thay thế trong 30 ngày tới.', 'No other available time in the next 30 days.')}</p>}
        </aside>
      )}
    </article>
  )
}

interface EventEditor {
  id?: string
  input: EventInput
}

export default function Events({ events, members, rsvps, availability, memberId, readOnly = false, linkedEventId, onShowAgenda, joining, plan, onPlanConsumed, onSave, onDelete, onRsvp }: EventsProps) {
  const { locale, t } = useLanguage()
  const [editor, setEditor] = useState<EventEditor | null>(null)
  const activeEditor: EventEditor | null = readOnly ? null : editor ?? (plan ? { input: newEvent(plan) } : null)
  const { date, time } = currentLocalTime()
  const now = `${date} ${time}`
  const shared = linkedEventId ? events.find((event) => event.id === linkedEventId) : null
  const responsesByEvent = useMemo(() => {
    const index = new Map<string, RSVP[]>()
    for (const reply of rsvps) {
      const replies = index.get(reply.event_id) ?? []
      replies.push(reply)
      index.set(reply.event_id, replies)
    }
    return index
  }, [rsvps])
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
        rsvps={responsesByEvent.get(event.id) ?? []}
        events={events}
        availability={availability}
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

export function RemoveItem({ item, me, send, working, group }: ToolProps & { item: BoardItem }) {
  const { t } = useLanguage()
  const [confirm, setConfirm] = useState(false)
  if (me !== item.owner_id || group.group.archived_at) return null
  return confirm ? <div className="tool-row" role="alert">
    <span className="text-sm">{t('Xóa khỏi nhóm?', 'Remove for everyone?')}</span>
    <button className="button" disabled={working} onClick={() => setConfirm(false)}>{t('Hủy','Cancel')}</button>
    <button className="button text-[var(--busy)]" disabled={working} onClick={() => void send({action:'remove',id:item.id})}>{t('Xác nhận xóa','Confirm removal')}</button>
  </div> : <button className="tool-link muted" onClick={() => setConfirm(true)}>{t('Xóa', 'Remove')}</button>
}

type Stop = EventInput & { id: string }
type Batch = { id: string; title: string; events: Stop[] }

export function Plans(props: ToolProps & { kind: 'trip' | 'series'; locked: boolean }) {
  const { kind, board, group, working, send, onAgenda, locked } = props
  const { t, locale } = useLanguage()
  const trip = kind==='trip'
  const [title,setTitle] = useState('')
  const [first,setFirst] = useState(() => shiftedDate(formatDate(new Date()),1))
  const [count,setCount] = useState(trip ? 2 : 4)
  const [perDay,setPerDay] = useState(2)
  const [every,setEvery] = useState<Repeat>('weekly')
  const [start,setStart] = useState('18:00')
  const [location,setLocation] = useState('')
  const [preview,setPreview] = useState<Batch | null>(null)
  const [warning,setWarning] = useState(false)
  const places = board.items.filter((item) => item.kind==='place' && !item.done_at)
  const today = formatDate(new Date())
  const active = !group.group.archived_at
  const existing = board.items.filter((item) => item.kind===kind)
  const selectedDate = (date:string) => parseDate(date).toLocaleDateString(locale,{weekday:'short',month:'short',day:'numeric',year:'numeric'})

  function generate() {
    const days = trip ? Array.from({length:count},(_,i) => shiftedDate(first,i)) : recurrence(first,every,count)
    if (days.length!==count || days.some((day) => day.length!==10)) return
    const suggestions = [t('Khám phá khu phố','Explore the neighborhood'),t('Nghỉ uống cà phê','Coffee break'),t('Ăn tối cùng nhau','Dinner together')]
    const events = days.flatMap((date,day) => Array.from({ length: trip ? perDay : 1 },(_,index) => {
      const place = trip ? places[day*perDay+index] : undefined
      const time = trip ? [600,840,1080][index] : parseTime(start)
      return {
        id:crypto.randomUUID(), title: trip ? place?.title ?? suggestions[index] : title.trim(),
        date, start_time:formatTime(time), end_time:formatTime(Math.min(1440,time+60)),
        location:trip ? place?.title ?? '' : location.trim(), map_link:mapUrl(place?.details.map ?? null), notes:'',
      }
    }))
    setWarning(false)
    setPreview({id:crypto.randomUUID(),title:title.trim(),events})
  }

  function edit(id:string, values: Partial<EventInput>) {
    setPreview((prev) => prev && { ...prev, events:prev.events.map((e) => e.id===id ? { ...e,...values } : e) })
  }
  const invalid = preview?.events.some((e) => !e.title.trim() || !e.end_time || !isValidRange({start_time:e.start_time,end_time:e.end_time}))
  const bookings = useMemo(() => bookedTimes(group.events), [group.events])
  const overlaps = preview?.events.some((event, index, events) => {
    const start = parseTime(event.start_time)
    const end = parseTime(event.end_time ?? '')
    return bookings.get(event.date)?.some((span) => start < span.to && end > span.from) ||
      events.slice(index + 1).some((other) => other.date === event.date && start < parseTime(other.end_time ?? '') && end > parseTime(other.start_time))
  })
  return <>
    {locked && <p className="tool-note">{t('Cần gói nâng cấp để tạo lịch mới. Lịch đã lưu vẫn xem được.', 'An upgrade is required for new plans. Saved plans remain available.')}</p>}
    {!locked && active && !preview && <form className="panel tool-section tool-stack" onSubmit={(e) => {e.preventDefault(); generate()}}>
      <label>{trip ? t('Tên chuyến đi','Trip name') : t('Tên cuộc hẹn','Event name')}
        <input className="field" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)}/>
      </label>
      <div className="tool-columns">
        <label>{t('Ngày bắt đầu','First date')}<input className="field" type="date" required min={today} max="9999-11-30" value={first} onChange={(e) => setFirst(e.target.value)}/></label>
        <label>{trip ? t('Số ngày','Days') : t('Số lần','Occurrences')}
          <select className="field" value={count} onChange={(e) => setCount(+e.target.value)}>
            {Array.from({length:trip?6:11},(_,i) => <option key={i} value={i+2}>{i+2}</option>)}
          </select>
        </label>
      </div>
      {trip ? <>
        <label>{t('Số điểm mỗi ngày','Stops per day')}<select className="field" value={perDay} onChange={(e) => setPerDay(+e.target.value)}>
          {[1,2,3].map((n) => <option key={n}>{n}</option>)}
        </select></label>
        <p className="tool-note">{t('Ưu tiên nơi chưa đến rồi thêm gợi ý. Bạn có thể sửa từng điểm trước khi lưu.', 'Your unvisited places come first, followed by suggested activities. Edit each stop before saving.')}</p>
      </> : <>
        <div className="tool-columns">
          <label>{t('Lặp lại','Repeat')}<select className="field" value={every} onChange={(e) => setEvery(e.target.value as Repeat)}>
            <option value="weekly">{t('Hằng tuần','Weekly')}</option>
            <option value="fortnightly">{t('Hai tuần một lần','Every two weeks')}</option>
            <option value="monthly">{t('Hằng tháng','Monthly')}</option>
          </select></label>
          <label>{t('Giờ bắt đầu','Start time')}<input type="time" className="field" required value={start} onChange={(e) => setStart(e.target.value)}/></label>
        </div>
        <label>{t('Địa điểm','Location')}<input className="field" maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)}/></label>
      </>}
      <button className="button button-primary" disabled={working || !title.trim()}>{trip ? t('Tạo lịch trình nháp','Generate itinerary') : t('Xem các ngày','Preview dates')}</button>
    </form>}
    {preview && active && <form className="tool-stack" onSubmit={async (e) => {
      e.preventDefault()
      if (overlaps && !warning) {setWarning(true);return}
      if (!invalid && await send({action:'add',kind,...preview})) onAgenda()
    }}>
      <h3 className="section-title">{preview.title}</h3>
      {preview.events.map((stop,i) => <section className="panel tool-section tool-stack" key={stop.id}>
        <div className="tool-row between"><strong>{selectedDate(stop.date)}</strong>
          {preview.events.length>2 && <button className="tool-link" type="button" disabled={working} onClick={() => setPreview({...preview,events:preview.events.filter((e) => e.id!==stop.id)})}>{t('Bỏ lần này','Skip this stop')}</button>}
        </div>
        <label>{t('Hoạt động','Activity')} {i+1}<input required className="field" value={stop.title} maxLength={120} onChange={(e) => edit(stop.id,{title:e.target.value})}/></label>
        <div className="tool-columns">
          <label>{t('Bắt đầu','Start')}<input className="field" type="time" required value={stop.start_time} onChange={(e) => {edit(stop.id,{start_time:e.target.value});setWarning(false)}}/></label>
          <label>{t('Kết thúc','Finish')}<input className="field" type={stop.end_time==='24:00'?'text':'time'} required value={stop.end_time ?? ''} onChange={(e) => {edit(stop.id,{end_time:e.target.value});setWarning(false)}}/></label>
        </div>
        {trip && <label>{t('Địa điểm','Location')}<input className="field" maxLength={200} value={stop.location} onChange={(e) => edit(stop.id,{location:e.target.value,map_link:null})}/></label>}
      </section>)}
      {invalid && <p role="alert" className="text-[var(--busy)]">{t('Kiểm tra tên và giờ kết thúc.','Check names and end times.')}</p>}
      {overlaps && <p role="alert" className="text-[var(--busy)]">{t('Có giờ trùng lịch. Sửa giờ hoặc xác nhận lưu lịch trùng.', 'Some times overlap. Adjust them or confirm the conflicting plan.')}</p>}
      <div className="tool-row between">
        <button type="button" disabled={working} className="button" onClick={() => setPreview(null)}>{t('Quay lại','Back')}</button>
        <button className="button button-primary" disabled={working || invalid}>{overlaps && warning ? t('Vẫn lưu','Save anyway') : t('Lưu vào lịch nhóm','Add to agenda')}</button>
      </div>
    </form>}
    {!preview && existing.map((item) => {
      const ids = new Set(item.details.event_ids ?? [])
      const stops = group.events.filter((e) => ids.has(e.id)).sort((a,b) => (a.date+a.start_time).localeCompare(b.date+b.start_time))
      return <details key={item.id} className="panel tool-section">
        <summary className="min-h-11 cursor-pointer font-semibold">{item.title} · {stops.length}</summary>
        {stops.map((e) => <p key={e.id} className="my-2 text-sm">{selectedDate(e.date)} · {e.start_time} · {e.title}</p>)}
        <button className="tool-link" onClick={onAgenda}>{t('Xem lịch hẹn','Open agenda')}</button>
      </details>
    })}
  </>
}

export function minorAmount(value: string, currency: Currency): number | null {
  const raw = value.trim().replace(',', '.')
  if (!(currency === 'VND' ? /^\d+$/ : /^\d+(?:\.\d{1,2})?$/).test(raw)) return null
  const [whole, cents=''] = raw.split('.')
  const amount = currency === 'VND' ? Number(whole) : Number(whole)*100+Number(cents.padEnd(2,'0'))
  return Number.isSafeInteger(amount) && amount>0 && amount<1e12 ? amount : null
}

export function settle(items: BoardItem[], currency: Currency) {
  const balances = new Map<string, number>()
  const adjust = (id:string, value:number) => balances.set(id,(balances.get(id) ?? 0)+value)
  for (const item of items) {
    const { people, amount } = item.details
    if (item.kind !== 'expense' || item.details.currency!==currency || !amount || !people?.length) continue
    adjust(item.owner_id,amount)
    const share = Math.floor(amount/people.length)
    ;[...people].sort().forEach((id,i) => adjust(id,-share-Number(i<amount%people.length)))
  }
  const payers = [...balances].filter(([,value]) => value<0).sort((a,b) => a[1]-b[1] || a[0].localeCompare(b[0]))
  const receivers = [...balances].filter(([,value]) => value>0).sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]))
  const payments: { from:string; to:string; amount:number }[] = []
  let n = 0
  for (const [from, balance] of payers) {
    let due = -balance
    while (due>0) {
      const [to,credit] = receivers[n]
      const amount = Math.min(due,credit)
      payments.push({from,to,amount})
      receivers[n][1]-=amount
      due-=amount
      if (credit===amount) n++
    }
  }
  return payments
}

function ExpenseForm({group, send, working}: ToolProps) {
  const { t, language } = useLanguage()
  const [currency,setCurrency] = useState<Currency>(language==='vi' ? 'VND' : 'USD')
  const [value,setValue] = useState('')
  const [title,setTitle] = useState('')
  const [people,setPeople] = useState(() => group.members.map((m) => m.id))
  const amount = minorAmount(value,currency)
  return <form className="panel tool-section tool-stack" onSubmit={async (e) => {
      e.preventDefault()
      if (amount && people.length && await send({action:'add',kind:'expense',title:title.trim(),amount,people,currency})) {
        setValue(''); setTitle('')
      }
    }}>
      <label>{t('Khoản tôi đã trả','What I paid for')}<input className="field" required value={title} maxLength={120} placeholder={t('Bữa tối','Dinner')} onChange={(e) => setTitle(e.target.value)}/></label>
      <div className="tool-columns">
        <label>{t('Tổng tiền','Total')}<input className="field" required inputMode={currency==='USD'?'decimal':'numeric'} placeholder={currency==='USD'?'24.50':'120000'} value={value} onChange={(e) => setValue(e.target.value)}/></label>
        <label>{t('Tiền tệ','Currency')}<select value={currency} className="field" onChange={(e) => {setCurrency(e.target.value as Currency);setValue('')}}><option>VND</option><option>USD</option></select></label>
      </div>
      {value && !amount && <p className="tool-note">{t('Nhập số tiền dương, không phân cách hàng nghìn.', 'Enter a positive amount without thousands separators.')}</p>}
      <fieldset>
        <legend className="text-sm font-semibold">{t('Chia đều cho','Split equally among')}</legend>
        <div className="tool-columns">{group.members.map((m) => <label className="tool-choice" key={m.id}>
          <input type="checkbox" checked={people.includes(m.id)} onChange={(e) => setPeople(e.target.checked ? [...people,m.id] : people.filter((id) => id!==m.id))}/>
          {m.name}{m.username && <span className="muted text-xs">@{m.username}</span>}
        </label>)}</div>
      </fieldset>
      {people.length>100 && <p className="tool-note">{t('Chọn tối đa 100 người cho mỗi khoản.', 'Choose up to 100 people per expense.')}</p>}
      <button className="button button-primary" disabled={!title.trim() || !amount || !people.length || people.length>100 || working}>{t('Ghi chi phí','Add expense')}</button>
    </form>
}

export function Expenses(props: ToolProps & { locked:boolean }) {
  const { group, board, locked } = props
  const { t, locale } = useLanguage()
  const bills = board.items.filter((i) => i.kind==='expense')
  const names = new Map(group.members.map((m) => [m.id, m.name]))
  const name = (id:string) => names.get(id) ?? t('Thành viên cũ','Former member')
  const formats = {
    VND: new Intl.NumberFormat(locale,{style:'currency',currency:'VND'}),
    USD: new Intl.NumberFormat(locale,{style:'currency',currency:'USD'}),
  }
  const format = (value:number, unit:Currency) => formats[unit].format(unit==='USD'?value/100:value)
  const payments = (['VND','USD'] as const).flatMap((unit) => settle(bills,unit).map((p) => ({ ...p,unit })))
  return <>
    {locked && <p className="tool-note">{t('Cần gói nâng cấp để ghi chi phí mới.', 'An upgrade is required to add expenses.')}</p>}
    {!locked && !group.group.archived_at && <ExpenseForm {...props}/>}
    {bills.length>0 && <section className="panel tool-section tool-stack">
      <h3 className="section-title">{t('Gợi ý hoàn tiền','Suggested repayments')}</h3>
      {payments.map(({from,to,amount,unit}) => <p key={from+to+unit} className="tool-row between">
        <span>{name(from)} {t('trả','pays')} {name(to)}</span><strong>{format(amount,unit)}</strong>
      </p>)}
      <p className="tool-note">{payments.length ? t('Chỉ tính toán. Ứng dụng không chuyển tiền.', 'For reference only. No money is transferred.') : t('Đã cân bằng.','All balanced.')}</p>
    </section>}
    {bills.map((item) => <article className="panel tool-section" key={item.id}>
      <div className="tool-row between"><strong>{item.title}</strong><strong>{format(item.details.amount!,item.details.currency!)}</strong></div>
      <p className="tool-note mt-1">{name(item.owner_id)} {t('đã trả cho','paid for')} {item.details.people?.map(name).join(', ')}</p>
      <RemoveItem {...props} item={item}/>
    </article>)}
  </>
}

async function thumbnail(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size>16_000_000) throw new Error('Unsupported photo')
  const source = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  try {
    for (const edge of [850,650,480]) {
      const scale = Math.min(1,edge/Math.max(source.width,source.height))
      canvas.width = Math.max(1,Math.round(source.width*scale))
      canvas.height = Math.max(1,Math.round(source.height*scale))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.drawImage(source,0,0,canvas.width,canvas.height)
      const jpeg = canvas.toDataURL('image/jpeg',.78).split(',')[1]
      if (jpeg?.startsWith('/9j/') && jpeg.length<=200000) return jpeg
    }
    throw new Error('Large photo')
  } finally { source.close() }
}

function MemoryPhoto({ id, groupId, caption }: { id:string; groupId:string; caption:string }) {
  const { t } = useLanguage()
  const [image,setImage] = useState('')
  const [busy,setBusy] = useState(false)
  const [failed,setFailed] = useState(false)
  if (image) return <img src={'data:image/jpeg;base64,'+image} className="mt-3 max-h-[30rem] rounded-xl object-contain" alt={caption}/>
  return <button className="tool-link" disabled={busy} onClick={async () => {
    setBusy(true)
    try {
      const content = await storage.photo(groupId,id)
      if (!content) throw new Error()
      setImage(content)
    } catch { setFailed(true) } finally { setBusy(false) }
  }}>{failed ? t('Thử tải lại ảnh','Retry loading photo') : t('Xem ảnh','View photo')}</button>
}

export function Memories(props: ToolProps) {
  const { group, board, send, working } = props
  const { t,locale } = useLanguage()
  const now = currentLocalTime()
  const past = group.events.filter((e) => e.date<now.date || (e.date===now.date && (e.end_time ?? e.start_time)<now.time))
    .sort((a,b) => (b.date+b.start_time).localeCompare(a.date+a.start_time))
  const [selected,setSelected] = useState('')
  const [caption,setCaption] = useState('')
  const [jpeg,setJpeg] = useState<string>()
  const [converting,setConverting] = useState(false)
  const [failed,setFailed] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const limit = ['pilot','plus'].includes(board.level) ? 100 : 10
  const items = board.items.filter((item) => item.kind==='memory')
  return <>
    {!group.group.archived_at && past.length>0 && items.length<limit && <form className="panel tool-section tool-stack" onSubmit={async (e) => {
      e.preventDefault()
      if (!converting && caption.trim() && await send({ action:'add', kind:'memory', title:caption.trim(), event_id:selected || past[0].id, jpeg })) {
        setCaption(''); setJpeg(undefined); setFailed(false)
        if (file.current) file.current.value=''
      }
    }}>
      <label>{t('Cuộc hẹn đã qua','Past event')}<select className="field" value={selected || past[0].id} onChange={(e) => setSelected(e.target.value)}>
        {past.map((event) => <option key={event.id} value={event.id}>{event.title} · {event.date}</option>)}
      </select></label>
      <label>{t('Điều đáng nhớ','A moment to remember')}<input className="field" required value={caption} maxLength={120} onChange={(e) => setCaption(e.target.value)}/></label>
      <label>{t('Ảnh (không bắt buộc)','Photo (optional)')}<input ref={file} className="field py-2 file:mr-2 file:font-semibold" type="file" disabled={converting || working} accept="image/jpeg,image/png,image/webp" onChange={async (e) => {
        const source = e.target.files?.[0]
        setFailed(false)
        setJpeg(undefined)
        if (!source) return
        setConverting(true)
        try { setJpeg(await thumbnail(source)) } catch { setFailed(true); if (file.current) file.current.value='' }
        finally { setConverting(false) }
      }}/></label>
      {failed && <p role="alert" className="text-[var(--busy)]">{t('Hãy chọn ảnh JPG, PNG hoặc WebP dưới 16 MB.', 'Choose a JPG, PNG or WebP under 16 MB.')}</p>}
      {jpeg && <div className="tool-row">
        <img src={'data:image/jpeg;base64,'+jpeg} alt={t('Ảnh xem trước','Photo preview')} className="size-24 rounded-xl object-cover"/>
        <button type="button" className="tool-link" onClick={() => { setJpeg(undefined); if (file.current) file.current.value='' }}>{t('Bỏ ảnh','Remove photo')}</button>
      </div>}
      <p className="tool-note">{t('Thành viên nhóm xem được ảnh đã thu nhỏ. Chỉ đăng khi mọi người đồng ý.', 'Members can view the resized photo. Share only with everyone’s permission.')}</p>
      <button className="button button-primary" disabled={!caption.trim() || converting || working}>{t('Lưu kỷ niệm','Save memory')}</button>
    </form>}
    <p className="tool-note">{past.length ? items.length+' / '+limit+' '+t('kỷ niệm','memories') : t('Bạn có thể thêm ảnh sau buổi hẹn đầu tiên.', 'Add a photo after your first hangout.')}</p>
    {past.map((event) => {
      const entries = items.filter((item) => item.event_id===event.id)
      if (!entries.length) return null
      return <section className="panel tool-section" key={event.id}>
        <p className="tool-note">{dateLabel(event.date,locale)}</p><h3 className="section-title my-2">{event.title}</h3>
        {entries.map((item) => <article key={item.id} className="border-t border-[var(--line)] py-3">
          <p>{item.title}</p><p className="tool-note">{group.members.find((m) => m.id===item.owner_id)?.name}</p>
          {item.photo && <MemoryPhoto id={item.id} groupId={group.group.id} caption={item.title}/>}
          <div><RemoveItem {...props} item={item}/></div>
        </article>)}
      </section>
    })}
  </>
}

export function yearReview(group: GroupData, year: number, now: Date, optIn: string[]) {
  const cutoff = formatDate(now)+' '+formatTime(now.getHours()*60+now.getMinutes())
  const events = group.events.filter((e) => e.date.startsWith(year+'-') && e.date+' '+(e.end_time ?? e.start_time)<cutoff)
  const ids = new Set(events.map((e) => e.id))
  const names = new Map<string,string>()
  const places = new Map<string,number>()
  const times = [0,0,0,0]
  let minutes = 0
  for (const event of events) {
    const start = parseTime(event.start_time)
    if (event.end_time) minutes += parseTime(event.end_time)-start
    times[start<720 ? 0 : start<1020 ? 1 : start<1260 ? 2 : 3]++
    const place = event.location.trim().normalize().toLowerCase().replace(/\s+/g,' ')
    if (place) {
      names.set(place,event.location.trim())
      places.set(place,(places.get(place) ?? 0)+1)
    }
  }
  const consent = new Set(optIn)
  const going = new Map<string,number>()
  for (const r of group.rsvps) {
    if (ids.has(r.event_id) && r.response==='going' && consent.has(r.member_id)) {
      going.set(r.member_id,(going.get(r.member_id) ?? 0)+1)
    }
  }
  const top = (map:Map<string,number>) => [...map].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]))[0]?.[0]
  const regularId = top(going)
  return {
    total:events.length, minutes, places:places.size, favorite:names.get(top(places)),
    hour:times.indexOf(Math.max(...times)), regular:group.members.find((m) => m.id===regularId)?.name,
  }
}

function recapImage(lines:string[]) {
  const canvas = document.createElement('canvas')
  canvas.width=1080
  canvas.height=1440
  const ctx=canvas.getContext('2d')!
  ctx.fillStyle='#f5efe9'
  ctx.fillRect(0,0,1080,1440)
  ctx.fillStyle='#604b70'
  ctx.beginPath()
  ctx.arc(925,110,240,0,Math.PI*2)
  ctx.fill()
  ctx.fillStyle='#f5efe9'
  ctx.font='bold 160px system-ui'
  ctx.fillText('♡',850,195)
  ctx.font='bold 44px system-ui'
  ctx.fillStyle='#604b70'
  ctx.fillText('Hangout Planner',80,128)
  lines.forEach((text,i) => {
    ctx.font=i===0 ? 'bold 72px system-ui' : i===1 ? 'bold 98px system-ui' : '52px system-ui'
    ctx.fillStyle=i<=1 ? '#452f59' : '#3e3441'
    ctx.fillText(text,80,420+135*i,920)
  })
  return canvas.toDataURL('image/png')
}

export function milestones(total: number, places: number, goals: number) {
  return [
    { id:'first', unlocked:total >= 1, vi:'Cuộc hẹn đầu tiên', en:'First hangout planned' },
    { id:'explore', unlocked:places >= 5, vi:'5 địa điểm khác nhau', en:'5 different places' },
    { id:'regular', unlocked:total >= 12, vi:'12 cuộc hẹn', en:'12 hangouts planned' },
    { id:'goals', unlocked:goals >= 3, vi:'3 mục tiêu đã hoàn thành', en:'3 goals completed' },
  ].filter((item) => item.unlocked)
}

export function Wrapped({ group,board }:ToolProps) {
  const { t }=useLanguage()
  const now=new Date()
  const [year,setYear]=useState(now.getFullYear())
  const [detail,setDetail]=useState(false)
  const [badge,setBadge]=useState('')
  const [shareError,setShareError]=useState(false)
  const goalYears = board.items.flatMap((item) => item.kind==='goal' && item.done_at ? [new Date(item.done_at).getFullYear()] : [])
  const years=[...new Set([now.getFullYear(), ...goalYears, ...group.events.map((e) => +e.date.slice(0,4)).filter((n) => n<now.getFullYear())])].sort((a,b) => b-a)
  const stats=yearReview(group,year,now,board.members.filter((m) => m.recap).map((m) => m.id))
  const goals=goalYears.filter((n) => n===year).length
  const earned=milestones(stats.total,stats.places,goals)
  const selected=earned.find((a) => a.id === badge)
  const favoriteTime=[t('Buổi sáng','Morning'),t('Buổi chiều','Afternoon'),t('Buổi tối','Evening'),t('Đêm','Night')][stats.hour]
  const basic=[
    t('Bên nhau năm ','Together in ')+year,
    stats.total+' '+t('cuộc hẹn',stats.total===1?'hangout':'hangouts'),
    stats.places+' '+t('địa điểm',stats.places===1?'place':'places')+' · '+goals+' '+t('mục tiêu',goals===1?'goal':'goals'),
    ...(stats.minutes ? [Math.floor(stats.minutes/60)+' h '+stats.minutes%60+' min '+t('theo lịch','scheduled')] : []),
  ]
  const extra=[
    stats.total > 0 && t('Khung giờ yêu thích · ','Favorite time · ')+favoriteTime,
    stats.favorite && t('Nơi quen thuộc · ','Top place · ')+stats.favorite,
    stats.regular && t('Nhiều lượt Sẽ đến nhất · ','Most Going RSVPs · ')+stats.regular,
  ].filter((v):v is string => !!v)
  const full = ['pilot','plus'].includes(board.level)
  const lines=[...basic, ...(detail && full ? extra : []), ...(selected ? ['★ '+t(selected.vi,selected.en)] : [])]
  return <>
    <label>{t('Năm','Year')}<select className="field" value={year} onChange={(e) => {setYear(+e.target.value);setDetail(false);setBadge('')}}>
      {years.map((value) => <option key={value}>{value}</option>)}
    </select></label>
    {stats.total || goals ? <>
      <div className="rounded-3xl bg-[var(--accent-soft)] px-6 py-9 text-[var(--accent)]">
        <p className="mb-10 flex items-center gap-2 font-semibold">♡ Hangout Planner</p>
        {lines.map((line,i) => <p key={i} className={i===1 ? 'my-3 text-4xl font-semibold tracking-tight' : 'my-1.5 text-lg'}>{line}</p>)}
      </div>
      <p className="tool-note">{t('Tính theo cuộc hẹn đã qua, không xác minh tham dự. Chỉ tính thời lượng có giờ kết thúc.', 'Based on past plans. Attendance is unverified. Durations count only events with an end time.')}</p>
      {earned.length > 0 && <label>{t('Thêm cột mốc của nhóm', 'Add a group milestone')}
        <select className="field" value={badge} onChange={(e) => setBadge(e.target.value)}>
          <option value="">{t('Không thêm','None')}</option>
          {earned.map((a) => <option key={a.id} value={a.id}>{t(a.vi,a.en)}</option>)}
        </select>
      </label>}
      {full && stats.total > 0 && <label className="tool-choice"><input type="checkbox" checked={detail} onChange={(e) => setDetail(e.target.checked)}/>
        {t('Thêm địa điểm, khung giờ và thành viên đã đồng ý nêu tên','Include places, time of day and opted-in names')}</label>}
      <div className="tool-row">
        <button className="button button-primary" onClick={() => {
          const a = document.createElement('a')
          a.download='hangout-'+year+'.png'
          a.href=recapImage(lines)
          a.click()
        }}>{t('Tải ảnh','Download image')}</button>
        {typeof navigator.share==='function' && <button className="button" onClick={async () => {
          try { await navigator.share({text:lines.join('\n')}) }
          catch (error) { if (!(error instanceof DOMException && error.name==='AbortError')) setShareError(true) }
        }}>{t('Chia sẻ nội dung','Share text')}</button>}
      </div>
      {shareError && <p role="alert">{t('Hãy tải ảnh để chia sẻ.', 'Download the image to share it.')}</p>}
    </> : <p className="tool-note">{t('Chưa có cuộc hẹn đã qua trong năm này.', 'No past plans this year yet.')}</p>}
  </>
}
