import { useState, type FormEvent } from 'react'
import type { Member } from '../lib/storage'

type Props = {
  members: Member[]
  onSelect: (id: string) => void
  onAdd: (name: string) => Promise<void>
  onCancel?: () => void
}

export default function WhoAreYou({ members, onSelect, onAdd, onCancel }: Props) {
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
      <h2 className="section-title" id="identity-heading">Bạn là ai?</h2>
      <p className="muted mt-2 text-sm">{members.length > 0 ? 'Chọn tên của bạn hoặc thêm tên mới.' : 'Thêm tên để bắt đầu chia sẻ lịch rảnh với nhóm.'}</p>
      {members.length > 0 && (
        <ul className="identity-list">
          {members.map((member) => (
            <li key={member.id}>
              <button type="button" className="button identity-person" onClick={() => onSelect(member.id)} disabled={adding}>
                <span className="avatar" aria-hidden="true" style={{ backgroundColor: member.color }} />
                <span className="min-w-0 break-words">{member.name}</span>
                <span className="identity-chevron" aria-hidden="true">›</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="identity-form" onSubmit={addPerson}>
        <label htmlFor="person-name" className="block text-sm font-semibold">Tên của bạn</label>
        <div className="create-form-row">
          <input className="field w-full" id="person-name" value={name} onChange={(event) => setName(event.currentTarget.value)} placeholder="Nhập tên" maxLength={80} required />
          <button className="button button-primary" type="submit" disabled={adding || !name.trim()}>{adding ? 'Đang thêm…' : 'Thêm tên'}</button>
        </div>
        {error && <p role="alert" className="text-sm text-[var(--busy)]">Chưa thêm được tên. Vui lòng thử lại.</p>}
      </form>
      {onCancel && <button className="button mt-4" type="button" onClick={onCancel} disabled={adding}>Hủy</button>}
    </section>
  )
}
