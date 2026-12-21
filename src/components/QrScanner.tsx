// Live camera QR scanner (getUserMedia + jsQR). No gallery, no file picker, no photo upload.
// The camera stops as soon as a code is read, or when the scanner closes.
import jsQR from 'jsqr'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'

export function QrScanner({ onResult, onCancel, demoToken }: { onResult: (text: string) => void; onCancel: () => void; demoToken?: string | null }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)
  const done = useRef(false)
  const cb = useRef(onResult)
  useEffect(() => {
    cb.current = onResult
  })

  useEffect(() => {
    let stream: MediaStream | null = null
    let raf = 0
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const stop = () => {
      cancelAnimationFrame(raf)
      stream?.getTracks().forEach((t) => t.stop())
      stream = null
    }
    const tick = () => {
      const v = video.current
      if (!v || done.current) return
      if (v.readyState === v.HAVE_ENOUGH_DATA && ctx) {
        // Scan a downscaled frame: fast enough on low-end phones.
        const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight))
        canvas.width = Math.round(v.videoWidth * scale)
        canvas.height = Math.round(v.videoHeight * scale)
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })
        if (code?.data) {
          done.current = true
          stop()
          cb.current(code.data)
          return
        }
      }
      raf = requestAnimationFrame(tick)
    }
    ;(async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('This browser cannot open the camera. Send a manual request instead.')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (done.current) return stop()
        const v = video.current!
        v.srcObject = stream
        v.setAttribute('playsinline', 'true') // iPhone: stay inline, not fullscreen
        await v.play()
        raf = requestAnimationFrame(tick)
      } catch (e) {
        const name = (e as DOMException)?.name
        setError(
          name === 'NotAllowedError'
            ? 'Camera permission is blocked. Allow the camera for this site in your browser settings, then try again.'
            : name === 'NotFoundError'
              ? 'No camera found on this device.'
              : 'Could not open the camera. Close other apps using it and try again.',
        )
      }
    })()
    return () => {
      done.current = true
      stop()
    }
  }, [])

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-2xl bg-black">
        <video ref={video} muted playsInline className="aspect-square w-full object-cover" />
        <div className="pointer-events-none absolute inset-[18%] rounded-2xl border-4 border-brand" />
      </div>
      {error ? <p className="text-sm text-red-700">{error}</p> : <p className="text-center text-sm text-foreground/60">Point the camera at the office QR poster.</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        {demoToken !== undefined && (
          <Button variant="outline" onClick={() => { done.current = true; onResult(demoToken ?? 'no-qr-generated') }}>
            Demo only: pretend I scanned the office QR
          </Button>
        )}
      </div>
    </div>
  )
}
