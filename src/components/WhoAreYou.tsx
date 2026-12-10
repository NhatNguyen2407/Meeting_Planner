import { useState, type CSSProperties, type FormEvent } from 'react'
import type { Member } from '../lib/storage'
import { useLanguage } from '../lib/theme'

type Props = {
  members: Member[]
  onSelect: (id: string) => void
  onAdd: (name: string) => Promise<void>
  onCancel?: () => void
}

export function MemberAvatar({ member, className = '' }: { member: Pick<Member, 'name' | 'color'>; className?: string }) {
  const initials = member.name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0] ?? '').join('').toUpperCase()

  return <span className={`avatar ${className}`} aria-hidden="true" style={{ '--member-color': member.color } as CSSProperties}>{initials}</span>
}

export default function WhoAreYou({ members, onSelect, onAdd, onCancel }: Props) {
  const { t } = useLanguage()
  const [name, setName] = useState('')
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState(false)

  async function addPerson(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = name.trim()
    if (!value || adding) return
    setAdding(true)
    setError(false)
    try {
      await onAdd(value)
    } catch {
      setError(true)
    } finally {
      setAdding(false)
    }
  }

  return (
    <section className="panel identity-panel" aria-labelledby="identity-heading">
      <h2 className="section-title" id="identity-heading">{t('Bạn là ai?', 'Who are you?')}</h2>
      {members.length > 0 && (
        <ul className="identity-list">
          {members.map((member) => (
            <li key={member.id}>
              <button type="button" className="button identity-person" onClick={() => onSelect(member.id)} disabled={adding}>
                <MemberAvatar member={member} />
                <span className="min-w-0 break-words">{member.name}</span>
                <span className="identity-chevron" aria-hidden="true">›</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="identity-form" onSubmit={addPerson}>
        <label htmlFor="person-name" className="block text-sm font-semibold">{t('Tên của bạn', 'Your name')}</label>
        <div className="create-form-row">
          <input className="field w-full" id="person-name" value={name} onChange={(event) => setName(event.currentTarget.value)} autoComplete="nickname" maxLength={80} required />
          <button className="button button-primary" type="submit" disabled={adding || !name.trim()}>{adding ? t('Đang thêm…', 'Adding…') : t('Thêm tên', 'Add name')}</button>
        </div>
        {error && <p role="alert" className="text-sm text-[var(--busy)]">{t('Chưa thêm được tên. Vui lòng thử lại.', 'Couldn’t add your name. Please try again.')}</p>}
      </form>
      {onCancel && <button className="button mt-4" type="button" onClick={onCancel} disabled={adding}>{t('Hủy', 'Cancel')}</button>}
    </section>
  )
}
