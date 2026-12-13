import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import Events, { type EventPlan } from '../components/Events'
import MyCalendar from '../components/MyCalendar'
import Overview, { GroupTools } from '../components/Overview'
import WhoAreYou, { MemberAvatar, ProfileSetup } from '../components/WhoAreYou'
import { storage, uuidPattern, type Availability, type EventInput, type GroupData, type Profile, type RSVP } from '../lib/storage'
import type { TimeRange } from '../lib/timeRanges'
import type { Board, ToolAction } from '../lib/storage'
import { useLanguage } from '../lib/theme'

type Tab = 'calendar' | 'overview' | 'events'

function useBoard(id: string, person: string | undefined, visible: boolean) {
  const [board, setBoard] = useState<Board>()
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<'load' | 'save' | null>(null)
  const request = useRef(0)
  const saving = useRef(false)
  const reading = useRef(false)
  const retry = useRef<{signature: string; id: string} | undefined>(undefined)
  const refresh = useCallback(async () => {
    if (!person || saving.current || reading.current || document.hidden) return
    reading.current = true
    const version = ++request.current
    try {
      const result = await storage.tools(id)
      if (version === request.current) {
        setBoard(result)
        setError((last) => last === 'load' ? null : last)
      }
    } catch {
      if (version === request.current) setError('load')
    } finally {
      if (version === request.current) reading.current = false
    }
  }, [id, person])

  useEffect(() => {
    setBoard(undefined)
    setError(null)
    retry.current = undefined
    void refresh()
    return () => { request.current++; reading.current = false }
  }, [refresh])
  useEffect(() => {
    if (!person || !visible) return
    void refresh()
    const timer = window.setInterval(refresh, 45000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [visible, refresh, person])

  async function send(cmd: ToolAction | { action: 'subscribe' }): Promise<string | boolean> {
    if (!person || saving.current) return false
    saving.current = true
    reading.current = false
    setWorking(true)
    setError(null)
    const version = ++request.current
    try {
      // Reuse the same item ID after a timeout. A lost response must not duplicate a bill.
      if (cmd.action === 'add' && !cmd.id) {
        const signature = JSON.stringify(cmd)
        if (retry.current?.signature !== signature) retry.current = {signature, id: crypto.randomUUID()}
        cmd = { ...cmd, id: retry.current.id }
      }
      const result = cmd.action === 'subscribe' ? await storage.calendarFeed(id) : { board: await storage.tools(id, cmd), url: null }
      if (version !== request.current) return false
      if (cmd.action === 'add') retry.current = undefined
      setBoard(result.board)
      return result.url ?? true
    } catch {
      if (version === request.current) setError('save')
      return false
    } finally {
      saving.current = false
      setWorking(false)
    }
  }
  return { board, send, error, working, refresh }
}
type ProfileProps = {
  profile: Profile | null
  onProfile: (profile: Profile) => void
}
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

export default function Group({ profile, onProfile }: ProfileProps) {
  const { id = '' } = useParams()
  return <GroupWorkspace key={id} id={id} profile={profile} onProfile={onProfile} />
}

function GroupWorkspace({ id, profile, onProfile }: ProfileProps & { id: string }) {
  const { t } = useLanguage()
  const [params, setParams] = useSearchParams()
  const eventIds = params.getAll('event')
  const linkedEventId = eventIds.length === 1 && uuidPattern.test(eventIds[0]) ? eventIds[0].toLowerCase() : null
  const [data, setData] = useState<GroupData | null | undefined>(undefined)
  const [loadError, setLoadError] = useState(false)
  const [showArchiveProfile, setShowArchiveProfile] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [archiveError, setArchiveError] = useState(false)
  const [tab, setTab] = useState<Tab>('calendar')
  const [plan, setPlan] = useState<EventPlan | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle')
  const requestVersion = useRef(0)
  const writing = useRef(0)
  const availabilityWrites = useRef(Promise.resolve())
  const manualLink = useRef<HTMLInputElement>(null)
  const profileId = profile?.id
  const currentMember = profileId ? data?.members.find((person) => person.profile_id === profileId) : undefined
  const tools = useBoard(id, currentMember?.id, tab === 'overview' && !linkedEventId)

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
  }, [load, profileId])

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

  function useProfile(selected: Profile) {
    onProfile(selected)
    setShowArchiveProfile(false)
  }

  async function joinGroup(name: string, legacyMemberId?: string) {
    const person = await write(() => storage.addMember(id, name, legacyMemberId), (snapshot, member) => ({
      ...snapshot,
      members: [...snapshot.members.filter((existing) => existing.id !== member.id), member],
    }))
    storage.setPerson(id, person.id)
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
    if (linkedEventId) {
      const rest = new URLSearchParams(params)
      rest.delete('event')
      setParams(rest, { replace: true })
    } else if (next === tab) return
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

  const memberCount = data.members.length
  const isArchived = Boolean(data.group.archived_at)
  const canArchive = Boolean(profileId && (currentMember || data.group.creator_profile_id === profileId))
  const showWorkspace = (isArchived || Boolean(currentMember)) && !showArchiveProfile
  const visibleTab = linkedEventId ? 'events' : tab === 'calendar' && !currentMember ? 'overview' : tab
  const showEvents = showWorkspace ? visibleTab === 'events' : !isArchived && Boolean(linkedEventId)

  async function toggleArchive() {
    if (!canArchive || archiving) return
    setArchiving(true)
    setArchiveError(false)
    try {
      await write(() => storage.setGroupArchived(id, !isArchived), (snapshot, group) => ({ ...snapshot, group }))
    } catch {
      setArchiveError(true)
    } finally {
      setArchiving(false)
    }
  }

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
      <main id="main-content" tabIndex={-1} className="shell group-main" data-theme={tools.board?.theme}>
        <div className="group-heading relative">
          <div className={`min-w-0 ${canArchive && !isArchived ? 'pr-12' : ''}`}>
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
          <div className={`group-share max-sm:w-full ${canArchive && !isArchived ? 'sm:pr-11' : ''}`}>
            <div className="group-actions">
              {currentMember && (
                <div className="person-label">
                  <MemberAvatar member={currentMember} />
                  <span className="min-w-0">
                    <span className="block max-w-32 truncate text-sm font-semibold">{currentMember.name}</span>
                    <span className="member-handle block max-w-32 truncate">@{profile?.username}</span>
                  </span>
                </div>
              )}
              <button type="button" className="button invite-button" aria-describedby={storage.isLocal ? undefined : 'invite-access'} onClick={() => void copyInvite()}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m10 13 4-4m-6 6-1 1a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0m2 2 1-1a3.5 3.5 0 0 1 5 5l-4 4a3.5 3.5 0 0 1-5 0" transform="translate(1.4 1)" /></svg>
                {copyState === 'copied' ? t('Đã sao chép', 'Copied') : t('Sao chép liên kết mời', 'Copy invite link')}
              </button>
              <span className="sr-only" role="status">{copyState === 'copied' ? t('Đã sao chép liên kết mời.', 'Invite link copied.') : ''}</span>
            </div>
            {!storage.isLocal && <p className="invite-access" id="invite-access">{t('Ai có liên kết mời đều có thể xem và tham gia nhóm.', 'Anyone with the invite link can view and join this group.')}</p>}
          </div>
          {canArchive && !isArchived && (
            <button type="button" className="muted absolute top-2 right-2 grid size-11 place-items-center rounded-xl hover:bg-[var(--surface-soft)] sm:top-1/2 sm:-translate-y-1/2"
              title={t('Lưu trữ nhóm', 'Archive group')} aria-label={t('Lưu trữ nhóm', 'Archive group')}
              disabled={archiving} onClick={() => void toggleArchive()}>
              <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>
              </svg>
            </button>
          )}
        </div>
        {(isArchived || archiveError) && (
          <div className="archive-controls">
            {isArchived && <p className="muted text-sm" role="status">{t('Nhóm đã lưu trữ. Khôi phục để chỉnh sửa.', 'This group is archived. Restore it to make changes.')}</p>}
            {isArchived && canArchive && (
              <button type="button" className="button" disabled={archiving} onClick={() => void toggleArchive()}>
                {archiving ? t('Đang cập nhật…', 'Updating…') : t('Khôi phục nhóm', 'Restore group')}
              </button>
            )}
            {isArchived && !profile && (
              <button type="button" className="button" onClick={() => setShowArchiveProfile(!showArchiveProfile)}>
                {showArchiveProfile ? t('Quay lại nhóm', 'Back to group') : t('Dùng hồ sơ của bạn', 'Use your profile')}
              </button>
            )}
            {archiveError && <p role="alert" className="text-sm text-[var(--busy)]">{t('Chưa cập nhật được trạng thái lưu trữ. Hãy thử lại.', 'Couldn’t update the archive status. Try again.')}</p>}
          </div>
        )}
        {copyState === 'manual' && <label className="mb-4 block text-sm font-semibold">{t('Sao chép địa chỉ liên kết mời', 'Copy this invite link')}<input className="field mt-2 block w-full" ref={manualLink} value={inviteLink} readOnly /></label>}
        {showEvents && (
          <Events events={data.events} members={data.members} rsvps={data.rsvps} availability={data.availability} memberId={currentMember?.id ?? ''}
            linkedEventId={linkedEventId} onShowAgenda={() => openTab('events')}
            plan={plan} onPlanConsumed={() => setPlan(null)} onSave={saveEvent} onDelete={deleteEvent}
            onRsvp={setRsvp} readOnly={isArchived || !currentMember} joining={!showWorkspace} />
        )}
        {!showWorkspace ? (
          profile ? (
            <WhoAreYou profile={profile} members={data.members.filter((member) => !member.profile_id)} preferredMemberId={storage.getPerson(id)} onJoin={joinGroup} />
          ) : <ProfileSetup onReady={useProfile} initialRecovering={isArchived} />
        ) : (
          <>
            {visibleTab === 'calendar' && currentMember && <MyCalendar key={currentMember.id} memberId={currentMember.id} availability={data.availability} onChange={changeAvailability} readOnly={isArchived} />}
            {visibleTab === 'overview' && (
              <GroupTools key={currentMember?.id} group={data} me={currentMember?.id} {...tools}
                refresh={() => { void load(); void tools.refresh() }}
                onPlan={(input) => { setPlan(input); openTab('events') }}
                onAgenda={() => openTab('events')}>
                <Overview members={data.members} availability={data.availability} onPlan={isArchived ? undefined : planHangout} />
              </GroupTools>
            )}
          </>
        )}
      </main>
      {showWorkspace && (
        <nav className="bottom-nav" data-theme={tools.board?.theme} aria-label={t('Điều hướng nhóm', 'Group navigation')}>
          <div className={`bottom-nav-inner${currentMember ? '' : ' two-tabs'}`}>
            {tabs.filter(({ id: next }) => currentMember || next !== 'calendar').map(({ id: next, vi, en }) => (
              <button type="button" key={next} className="nav-button" aria-pressed={visibleTab === next} onClick={() => openTab(next)}>
                <TabIcon tab={next} /><span>{t(vi, en)}</span>
              </button>
            ))}
          </div>
        </nav>
      )}
    </>
  )
}
