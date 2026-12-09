export type Theme = 'light' | 'dark' | 'system'

const themeKey = 'hangout-planner:theme'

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
