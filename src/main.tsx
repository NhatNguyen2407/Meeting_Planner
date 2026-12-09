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
      <header className="site-header">
        <div className="shell site-header-inner">
          <Link to="/" className="brand">
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <rect x="4" y="6" width="16" height="15" rx="3" /><path d="M8 3.5v5m8-5v5M4 11h16m-11 4 2 2 4-4" />
              </svg>
            </span>
            <span>Hangout Planner</span>
          </Link>
          <ThemeToggle />
        </div>
      </header>
      {storage.isLocal && (
        <div className="shell">
          <p role="status" className="local-banner">
            <span aria-hidden="true" className="local-dot" />
            <span><strong>Chế độ cục bộ</strong><span className="local-separator" aria-hidden="true"> · </span>Dữ liệu không đồng bộ giữa các thiết bị.<span lang="en" className="local-detail"> Local mode: data does not sync across devices.</span></span>
          </p>
        </div>
      )}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/g/:id" element={<Group />} />
        <Route path="*" element={<main className="shell py-10"><section className="panel p-6"><h1 className="section-title">Không tìm thấy trang</h1><Link className="button mt-4" to="/">Về trang chủ</Link></section></main>} />
      </Routes>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>)
