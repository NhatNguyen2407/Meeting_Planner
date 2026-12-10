import { createContext, useContext } from 'react'

export type Theme = 'light' | 'dark' | 'system'
export type Language = 'vi' | 'en'

const themeKey = 'hangout-planner:theme'
const languageKey = 'hangout-planner:language'
const locales = { vi: 'vi-VN', en: 'en-US' } as const

export const LanguageContext = createContext<{
  language: Language
  setLanguage: (language: Language) => void
}>({ language: 'vi', setLanguage: () => {} })

const vietnamese = (vi: string, _en: string) => vi
const english = (_vi: string, en: string) => en

export function useLanguage() {
  const { language, setLanguage } = useContext(LanguageContext)
  return { language, setLanguage, locale: locales[language], t: language === 'vi' ? vietnamese : english }
}

export function getLanguage(): Language {
  try {
    if (localStorage.getItem(languageKey) === 'en') return 'en'
  } catch {
    // The default still works when browser storage is unavailable.
  }
  return 'vi'
}

export function applyLanguage(language: Language) {
  document.documentElement.lang = language
  try {
    localStorage.setItem(languageKey, language)
  } catch {
    // The current page can still apply the selected language.
  }
}

export function getTheme(): Theme {
  try {
    const value = localStorage.getItem(themeKey)
    if (value === 'dark' || value === 'light') return value
  } catch {
    // System preference still works when browser storage is unavailable.
  }
  return 'system'
}

export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(themeKey, theme)
  } catch {
    // The current page can still apply the selected theme.
  }
}

export function applyTheme(theme: Theme) {
  const system = window.matchMedia('(prefers-color-scheme: dark)')
  const update = () => {
    const dark = theme === 'dark' || (theme === 'system' && system.matches)
    document.documentElement.classList.toggle('dark', dark)
  }
  update()
  if (theme === 'system') system.addEventListener('change', update)
  return () => system.removeEventListener('change', update)
}
