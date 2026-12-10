import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Events, { type EventPlan } from '../components/Events'
import MyCalendar from '../components/MyCalendar'
import Overview from '../components/Overview'
import WhoAreYou, { MemberAvatar } from '../components/WhoAreYou'
import { storage, type Availability, type EventInput, type GroupData, type RSVP } from '../lib/storage'
import type { TimeRange } from '../lib/timeRanges'
import { useLanguage } from '../lib/theme'

type Tab = 'calendar' | 'overview' | 'events'
const tabs = [
  { id: 'calendar', vi: 'Lịch của tôi', en: 'My calendar' },
  { id: 'overview', vi: 'Cả nhóm', en: 'Group' },
  { id: 'events', vi: 'Cuộc hẹn', en: 'Events' },
] as const

function TabIcon({ tab }: { tab: Tab }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {tab === 'calendar' && <><rect x="3.5" y="5.5" width="17" height="15" rx="3" /><path d="M8 3v5m8-5v5M3.5 10h17M8.5 15h.01M12 15h.01M15.5 15h.01" /></>}
      {tab === 'overview' && <><path d="M16 20v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m16 0v-2a4 4 0 0 0-3-3.9M15.5 4.1a4 4 0 0 1 0 7.8" /><circle cx="10" cy="8" r="4" /></>}
      {tab === 'events' && <><path d="M19 10c0 5-7 10-7 10S5 15 5 10a7 7 0 1 1 14 0Z" /><circle cx="12" cy="10" r="2.3" /></>}
    </svg>
  )
}

export default function Group() {
  const { id = '' } = useParams()
  return <GroupWorkspace key={id} id={id} />
}

function GroupWorkspace({ id }: { id: string }) {
  const { t } = useLanguage()
  const [data, setData] = useState<GroupData | null | undefined>(undefined)
  const [loadError, setLoadError] = useState(false)
  const [memberId, setMemberId] = useState(() => storage.getPerson(id))
  const [choosing, setChoosing] = useState(false)
  const [tab, setTab] = useState<Tab>('calendar')
  const [plan, setPlan] = useState<EventPlan | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle')
  const requestVersion = useRef(0)
  const writing = useRef(0)
  const availabilityWrites = useRef(Promise.resolve())
  const manualLink = useRef<HTMLInputElement>(null)

  const load = useCallback(async (showError = false) => {
    if (writing.current > 0) return
    const version = ++requestVersion.current
    if (showError) setLoadError(false)
    try {
      const snapshot = await storage.getGroup(id)
      if (version === requestVersion.current) {
        setLoadError(false)
        setData(snapshot)
      }
    } catch {
      if (version === requestVersion.current) setLoadError(true)
    }
  }, [id])

  useEffect(() => {
    void load(true)
    const refresh = () => { if (document.visibilityState === 'visible') void load() }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      requestVersion.current += 1
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [load])

  useEffect(() => {
    if (copyState === 'manual') manualLink.current?.select()
    if (copyState !== 'copied') return
    const timeout = window.setTimeout(() => setCopyState('idle'), 2500)
    return () => window.clearTimeout(timeout)
  }, [copyState])

  async function write<T>(action: () => Promise<T>, apply: (snapshot: GroupData, result: T) => GroupData) {
    requestVersion.current += 1
    writing.current += 1
    try {
      const result = await action()
      setData((snapshot) => snapshot ? apply(snapshot, result) : snapshot)
      return result
    } finally {
      writing.current -= 1
    }
  }

  function choosePerson(personId: string) {
    storage.setPerson(id, personId)
    setMemberId(personId)
    setChoosing(false)
  }

  async function addPerson(name: string) {
    const person = await write(() => storage.addMember(id, name), (snapshot, member) => ({ ...snapshot, members: [...snapshot.members, member] }))
    choosePerson(person.id)
  }

  const inviteLink = `${window.location.origin}/g/${encodeURIComponent(id)}`

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteLink)
      setCopyState('copied')
    } catch {
      setCopyState('manual')
    }
  }

  function openTab(next: Tab) {
    if (next === tab) return
    setTab(next)
    window.scrollTo(0, 0)
    void load()
  }

  function planHangout(date: string, window: TimeRange) {
    setPlan({ date, start_time: window.start_time, end_time: window.end_time })
    openTab('events')
  }

  if (!data) {
    return (
      <main id="main-content" tabIndex={-1} className="shell py-10 sm:py-14">
        <section className="panel max-w-lg p-6 sm:p-8">
          {loadError ? (
            <><h1 className="section-title">{t('Chưa tải được nhóm', 'Couldn’t load the group')}</h1><p className="muted mt-2">{t('Kiểm tra kết nối rồi thử lại.', 'Check your connection and try again.')}</p><button type="button" className="button button-primary mt-5" onClick={() => void load(true)}>{t('Thử lại', 'Try again')}</button></>
          ) : data === null ? (
            <><h1 className="section-title">{t('Không tìm thấy nhóm', 'Group not found')}</h1><p className="muted mt-2">{t('Hãy kiểm tra lại liên kết mời.', 'Check your invite link and try again.')}</p><Link className="button mt-5" to="/">{t('Về trang chủ', 'Back to home')}</Link></>
          ) : <p className="muted" role="status">{t('Đang tải nhóm…', 'Loading group…')}</p>}
        </section>
      </main>
    )
  }

  const currentMember = data.members.find((person) => person.id === memberId)
  const memberCount = data.members.length

  function changeAvailability(dates: string[], ranges: Omit<Availability, 'member_id' | 'date'>[]) {
    if (!currentMember) return Promise.resolve()
    const selectedMember = currentMember.id
    const dateSet = new Set(dates)
    const replacements = dates.flatMap((date) => ranges.map((range) => ({ ...range, date, member_id: selectedMember })))
    const previous = availabilityWrites.current
    const saving = write(() => previous.then(() => storage.replaceAvailability(id, selectedMember, dates, ranges)), (snapshot) => ({
      ...snapshot,
      availability: [...snapshot.availability.filter((row) => row.member_id !== selectedMember || !dateSet.has(row.date)), ...replacements],
    }))
    availabilityWrites.current = saving.catch(() => {})
    return saving
  }

  function saveEvent(input: EventInput, eventId?: string) {
    return write(() => storage.saveEvent(id, input, eventId), (snapshot, saved) => ({
      ...snapshot,
      events: [...snapshot.events.filter((event) => event.id !== saved.id), saved],
    }))
  }

  function deleteEvent(eventId: string) {
    return write(() => storage.deleteEvent(id, eventId), (snapshot) => ({
      ...snapshot,
      events: snapshot.events.filter((event) => event.id !== eventId),
      rsvps: snapshot.rsvps.filter((rsvp) => rsvp.event_id !== eventId),
    }))
  }

  function setRsvp(eventId: string, response: RSVP['response']) {
    if (!currentMember) return Promise.resolve()
    return write(() => storage.setRsvp(id, eventId, currentMember.id, response), (snapshot, saved) => ({
      ...snapshot,
      rsvps: [...snapshot.rsvps.filter((rsvp) => rsvp.event_id !== saved.event_id || rsvp.member_id !== saved.member_id), saved],
    }))
  }

  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell group-main">
        <div className="group-heading">
          <div className="min-w-0">
            <h1 className="group-title">{data.group.name}</h1>
            <div className="group-members">
              {memberCount > 0 && (
                <span className="member-stack" aria-hidden="true">
                  {data.members.slice(0, 4).map((member) => <MemberAvatar key={member.id} member={member} />)}
                </span>
              )}
              <span>{t(`${memberCount} thành viên`, `${memberCount} ${memberCount === 1 ? 'member' : 'members'}`)}</span>
            </div>
          </div>
          <div className="group-share">
            <div className="group-actions">
              {currentMember && !choosing && (
                <button type="button" className="button person-button" onClick={() => setChoosing(true)} aria-label={t(`Đổi người, hiện là ${currentMember.name}`, `Switch person, currently ${currentMember.name}`)}>
                  <MemberAvatar member={currentMember} />
                  <span className="max-w-28 truncate">{currentMember.name}</span>
                  <span aria-hidden="true">⌄</span>
                </button>
              )}
              <button type="button" className="button invite-button" aria-describedby={storage.isLocal ? undefined : 'invite-access'} onClick={() => void copyInvite()}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m10 13 4-4m-6 6-1 1a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0m2 2 1-1a3.5 3.5 0 0 1 5 5l-4 4a3.5 3.5 0 0 1-5 0" transform="translate(1.4 1)" /></svg>
                {copyState === 'copied' ? t('Đã sao chép', 'Copied') : t('Sao chép liên kết mời', 'Copy invite link')}
              </button>
              <span className="sr-only" role="status">{copyState === 'copied' ? t('Đã sao chép liên kết mời.', 'Invite link copied.') : ''}</span>
            </div>
            {!storage.isLocal && <p className="invite-access" id="invite-access">{t('Ai có liên kết mời đều có thể xem và chỉnh sửa nhóm.', 'Anyone with the invite link can view and edit this group.')}</p>}
          </div>
        </div>
        {copyState === 'manual' && <label className="mb-4 block text-sm font-semibold">{t('Sao chép địa chỉ liên kết mời', 'Copy this invite link')}<input className="field mt-2 block w-full" ref={manualLink} value={inviteLink} readOnly /></label>}
        {!currentMember || choosing ? (
          <WhoAreYou members={data.members} onSelect={choosePerson} onAdd={addPerson} onCancel={currentMember ? () => setChoosing(false) : undefined} />
        ) : (
          <>
            {tab === 'calendar' && <MyCalendar key={currentMember.id} memberId={currentMember.id} availability={data.availability} onChange={changeAvailability} />}
            {tab === 'overview' && <Overview members={data.members} availability={data.availability} onPlan={planHangout} />}
            {tab === 'events' && <Events events={data.events} members={data.members} rsvps={data.rsvps} memberId={currentMember.id} plan={plan} onPlanConsumed={() => setPlan(null)} onSave={saveEvent} onDelete={deleteEvent} onRsvp={setRsvp} />}
          </>
        )}
      </main>
      {currentMember && !choosing && (
        <nav className="bottom-nav" aria-label={t('Điều hướng nhóm', 'Group navigation')}>
          <div className="bottom-nav-inner">
            {tabs.map(({ id: next, vi, en }) => (
              <button type="button" key={next} className="nav-button" aria-pressed={tab === next} onClick={() => openTab(next)}>
                <TabIcon tab={next} /><span>{t(vi, en)}</span>
              </button>
            ))}
          </div>
        </nav>
      )}
    </>
  )
}
