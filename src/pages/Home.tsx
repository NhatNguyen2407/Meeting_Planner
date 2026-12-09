import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { storage } from '../lib/storage'

const illustratedDays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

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
    <main className="shell home-main">
      <div className="home-hero">
        <div className="home-copy">
          <h1>Tìm ngày rảnh.<br /><em>Hẹn nhau thôi!</em></h1>
          <p className="home-description">Cùng chia sẻ giờ rảnh, tìm khung giờ hợp với cả nhóm và chốt kèo gặp mặt.</p>
          <form className="panel create-form" onSubmit={createGroup}>
            <label htmlFor="group-name" className="block text-sm font-semibold">Tên nhóm</label>
            <div className="create-form-row">
              <input id="group-name" className="field w-full" value={name} onChange={(event) => setName(event.currentTarget.value)} placeholder="Ví dụ: Hội cà phê cuối tuần" maxLength={80} required />
              <button type="submit" className="button button-primary" disabled={creating || !name.trim()}>
                {creating ? 'Đang tạo…' : 'Tạo nhóm'}
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 12.5 12 4m-6 0h6v6" /></svg>
              </button>
            </div>
            {error && <p role="alert" className="mt-3 text-sm text-[var(--busy)]">Chưa tạo được nhóm. Vui lòng thử lại.</p>}
          </form>
        </div>
        <div className="home-illustration" aria-hidden="true">
          <div className="illustration-orbit" />
          <span className="illustration-spark illustration-spark-top">✦</span>
          <span className="illustration-spark illustration-spark-bottom">✧</span>
          <div className="illustration-calendar">
            <div className="illustration-calendar-head"><span /><span /></div>
            <div className="illustration-calendar-days">
              {illustratedDays.map((day, index) => <span key={index}>{day}</span>)}
            </div>
            <div className="illustration-calendar-grid">
              {Array.from({ length: 28 }, (_, index) => <i key={index} className={index === 18 ? 'illustration-picked' : [10, 11, 17, 19, 25].includes(index) ? 'illustration-marked' : undefined}>{index === 18 ? '✓' : ''}</i>)}
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
