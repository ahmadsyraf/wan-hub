import { useState } from 'react'

// The first paint is themed by the inline script in index.html; keep the key and rule in step with it.
const KEY = 'wan.theme'

/** Light/dark switch. With no saved choice the device setting decides; a tap saves the choice on this device. */
export function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  const toggle = () => {
    const next = !dark
    document.documentElement.classList.toggle('dark', next)
    localStorage.setItem(KEY, next ? 'dark' : 'light')
    setDark(next)
  }
  return { dark, toggle }
}
