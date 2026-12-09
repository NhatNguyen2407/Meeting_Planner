import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { storage } from '../lib/storage'

export default function Home() {
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState(false)
  const navigate = useNavigate()

  async function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const groupName = name.trim()
    if (!groupName || creating) return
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

  return (
    <main id="main-content" tabIndex={-1} className="shell home-main">
      <header>
        <h1 className="home-title">Lên lịch cùng bạn bè</h1>
        <p className="home-description">Chia sẻ giờ rảnh và tìm thời gian phù hợp cho cả nhóm.</p>
      </header>
      <form className="panel create-form" onSubmit={createGroup}>
        <label htmlFor="group-name" className="block text-sm font-semibold">Tên nhóm</label>
        <div className="create-form-row">
          <input id="group-name" className="field w-full" value={name} onChange={(event) => setName(event.currentTarget.value)} placeholder="Hội cà phê cuối tuần" maxLength={80} required />
          <button type="submit" className="button button-primary" disabled={creating || !name.trim()}>
            {creating ? 'Đang tạo…' : 'Tạo nhóm'}
          </button>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-[var(--busy)]">Chưa tạo được nhóm. Vui lòng thử lại.</p>}
      </form>
    </main>
  )
}
