import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import ThemeToggle from './components/ThemeToggle'
import { storage } from './lib/storage'
import Home from './pages/Home'
import Group from './pages/Group'
import './index.css'

function App() {
  return (
    <>
      <a href="#main-content" className="skip-link">Đến nội dung</a>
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
          <ThemeToggle />
        </div>
      </header>
      {storage.isLocal && (
        <div className="local-banner">
          <div className="shell local-banner-inner" role="status">
            <span className="local-label">Chế độ cục bộ</span>
            <span lang="en">Local mode: data does not sync across devices.</span>
          </div>
        </div>
      )}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/g/:id" element={<Group />} />
        <Route path="*" element={<main id="main-content" tabIndex={-1} className="shell py-10"><h1 className="section-title">Không tìm thấy trang</h1><Link className="button mt-4" to="/">Về trang chủ</Link></main>} />
      </Routes>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>)
