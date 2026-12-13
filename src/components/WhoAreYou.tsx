import { useState, type CSSProperties, type FormEvent } from 'react'
import { InvalidProfileCodeError, isValidUsername, NicknameTakenError, storage, type Member, type Profile } from '../lib/storage'
import { useLanguage } from '../lib/theme'

type Props = {
  profile: Profile
  members: Member[]
  preferredMemberId: string | null
  onJoin: (name: string, legacyMemberId?: string) => Promise<void>
}

export function MemberAvatar({ member, className = '' }: { member: Pick<Member, 'name' | 'color'>; className?: string }) {
  const initials = member.name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0] ?? '').join('').toUpperCase()

  return <span className={`avatar ${className}`} aria-hidden="true" style={{ '--member-color': member.color } as CSSProperties}>{initials}</span>
}

export function ProfileSetup({ onReady, initialRecovering = false }: { onReady: (profile: Profile) => void; initialRecovering?: boolean }) {
  const { t } = useLanguage()
  const [username, setUsername] = useState('')
  const [code, setCode] = useState('')
  const [recovering, setRecovering] = useState(initialRecovering)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<'format' | 'taken' | 'code' | 'network' | null>(null)

  const errors = {
    format: t('Dùng 3–24 chữ cái không dấu, số, dấu chấm hoặc gạch dưới.', 'Use 3–24 letters, numbers, periods or underscores.'),
    taken: t('Tên người dùng này đã có người chọn. Hãy thử tên khác.', 'That username is taken. Try another one.'),
    code: t('Mã hồ sơ không hợp lệ. Kiểm tra mã rồi thử lại.', 'That profile code is invalid. Check it and try again.'),
    network: t('Chưa thể mở hồ sơ. Vui lòng thử lại.', 'Couldn’t open your profile. Try again.'),
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (working) return
    setError(null)
    if (!recovering && !isValidUsername(username)) {
      setError('format')
      return
    }

    setWorking(true)
    try {
      onReady(recovering ? await storage.recoverProfile(code) : await storage.registerProfile(username))
    } catch (failure) {
      if (failure instanceof NicknameTakenError) setError('taken')
      else if (failure instanceof InvalidProfileCodeError) setError('code')
      else setError('network')
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="panel identity-panel" aria-labelledby="profile-setup-heading">
      <h2 className="section-title" id="profile-setup-heading">
        {recovering ? t('Dùng hồ sơ có sẵn', 'Use an existing profile') : t('Chọn tên người dùng', 'Choose your username')}
      </h2>
      <p className="muted mt-2 text-sm">
        {recovering
          ? t('Dán mã hồ sơ riêng tư từ thiết bị cũ.', 'Paste the private profile code from your other device.')
          : t('Tên @ này đi theo bạn trong mọi nhóm.', 'Your @username follows you across groups.')}
      </p>
      <form className="identity-form" onSubmit={submit}>
        {recovering ? (
          <label className="grid gap-1.5 text-sm font-semibold">
            {t('Mã hồ sơ riêng tư', 'Private profile code')}
            <input className="field w-full" type="password" value={code} autoComplete="off" maxLength={120} disabled={working} required onChange={(event) => { setCode(event.currentTarget.value); setError(null) }} />
          </label>
        ) : (
          <div>
            <label htmlFor="profile-username" className="block text-sm font-semibold">{t('Tên người dùng', 'Username')}</label>
            <div className="profile-username-field mt-1.5">
              <span aria-hidden="true">@</span>
              <input id="profile-username" className="field w-full" value={username} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={25} aria-describedby="username-hint" aria-invalid={error === 'format' || error === 'taken'} placeholder="linh.ng" disabled={working} required onChange={(event) => { setUsername(event.currentTarget.value); setError(null) }} />
            </div>
            <p id="username-hint" className="muted text-xs">{errors.format}</p>
          </div>
        )}
        {error && <p role="alert" className="text-sm text-[var(--busy)]">{errors[error]}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="submit" className="button button-primary" disabled={working || !(recovering ? code : username).trim()}>
            {working ? t('Đang xử lý…', 'Working…') : recovering ? t('Mở hồ sơ', 'Open profile') : t('Tạo hồ sơ', 'Create profile')}
          </button>
          <button type="button" className="button" disabled={working} onClick={() => { setRecovering(!recovering); setError(null) }}>
            {recovering ? t('Chọn tên mới', 'Choose a new username') : t('Tôi đã có tên người dùng', 'I have a username')}
          </button>
        </div>
      </form>
    </section>
  )
}

export function ProfileCode({ profile }: { profile: Profile }) {
  const { t } = useLanguage()
  const [copied, setCopied] = useState(false)
  const [manualCode, setManualCode] = useState<string | null>(null)

  async function copyCode() {
    const code = storage.getProfileCode(profile.id)
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
    } catch {
      setManualCode(code)
    }
  }

  return (
    <details className="profile-code">
      <summary>{t('Hồ sơ', 'Profile')} <strong>@{profile.username}</strong></summary>
      <p className="muted text-sm">{t('Dùng mã này để mở hồ sơ trên thiết bị khác. Ai có mã đều có thể dùng hồ sơ của bạn.', 'Use this code to open your profile on another device. Anyone with the code can use your profile.')}</p>
      <button className="button mt-2" type="button" onClick={() => void copyCode()}>{copied ? t('Đã sao chép', 'Copied') : t('Sao chép mã hồ sơ', 'Copy profile code')}</button>
      <span className="sr-only" role="status">{copied ? t('Đã sao chép mã hồ sơ.', 'Profile code copied.') : ''}</span>
      {manualCode && (
        <label className="mt-3 grid gap-1.5 text-sm font-semibold">
          {t('Sao chép mã này', 'Copy this code')}
          <input className="field w-full" value={manualCode} readOnly onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}
    </details>
  )
}

export default function WhoAreYou({ profile, members, preferredMemberId, onJoin }: Props) {
  const { t } = useLanguage()
  const [name, setName] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState(false)
  const preferred = members.find((member) => member.id === preferredMemberId)
  const others = preferred ? members.filter((member) => member.id !== preferred.id) : members

  async function join(displayName: string, legacyMemberId?: string) {
    if (!displayName.trim() || working) return
    setError(false)
    setWorking(true)
    try {
      await onJoin(displayName.trim(), legacyMemberId)
    } catch {
      setError(true)
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="panel identity-panel" aria-labelledby="identity-heading">
      <h2 className="section-title" id="identity-heading">{t('Bạn muốn được gọi là gì?', 'How would you like to be called?')}</h2>
      <p className="muted mt-2 text-sm">{t('Tên hiển thị dành riêng cho nhóm này.', 'This display name is for this group.')}</p>
      <p className="member-handle mt-1">@{profile.username}</p>
      {preferred && (
        <button type="button" className="button mt-3" disabled={working} onClick={() => void join(preferred.name, preferred.id)}>
          {t(`Tiếp tục với tên ${preferred.name}`, `Continue as ${preferred.name}`)}
        </button>
      )}
      <form className="identity-form" onSubmit={(event) => { event.preventDefault(); void join(name) }}>
        <label htmlFor="person-name" className="block text-sm font-semibold">{t('Tên hiển thị', 'Display name')}</label>
        <div className="create-form-row">
          <input className="field w-full" id="person-name" value={name} onChange={(event) => setName(event.currentTarget.value)} autoComplete="nickname" maxLength={80} disabled={working} required />
          <button className="button button-primary" type="submit" disabled={working || !name.trim()}>{working ? t('Đang tham gia…', 'Joining…') : t('Tham gia nhóm', 'Join group')}</button>
        </div>
      </form>
      {others.length > 0 && (
        <details className="legacy-names mt-4">
          <summary>{t('Tôi từng tham gia nhóm này', 'I already joined this group')}</summary>
          <p className="muted mt-1 text-sm">{t('Chọn tên trước đây của bạn để giữ lịch đã lưu.', 'Choose your previous name to keep your saved schedule.')}</p>
          <ul className="identity-list">
            {others.map((member) => (
              <li key={member.id}>
                <button type="button" className="button identity-person" onClick={() => void join(member.name, member.id)} disabled={working}>
                  <MemberAvatar member={member} />
                  <span className="min-w-0 break-words">{member.name}</span>
                  <span className="identity-chevron" aria-hidden="true">›</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-[var(--busy)]">{t('Chưa thể tham gia nhóm. Vui lòng thử lại.', 'Couldn’t join this group. Try again.')}</p>}
    </section>
  )
}
