import { useLayoutEffect, useState } from 'react'
import { applyTheme, getTheme, setTheme, useLanguage, type Theme } from '../lib/theme'

const options = [
  { value: 'light', vi: 'Sáng', en: 'Light' },
  { value: 'dark', vi: 'Tối', en: 'Dark' },
  { value: 'system', vi: 'Hệ thống', en: 'System' },
] as const

export default function ThemeToggle() {
  const { t } = useLanguage()
  const [theme, updateTheme] = useState(getTheme)
  useLayoutEffect(() => applyTheme(theme), [theme])

  return (
    <label className="preference-control">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19" />
      </svg>
      <span className="sr-only">{t('Giao diện', 'Theme')}</span>
      <select value={theme} onChange={(event) => {
        const selected = event.currentTarget.value as Theme
        setTheme(selected)
        updateTheme(selected)
      }}>
        {options.map(({ value, vi, en }) => <option key={value} value={value}>{t(vi, en)}</option>)}
      </select>
    </label>
  )
}
