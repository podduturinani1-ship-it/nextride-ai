import { useCallback, useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { ArrowLeft, Loader2, LocateFixed } from 'lucide-react'
import { locationApi } from '../../services/locationApi'
import type { LocationPoint } from '../../types'
import {
  HYDERABAD_CENTER,
  SERVICE_AREA_MESSAGE,
  isInHyderabadServiceArea,
} from '../../utils/serviceArea'
import { Button } from '../common/Button'
import { createCurrentLocationIcon } from './mapIcons'

interface LocationSelectionMapProps {
  target: 'pickup' | 'destination'
  initialPoint?: LocationPoint | null
  currentLocation?: { lat: number; lng: number } | null
  onConfirm: (point: LocationPoint) => void
  onCancel: () => void
}

export function LocationSelectionMap({
  target,
  initialPoint,
  currentLocation,
  onConfirm,
  onCancel,
}: LocationSelectionMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const debounceRef = useRef<number | null>(null)

  const [centerPoint, setCenterPoint] = useState<[number, number]>(() => {
    if (initialPoint && isInHyderabadServiceArea(initialPoint.lat, initialPoint.lng)) {
      return [initialPoint.lat, initialPoint.lng]
    }
    if (currentLocation && isInHyderabadServiceArea(currentLocation.lat, currentLocation.lng)) {
      return [currentLocation.lat, currentLocation.lng]
    }
    return HYDERABAD_CENTER
  })
  const [address, setAddress] = useState<string>(initialPoint?.address || 'Move map to choose location')
  const [resolving, setResolving] = useState(false)
  const [outOfArea, setOutOfArea] = useState(false)

  const resolveCenter = useCallback(async (lat: number, lng: number) => {
    setCenterPoint([lat, lng])
    if (!isInHyderabadServiceArea(lat, lng)) {
      setOutOfArea(true)
      setResolving(false)
      setAddress(SERVICE_AREA_MESSAGE)
      return
    }
    setOutOfArea(false)
    setResolving(true)
    try {
      const rev = await locationApi.reverse(lat, lng)
      if (rev.result.in_service_area === false) {
        setOutOfArea(true)
        setAddress(SERVICE_AREA_MESSAGE)
      } else {
        setAddress(rev.result.short_name || rev.result.display_name || 'Selected Hyderabad location')
      }
    } catch {
      setAddress('Selected point in Hyderabad')
    } finally {
      setResolving(false)
    }
  }, [])

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const map = L.map(containerRef.current, {
      center: centerPoint,
      zoom: 15,
      minZoom: 10,
      maxZoom: 19,
      zoomControl: false,
    })

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
      className: 'nr-map-tiles',
    }).addTo(map)

    L.control.zoom({ position: 'bottomright' }).addTo(map)

    if (currentLocation && isInHyderabadServiceArea(currentLocation.lat, currentLocation.lng)) {
      L.marker([currentLocation.lat, currentLocation.lng], {
        icon: createCurrentLocationIcon(),
      }).addTo(map)
    }

    map.on('moveend', () => {
      const c = map.getCenter()
      if (debounceRef.current) window.clearTimeout(debounceRef.current)
      debounceRef.current = window.setTimeout(() => {
        void resolveCenter(c.lat, c.lng)
      }, 280)
    })

    mapRef.current = map
    void resolveCenter(centerPoint[0], centerPoint[1])

    const timer = window.setTimeout(() => map.invalidateSize(), 150)
    return () => {
      window.clearTimeout(timer)
      if (debounceRef.current) window.clearTimeout(debounceRef.current)
      map.remove()
      mapRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const recenterToGps = () => {
    if (!mapRef.current) return
    if (currentLocation && isInHyderabadServiceArea(currentLocation.lat, currentLocation.lng)) {
      mapRef.current.setView([currentLocation.lat, currentLocation.lng], 16, { animate: true })
    } else {
      mapRef.current.setView(HYDERABAD_CENTER, 13, { animate: true })
    }
  }

  return (
    <div className="fixed inset-0 z-[920] flex flex-col bg-[var(--nr-bg)]">
      {/* Map canvas */}
      <div className="relative flex-1">
        <div ref={containerRef} className="h-full w-full" aria-label="Select location on map" />

        {/* Back button */}
        <button
          type="button"
          onClick={onCancel}
          aria-label="Back to planner"
          className="absolute left-4 top-4 z-[500] flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--nr-map-chrome-border)] bg-[var(--nr-map-chrome)] text-[var(--nr-text)] shadow-[var(--nr-shadow-float)] transition-colors hover:bg-[var(--nr-map-chrome-hover)]"
        >
          <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.5} />
        </button>

        {/* Recenter button */}
        <button
          type="button"
          onClick={recenterToGps}
          aria-label="Recenter to current location"
          className="absolute right-4 top-4 z-[500] flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--nr-map-chrome-border)] bg-[var(--nr-map-chrome)] text-[var(--nr-text)] shadow-[var(--nr-shadow-float)] transition-colors hover:bg-[var(--nr-map-chrome-hover)]"
        >
          <LocateFixed className="h-[18px] w-[18px]" strokeWidth={1.5} />
        </button>

        {/* Fixed center pin */}
        <div className="pointer-events-none absolute inset-0 z-[450] flex items-center justify-center">
          <div className="-translate-y-4 flex flex-col items-center">
            <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-[var(--nr-accent-fg)] bg-[var(--nr-accent)] shadow-[var(--nr-shadow-float)]">
              <span
                className={`h-2.5 w-2.5 ${
                  target === 'pickup' ? 'rounded-full bg-[#4cc38a]' : 'rounded-xs bg-[#e5484d]'
                }`}
              />
            </div>
            <div className="h-3.5 w-0.5 bg-[var(--nr-accent)]" />
            <div className="h-1.5 w-3 rounded-full bg-black/40" />
          </div>
        </div>
      </div>

      {/* Confirmation bottom sheet */}
      <div className="border-t border-[var(--nr-border)] bg-[var(--nr-card)] px-5 pb-6 pt-4 shadow-[var(--nr-shadow-panel)]">
        <div className="mx-auto max-w-lg space-y-4">
          <div className="mx-auto h-1 w-10 rounded-full bg-[var(--nr-border-strong)]" />
          <div>
            <p className="text-xs font-medium text-[var(--nr-muted)]">
              Set {target === 'pickup' ? 'pickup location' : 'destination'}
            </p>
            <div className="mt-1.5 flex items-center gap-2">
              {resolving && (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--nr-muted)]" strokeWidth={1.5} />
              )}
              <p
                className={`text-base font-medium leading-snug ${
                  outOfArea ? 'text-[var(--nr-warning-text)]' : 'text-[var(--nr-text)]'
                }`}
              >
                {address}
              </p>
            </div>
          </div>

          <Button
            size="lg"
            fullWidth
            disabled={resolving || outOfArea}
            onClick={() =>
              onConfirm({
                address,
                lat: centerPoint[0],
                lng: centerPoint[1],
              })
            }
          >
            Confirm {target === 'pickup' ? 'pickup' : 'destination'}
          </Button>
        </div>
      </div>
    </div>
  )
}
