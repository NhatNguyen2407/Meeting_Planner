import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ProfileCode, ProfileSetup } from '../components/WhoAreYou'
import { storage, type Group, type Profile } from '../lib/storage'
import { useLanguage } from '../lib/theme'

type Props = {
  profile: Profile | null
  onProfile: (profile: Profile | null) => void
}

function GroupList({ groups }: { groups: Group[] }) {
  const { locale } = useLanguage()
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })

  return (
    <ul className="home-groups-list">
      {groups.map((group) => (
        <li key={group.id}>
          <Link to={`/g/${encodeURIComponent(group.id)}`}>
            <span className="min-w-0 break-words font-semibold">{group.name}</span>
            {group.archived_at && <time className="muted text-xs" dateTime={group.archived_at}>{dateFormat.format(new Date(group.archived_at))}</time>}
            <span className="muted" aria-hidden="true">›</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

export default function Home({ profile, onProfile }: Props) {
  const { t } = useLanguage()
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState(false)
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [groupsError, setGroupsError] = useState(false)
  const [retry, setRetry] = useState(0)
  const navigate = useNavigate()
  const profileId = profile?.id
  const params = new URLSearchParams(window.location.search)
  const requestDelete = params.has('delete')

  useEffect(() => {
    if (!profileId) return
    let current = true
    let latest = 0

    async function refresh() {
      const version = ++latest
      setGroupsError(false)
      try {
        const items = await storage.getMyGroups()
        if (current && version === latest) setGroups(items)
      } catch {
        if (current && version === latest) setGroupsError(true)
      }
    }

    void refresh()
    window.addEventListener('focus', refresh)
    return () => {
      current = false
      window.removeEventListener('focus', refresh)
    }
  }, [profileId, retry])

  async function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const groupName = name.trim()
    if (!profile || !groupName || creating) return
    setCreating(true)
    setError(false)
    try {
      const group = await storage.createGroup(groupName)
      navigate(`/g/${group.id}`)
    } catch {
      setError(true)
      setCreating(false)
    }
  }

  const activeGroups = groups?.filter((group) => !group.archived_at) ?? []
  const archivedGroups = groups?.filter((group) => group.archived_at) ?? []

  return (
    <main id="main-content" tabIndex={-1} className="shell home-main">
      <section className="panel home-panel" aria-labelledby="home-title">
        <header className="home-intro">
          <h1 id="home-title" className="home-title">{t('Lên lịch cùng bạn bè', 'Plan a hangout')}</h1>
          <p className="home-description">{t('Chia sẻ giờ rảnh và tìm thời gian phù hợp cho cả nhóm.', 'Share when you’re free and find a time that works for everyone.')}</p>
        </header>
        {profile && (
          <form className="create-form" onSubmit={createGroup}>
            <label htmlFor="group-name" className="block text-sm font-semibold">{t('Tên nhóm', 'Group name')}</label>
            <div className="create-form-row">
              <input id="group-name" className="field w-full" value={name} onChange={(event) => setName(event.currentTarget.value)} placeholder={t('Hội cà phê cuối tuần', 'Weekend coffee crew')} maxLength={80} required />
              <button type="submit" className="button button-primary" disabled={creating || !name.trim()}>
                {creating ? t('Đang tạo…', 'Creating…') : t('Tạo nhóm', 'Create group')}
              </button>
            </div>
            {error && <p role="alert" className="mt-3 text-sm text-[var(--busy)]">{t('Chưa tạo được nhóm. Vui lòng thử lại.', 'Couldn’t create the group. Please try again.')}</p>}
          </form>
        )}
      </section>
      {profile ? (
        <div className="mt-4 space-y-4">
          <ProfileCode profile={profile} />
          <section className="panel home-groups" aria-labelledby="my-groups-heading">
            <h2 id="my-groups-heading" className="section-title">{t('Nhóm của tôi', 'My groups')}</h2>
            {groupsError ? (
              <div className="flex flex-wrap items-center gap-2 mt-2">
                <p className="muted text-sm" role="alert">{t('Chưa tải được danh sách nhóm.', 'Couldn’t load your groups.')}</p>
                <button type="button" className="button" onClick={() => setRetry((value) => value + 1)}>{t('Thử lại', 'Try again')}</button>
              </div>
            ) : groups === null ? <p className="muted mt-2 text-sm" role="status">{t('Đang tải nhóm…', 'Loading groups…')}</p> : null}
            {groups && (activeGroups.length > 0 ? <GroupList groups={activeGroups} /> : !archivedGroups.length && <p className="muted mt-2 text-sm">{t('Bạn chưa tham gia nhóm nào.', 'You haven’t joined any groups yet.')}</p>)}
            {archivedGroups.length > 0 && (
              <details className="legacy-names mt-3">
                <summary>{t(`Nhóm đã lưu trữ (${archivedGroups.length})`, `Archived groups (${archivedGroups.length})`)}</summary>
                <GroupList groups={archivedGroups} />
              </details>
            )}
          </section>
        </div>
      ) : <div className="home-profile-setup mt-4"><ProfileSetup onReady={onProfile} initialRecovering={requestDelete} /></div>}
      <ProfilePrivacy profile={profile} onProfile={onProfile} open={requestDelete || params.has('privacy')}/>
    </main>
  )
}

function ProfilePrivacy({profile, onProfile, open}: Props & {open: boolean}) {
  const { t } = useLanguage()
  const [name,setName] = useState('')
  const [failed,setFailed] = useState(false)
  const [busy,setBusy] = useState(false)
  return <details className="panel tool-section mt-4" open={open}>
    <summary className="cursor-pointer py-3 font-semibold">{t('Quyền riêng tư và xóa hồ sơ', 'Privacy & profile deletion')}</summary>
    <div className="tool-stack text-sm">
      <p>{storage.isLocal ? t('Dữ liệu nằm trong trình duyệt này.', 'Data stays in this browser.') :
        t('Hangout Planner lưu hồ sơ, nhóm, lịch, phản hồi và nội dung bạn đăng trên Supabase cho đến khi bạn xóa. Không bán dữ liệu hoặc dùng cho quảng cáo.', 'Hangout Planner stores your profile, groups, schedule, responses and contributions on Supabase until removed. We do not sell data or use it for ads.')}</p>
      <p>{t('Gói Plus chỉ là bản thử trên thiết bị này. Không thu tiền.', 'The Plus preview stays on this device and never charges you.')}
        {!storage.isLocal && ' ' + t('Khi bạn gửi góp ý, đội ngũ ứng dụng nhận nội dung, loại góp ý, thời gian và mã định danh hồ sơ. Góp ý được xóa cùng hồ sơ.',
          'Feedback includes your message, category, time and profile ID. Only the app team can read it. Deleting your profile removes it.')}</p>
      <p>{t('Ai có liên kết nhóm đều có thể xem và tham gia. Dùng Công cụ nhóm để giới hạn lịch rảnh, hủy đồng bộ lịch hoặc chọn tham gia tổng kết.',
        'Anyone with a group link can view and join. Use Group tools to limit schedule visibility, revoke calendar feeds or opt into named recaps.')}</p>
      <p>{t('Xóa vĩnh viễn hồ sơ sẽ gỡ bạn khỏi các nhóm và xóa lịch riêng, phản hồi, phiếu bầu, ảnh và mục do bạn tạo trong Công cụ nhóm. Nhóm và cuộc hẹn chung được giữ. Bản sao đã chia sẻ bên ngoài vẫn có thể tồn tại.',
        'Permanent deletion removes your profile, memberships, availability, RSVPs, votes, photos and items you created in Group tools. Shared groups and events remain. Copies shared outside the app may still exist.')}</p>
      {!profile ? <p>{t('Để xóa hồ sơ, khôi phục bằng mã hồ sơ riêng tư ở trên.', 'To delete an existing profile, recover it above using your private profile code.')}</p> : <>
        <p className="tool-note">{t('Giữ mã khôi phục trước khi rời hồ sơ trên thiết bị này.', 'Save your recovery code before removing the profile from this device.')}</p>
        <button className="button justify-self-start" disabled={busy} onClick={() => {storage.forgetProfile(); onProfile(null)}}>
          {t('Quên hồ sơ trên thiết bị này', 'Forget on this device')}
        </button>
        <form className="tools tool-stack w-full" onSubmit={async (e) => {
          e.preventDefault()
          if (busy || name!=='@'+profile.username) return
          setBusy(true)
          try { await storage.deleteProfile(profile.username); onProfile(null) }
          catch { setFailed(true); setBusy(false) }
        }}>
          <label>{t('Để xóa vĩnh viễn, nhập @', 'To permanently delete, type @')+profile.username}
            <input className="field" autoComplete="off" autoCapitalize="off" value={name} onChange={(e) => setName(e.target.value)}/>
          </label>
          <button type="submit" className="button justify-self-start text-[var(--busy)]" disabled={busy || name!=='@'+profile.username}>{t('Xóa hồ sơ vĩnh viễn','Delete profile permanently')}</button>
          {failed && <p role="alert">{t('Chưa thể xóa hồ sơ. Thử lại.', 'Could not delete the profile. Try again.')}</p>}
        </form>
      </>}
    </div>
  </details>
}
