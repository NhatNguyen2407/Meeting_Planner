import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { InvalidProfileCodeError, isValidUsername, NicknameTakenError, storage, type Feedback, type Member, type PlanPreview, type Profile } from '../lib/storage'
import { useLanguage } from '../lib/theme'
import { formatDate, nextRenewal, parseDate } from '../lib/timeRanges'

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

type Region = PlanPreview['region']
type Period = PlanPreview['period']

export function suggestedRegion(zone: string, locale: string): Region {
  if (zone && zone !== 'UTC') return /^Asia\/(Saigon|Ho_Chi_Minh|Hanoi)$/.test(zone) ? 'VN' : 'INTL'
  return /-VN$/i.test(locale) ? 'VN' : 'INTL'
}

export function plusOffer(region: Region, period: Period) {
  const months = period === 'yearly' ? 10 : 1
  return region === 'VN'
    ? { price: (20000 * months).toLocaleString('vi-VN') + ' ₫', method: 'MoMo' }
    : { price: '$' + 2 * months, method: 'PayPal' }
}

type AccountPanel = 'plans' | 'feedback'

export function AccountActions({ profile }: { profile: Profile | null }) {
  const { t } = useLanguage()
  const [panel, open] = useState<AccountPanel | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const close = () => dialog.current?.close()
  const feedback = t('Góp ý', 'Feedback')
  const plans = t('Gói dịch vụ và quản lý đăng ký', 'Plans and subscription settings')
  useEffect(() => { if (panel) dialog.current?.showModal() }, [panel])

  return <>
    <button type="button" className="account-action" title={feedback} aria-label={feedback} aria-haspopup="dialog" onClick={() => open('feedback')}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 3 21V7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3Z"/><path d="M8 10q4 5 8 0"/></svg>
      <span>{feedback}</span>
    </button>
    <button type="button" className="account-action plus-button" title={plans} aria-label={'Plus · ' + plans} aria-haspopup="dialog" onClick={() => open('plans')}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 2.8 7.2L22 12l-7.2 2.8L12 22l-2.8-7.2L2 12l7.2-2.8Z"/></svg>
      Plus
    </button>
    {panel && <dialog ref={dialog} className="account-dialog" aria-labelledby="account-heading" onClose={() => open(null)}>
      <div className="account-heading">
        <h2 className="section-title" id="account-heading">{panel === 'plans' ? t('Gói dịch vụ', 'Subscription') : t('Gửi góp ý', 'Share feedback')}</h2>
        <button type="button" className="account-action" onClick={close} aria-label={t('Đóng', 'Close')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>
        </button>
      </div>
      {panel === 'plans' ? <Subscription profile={profile}/> : profile ? <FeedbackForm profile={profile} close={close}/> : <ProfileNeeded/>}
    </dialog>}
  </>
}

function ProfileNeeded() {
  const { t } = useLanguage()
  return <div className="grid gap-2">
    <p className="muted">{t('Bạn cần hồ sơ để tiếp tục.', 'You’ll need a profile to continue.')}</p>
    <Link className="button button-primary" to="/" onClick={(e) => e.currentTarget.closest('dialog')?.close()}>
      {t('Tạo hoặc khôi phục hồ sơ', 'Create or recover a profile')}
    </Link>
  </div>
}

function Subscription({ profile }: { profile: Profile | null }) {
  const { t, locale } = useLanguage()
  const [plan, setPlan] = useState(() => profile && storage.readPlan(profile.id))
  const [region, setRegion] = useState<Region>(() => plan?.region ?? suggestedRegion(Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.language))
  const [period, setPeriod] = useState<Period>(plan?.period ?? 'monthly')
  const [step, setStep] = useState<'plans' | 'review' | 'cancel'>('plans')
  const [failed, setFailed] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const current = plan?.period ?? period
  const market = plan?.region ?? region
  const { price, method } = plusOffer(market, current)
  const today = formatDate(new Date())
  const due = plan?.endsOn ?? nextRenewal(plan?.start ?? today, current)
  const date = parseDate(due).toLocaleDateString(locale, { dateStyle: 'long' })
  const per = current === 'monthly' ? t('người/tháng','person/month') : t('người/năm','person/year')
  const monthly = t('Hàng tháng', 'Monthly')
  const yearly = t('Hàng năm', 'Yearly')
  const regionName = (code: Region) => code === 'VN' ? t('Việt Nam · VND','Vietnam · VND') : t('Ngoài Việt Nam · USD','Outside Vietnam · USD')

  useEffect(() => {
    if (!profile) return
    return storage.watchPlan(profile.id, () => {
      const saved = storage.readPlan(profile.id)
      setPlan(saved)
      if (!saved) setStep((s) => s === 'cancel' ? 'plans' : s)
    })
  }, [profile])

  useEffect(() => {
    const dialog = body.current?.closest('dialog')
    if (dialog) dialog.scrollTop = 0
  }, [step, plan?.start, plan?.endsOn])

  function save(value: PlanPreview) {
    if (!profile) return
    try {
      storage.savePlan(profile.id, value)
      setPlan(value)
      setStep('plans')
      setFailed(false)
    } catch { setFailed(true) }
  }

  const review = !plan && step === 'review'
  const cancelling = plan && !plan.endsOn && step === 'cancel'
  return <div className="account-body" ref={body}>
    <p className="preview-notice"><strong>{t('Bản thử','Preview')}</strong> {t('Chỉ trên thiết bị này. Không thu tiền. Mọi tính năng vẫn miễn phí trong giai đoạn thử nghiệm.', 'On this device only. No charges. All tools stay free during the pilot.')}</p>
    {!plan && !review ? <>
      <div className="billing-line">
        <label htmlFor="billing-region">{t('Khu vực thanh toán','Billing region')}</label>
        <select id="billing-region" className="field" value={region} onChange={(e) => setRegion(e.target.value as Region)}>
          <option value="VN">{regionName('VN')}</option><option value="INTL">{regionName('INTL')}</option>
        </select>
      </div>
      <div className="period-switch" role="group" aria-label={t('Chu kỳ thanh toán','Billing period')}>
        <button aria-pressed={period === 'monthly'} onClick={() => setPeriod('monthly')}>{monthly}</button>
        <button aria-pressed={period === 'yearly'} onClick={() => setPeriod('yearly')}>{yearly} <small>{t('Tặng 2 tháng','2 months free')}</small></button>
      </div>
      <section className="plan-free">
        <div className="billing-line"><h3>Free</h3><span>{t('Gói hiện tại','Current plan')}</span></div>
        <p className="muted">{t('Lịch nhóm, bình chọn, cuộc hẹn và 10 kỷ niệm mỗi nhóm.', 'Group calendars, polls, events and 10 memories per group.')}</p>
      </section>
      <section className="plan-plus">
        <div className="billing-line"><h3>Plus</h3><span>{method}</span></div>
        <div className="price-line"><strong>{price}</strong> / {per}</div>
        <ul>{[
          t('Lịch lặp lại và đồng bộ lịch cá nhân', 'Recurring plans and calendar subscriptions'),
          t('Lịch trình du lịch và chia chi phí', 'Trip itineraries and shared expenses'),
          t('100 kỷ niệm mỗi nhóm và tổng kết nâng cao', '100 memories per group and detailed recaps'),
        ].map((text) => <li key={text}>{text}</li>)}</ul>
        <button className="button button-primary w-full" onClick={() => setStep('review')}>{t('Xem trước thanh toán','Review checkout')}</button>
      </section>
    </> : <>
      <div aria-live="polite">
        <h3 className="plan-title">{review ? t('Xác nhận gói Plus','Review Plus') : cancelling ? t('Hủy đăng ký Plus?', 'Cancel Plus?') :
          plan?.endsOn ? t('Đã tắt gia hạn','Renewal cancelled') : t('Gói Plus đang hoạt động','Plus is active')}</h3>
        {profile && <p className="muted break-all">@{profile.username}</p>}
      </div>
      <dl className="price-breakdown">
        <div><dt>{t('Gói','Plan')}</dt><dd>Plus · {current === 'monthly' ? monthly : yearly}</dd></div>
        <div><dt>{t('Khu vực','Region')}</dt><dd>{regionName(market)}</dd></div>
        <div><dt>{t('Thanh toán','Payment method')}</dt><dd>{method}</dd></div>
        <div><dt>{plan?.endsOn || cancelling ? t('Ngày về Free','Free from') : t('Lần gia hạn tới','Next renewal')}</dt><dd>{date}</dd></div>
        <div><dt>{t('Giá','Price')}</dt><dd>{price} / {per}</dd></div>
      </dl>
      {review ? <>
        <p className="muted">{t('Mô phỏng tự động gia hạn. Bạn có thể hủy bất cứ lúc nào trong mục Plus.', 'Simulates automatic renewal. Cancel anytime from Plus in the header.')}</p>
        {profile ? <button className="button button-primary" onClick={() => save({region, period, start:today})}>
          {t(`Mô phỏng trả qua ${method}`,`Simulate ${method} payment`)}
        </button> : <ProfileNeeded/>}
        <button className="button" onClick={() => setStep('plans')}>{t('Chỉnh sửa','Edit plan')}</button>
      </> : plan && (cancelling || plan.endsOn ? <>
        <p>{t(`Bạn giữ Plus đến hết chu kỳ. Từ ${date}, bạn sẽ về Free. Lịch và dữ liệu nhóm vẫn được giữ.`,
          `You keep Plus until ${date}, then return to Free. Your plans and group data stay saved.`)}</p>
        {plan.endsOn ? <button className="button button-primary" onClick={() => save({...plan, endsOn:undefined})}>{t('Bật lại gia hạn','Resume renewal')}</button> : <>
          <button className="button" onClick={() => setStep('plans')}>{t('Giữ gói Plus','Keep Plus')}</button>
          <button className="button text-[var(--busy)]" onClick={() => save({...plan, endsOn:due})}>{t('Xác nhận hủy','Confirm cancellation')}</button>
        </>}
      </> : <button className="button" onClick={() => setStep('cancel')}>{t('Hủy đăng ký','Cancel subscription')}</button>)}
      {failed && <p role="alert" className="text-[var(--busy)]">{t('Không lưu được. Hãy cho phép trình duyệt lưu dữ liệu.', 'Couldn’t save. Allow browser storage and try again.')}</p>}
    </>}
  </div>
}

const feedbackTypes = {
  praise: ['Điểm tốt', 'What works', 'M12 20 4.5 12.5C-1 7 6 1 12 7c6-6 13 0 7.5 5.5Z'],
  problem: ['Điểm chưa ổn', 'What’s difficult', 'M4 21V4c5-4 10 4 16 0v11c-6 4-11-4-16 0'],
  idea: ['Đề xuất', 'Suggestion', 'M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9ZM10 21h4'],
  bug: ['Báo lỗi', 'Bug report', 'M8 7h8a1 1 0 0 1 1 1v8a5 5 0 0 1-10 0V8a1 1 0 0 1 1-1ZM9 7V5a3 3 0 0 1 6 0v2M7 10 3 7m4 7H2m5 3-4 3m14-10 4-3m-4 7h5m-5 3 4 3m-9-8v7'],
} as const

function FeedbackForm({profile, close}: {profile: Profile; close: () => void}) {
  const { t } = useLanguage()
  const [draft, edit] = useState<Feedback>(() => storage.feedbackDraft(profile.id) ?? {id:crypto.randomUUID(),category:'idea',message:''})
  const [status, setStatus] = useState<'idle'|'pending'|'sent'|'draft'|'error'|'limited'>('idle')
  const busy = status === 'pending'
  const hasCode = /[a-f0-9-]{36}\.[a-f0-9]{64}/i.test(draft.message)

  function change(fields: Partial<Feedback>) {
    edit({ ...draft, ...fields, id:status === 'error' ? crypto.randomUUID() : draft.id })
    setStatus('idle')
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || hasCode || !draft.message.trim()) return
    setStatus('pending')
    try { setStatus(await storage.sendFeedback(profile.id, draft)) }
    catch { setStatus('error') }
  }

  if (status === 'sent' || status === 'draft') return <div className="account-body">
    <div role="status">
      <h3 className="plan-title">{status === 'sent' ? t('Cảm ơn bạn!', 'Thank you!') : t('Đã lưu bản nháp','Draft saved')}</h3>
      <p className="muted mt-1">{status === 'sent' ? t('Đội ngũ Hangout Planner đã nhận được góp ý của bạn.', 'The Hangout Planner team received your feedback.') :
        t('Bản nháp ở trên trình duyệt này và chưa được gửi.', 'Saved in this browser only. Nothing was sent.')}</p>
    </div>
    <button className="button button-primary" onClick={close}>{t('Xong','Done')}</button>
  </div>

  return <form className="account-body" onSubmit={submit}>
    <fieldset disabled={busy}>
      <legend className="mb-2 font-semibold">{t('Bạn muốn chia sẻ điều gì?', 'What’s on your mind?')}</legend>
      <div className="feedback-types">
        {(Object.keys(feedbackTypes) as Feedback['category'][]).map((key) => {
          const [vi,en,icon] = feedbackTypes[key]
          return <button type="button" key={key} aria-pressed={key === draft.category} onClick={() => change({category:key})}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon}/></svg>{t(vi,en)}
          </button>
        })}
      </div>
    </fieldset>
    <label className="grid gap-2">
      <span className="font-semibold">{t('Nội dung','Message')}</span>
      <textarea className="field w-full py-3" rows={5} maxLength={1500} required disabled={busy} value={draft.message}
        placeholder={draft.category === 'bug' ? t('Bạn đã làm gì? Lỗi xảy ra ở bước nào?', 'What did you try, and what happened?') : t('Chia sẻ thêm với chúng tôi…','Tell us a little more…')}
        onChange={(e) => change({message:e.target.value})}/>
      <span aria-hidden="true" className="muted text-right text-xs tabular-nums">{draft.message.length} / 1500</span>
    </label>
    <p className="muted">{storage.isLocal ? t('Chế độ cục bộ chỉ lưu bản nháp trên thiết bị này.', 'Local mode saves a draft on this device only.') :
      t(`Chỉ đội ngũ ứng dụng nhận được góp ý kèm hồ sơ @${profile.username}. Đừng gửi mã hồ sơ hoặc liên kết nhóm.`,
        `Only the app team receives this with your profile @${profile.username}. Leave out recovery codes and invite links.`)}</p>
    {hasCode && <p role="alert" className="text-[var(--busy)]">{t('Hãy xóa mã hồ sơ riêng tư trước khi tiếp tục.', 'Remove your private recovery code first.')}</p>}
    {status === 'error' && <p role="alert" className="text-[var(--busy)]">{t('Chưa lưu được góp ý. Hãy thử lại.', 'Couldn’t save your feedback. Please try again.')}</p>}
    {status === 'limited' && <p role="alert" className="text-[var(--busy)]">{t('Tối đa 5 góp ý mỗi giờ. Hãy thử lại sau.', 'Limit of five messages per hour. Try again later.')}</p>}
    <button type="submit" className="button button-primary" disabled={!draft.message.trim() || hasCode || busy}>
      {busy ? t('Đang lưu…','Saving…') : storage.isLocal ? t('Lưu bản nháp','Save draft') : t('Gửi góp ý','Send feedback')}
    </button>
  </form>
}
