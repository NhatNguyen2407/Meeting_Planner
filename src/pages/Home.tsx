import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { storage } from '../lib/storage'
import { useLanguage } from '../lib/theme'

export default function Home() {
  const { t } = useLanguage()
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
      <section className="panel home-panel" aria-labelledby="home-title">
        <header className="home-intro">
          <h1 id="home-title" className="home-title">{t('Lên lịch cùng bạn bè', 'Plan a hangout')}</h1>
          <p className="home-description">{t('Chia sẻ giờ rảnh và tìm thời gian phù hợp cho cả nhóm.', 'Share when you’re free and find a time that works for everyone.')}</p>
        </header>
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
      </section>
    </main>
  )
}
