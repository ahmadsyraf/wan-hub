import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
}

const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent)

/** Android/Chrome: install button. iOS Safari: short Add to Home Screen guide. */
export function InstallPrompt() {
  const [evt, setEvt] = useState<BeforeInstallPromptEvent | null>(null)
  const [hidden, setHidden] = useState(() => localStorage.getItem('wanhub-install-hidden') === '1')

  useEffect(() => {
    const h = (e: Event) => {
      e.preventDefault()
      setEvt(e as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', h)
    return () => window.removeEventListener('beforeinstallprompt', h)
  }, [])

  if (hidden || isStandalone() || (!evt && !isIOS())) return null
  const hide = () => {
    localStorage.setItem('wanhub-install-hidden', '1')
    setHidden(true)
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-brand/30 p-4 text-sm">
      <div>
        <div className="font-semibold">Install HUB on this phone</div>
        {evt ? <div>Open it like an app from your home screen.</div> : <div>In Safari, tap Share, then “Add to Home Screen”.</div>}
      </div>
      <div className="flex gap-2">
        {evt && <Button onClick={() => void evt.prompt().then(() => setEvt(null))}>Install</Button>}
        <Button variant="ghost" onClick={hide}>
          Not now
        </Button>
      </div>
    </div>
  )
}
