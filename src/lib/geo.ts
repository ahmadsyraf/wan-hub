// Reads the phone's location ONCE, only when the user presses a button. No watchPosition, no background tracking.
import type { GeoReading } from './attendance'

export class GeoError extends Error {}

export function getLocationOnce(timeoutMs = 20_000): Promise<GeoReading> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new GeoError('LOCATION_UNSUPPORTED: This browser cannot read your location. Send a manual request instead.'))
      return
    }
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      reject(new GeoError('LOCATION_UNSUPPORTED: Location needs a secure (https) connection.'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => {
        if (e.code === e.PERMISSION_DENIED)
          reject(new GeoError('LOCATION_DENIED: Location permission is blocked. Allow location for this site in your browser settings (on iPhone: Settings › Safari › Location), then try again, or send a manual request.'))
        else if (e.code === e.TIMEOUT) reject(new GeoError('LOCATION_TIMEOUT: Could not get your location in time. Try again near a window or outside.'))
        else reject(new GeoError('LOCATION_TIMEOUT: Your location is not available right now. Turn on location (GPS) and try again.'))
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    )
  })
}
