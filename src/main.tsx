import { lazy, StrictMode, Suspense, useEffect, useLayoutEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import ThemeToggle from './components/ThemeToggle'
import { AccountActions } from './components/WhoAreYou'
import { storage, type Profile } from './lib/storage'
import { applyLanguage, getLanguage, LanguageContext, useLanguage } from './lib/theme'
import Home from './pages/Home'
import './index.css'

const Group = lazy(() => import('./pages/Group'))

function LanguageToggle() {
  const { language, setLanguage, t } = useLanguage()

  return (
    <label className="preference-control">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" /><path d="M3 12h18m-9-9a16 16 0 0 1 0 18m0-18a16 16 0 0 0 0 18" />
      </svg>
      <span className="sr-only">{t('Ngôn ngữ', 'Language')}</span>
      <select value={language} onChange={(event) => setLanguage(event.currentTarget.value === 'en' ? 'en' : 'vi')}>
        <option value="vi" lang="vi">Tiếng Việt</option>
        <option value="en" lang="en">English</option>
      </select>
    </label>
  )
}

function App() {
  const { t } = useLanguage()
  const [profile, setProfile] = useState<Profile | null>(storage.getProfile)
  useEffect(() => storage.watchProfile(setProfile), [])

  return (
    <>
      <a href="#main-content" className="skip-link">{t('Đến nội dung', 'Skip to content')}</a>
      <header className="site-header">
        <div className="shell site-header-inner">
          <Link to="/" className="brand">
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3.5" y="5.5" width="17" height="15" rx="3" /><path d="M8 3.5v4m8-4v4M3.5 10.5h17m-11.5 5 2 2 4-4" />
              </svg>
            </span>
            <span>Hangout Planner</span>
          </Link>
          <div className="header-controls">
            <AccountActions key={profile?.id ?? 'guest'} profile={profile} />
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </div>
      </header>
      {storage.isLocal && (
        <div className="local-banner">
          <div className="shell local-banner-inner" role="status">
            <span>{t('Chế độ cục bộ: dữ liệu không đồng bộ giữa các thiết bị.', 'Local mode: data does not sync across devices.')}</span>
          </div>
        </div>
      )}
      <Routes key={profile?.id ?? 'guest'}>
        <Route path="/" element={<Home profile={profile} onProfile={setProfile} />} />
        <Route path="/g/:id" element={
          <Suspense fallback={<main id="main-content" className="shell py-10" role="status">{t('Đang mở nhóm…', 'Opening group…')}</main>}>
            <Group profile={profile} onProfile={setProfile} />
          </Suspense>
        } />
        <Route path="*" element={<main id="main-content" tabIndex={-1} className="shell py-10"><h1 className="section-title">{t('Không tìm thấy trang', 'Page not found')}</h1><Link className="button mt-4" to="/">{t('Về trang chủ', 'Back to home')}</Link></main>} />
      </Routes>
    </>
  )
}

function Root() {
  const [language, setLanguage] = useState(getLanguage)
  useLayoutEffect(() => applyLanguage(language), [language])

  return (
    <LanguageContext.Provider value={{ language, setLanguage }}>
      <BrowserRouter><App /></BrowserRouter>
    </LanguageContext.Provider>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>)
