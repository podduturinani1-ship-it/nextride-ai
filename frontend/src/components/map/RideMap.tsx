import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { LocateFixed, Maximize2, Minimize2 } from 'lucide-react'
import type { LocationPoint, NearbyDriver } from '../../types'
import type { MetroPlanOption } from '../../types/metro'
import type { TwoStagePlanOption } from '../../types/twoStage'
import { isInHyderabadServiceArea } from '../../utils/serviceArea'
import {
  createCurrentLocationIcon,
  createDestinationIcon,
  createDriverIcon,
  createHubIcon,
  createNearbyVehicleIcon,
  createPickupIcon,
  createStationIcon,
} from './mapIcons'

interface RideMapProps {
  pickup?: LocationPoint | null
  destination?: LocationPoint | null
  currentLocation?: { lat: number; lng: number; accuracy?: number } | null
  driverLocation?: { lat: number; lng: number; label?: string } | null
  nearbyDrivers?: NearbyDriver[]
  routeCoordinates?: [number, number][]
  isFallbackRoute?: boolean
  metroPlan?: MetroPlanOption | null
  twoStagePlan?: TwoStagePlanOption | null
  onMapClick?: (lat: number, lng: number) => void
  onRecenter?: () => void
  className?: string
  clickHint?: string | null
  defaultCenter?: [number, number]
  defaultZoom?: number
  hideExpand?: boolean
}

// Default center: Hyderabad, Telangana, India (never world map)
const DEFAULT_CENTER: [number, number] = [17.385, 78.4867]
const DEFAULT_ZOOM = 13

export function RideMap({
  pickup,
  destination,
  currentLocation = null,
  driverLocation,
  nearbyDrivers,
  routeCoordinates,
  isFallbackRoute = false,
  metroPlan = null,
  twoStagePlan = null,
  onMapClick,
  onRecenter,
  className = 'h-[420px] w-full',
  clickHint,
  defaultCenter = DEFAULT_CENTER,
  defaultZoom = DEFAULT_ZOOM,
  hideExpand = false,
}: RideMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const pickupMarkerRef = useRef<L.Marker | null>(null)
  const destMarkerRef = useRef<L.Marker | null>(null)
  const currentMarkerRef = useRef<L.Marker | null>(null)
  const accuracyCircleRef = useRef<L.Circle | null>(null)
  const driverMarkerRef = useRef<L.Marker | null>(null)
  const routeLineRef = useRef<L.Polyline | null>(null)
  const overlayLayerRef = useRef<L.LayerGroup | null>(null)
  const nearbyLayerRef = useRef<L.LayerGroup | null>(null)
  const lastBoundsKeyRef = useRef<string>('')
  const latestBoundsRef = useRef<L.LatLngBounds | null>(null)
  const initialCenterRef = useRef<[number, number]>(defaultCenter)
  const initialZoomRef = useRef<number>(defaultZoom)
  const clickCallbackRef = useRef(onMapClick)
  const [expanded, setExpanded] = useState(false)

  clickCallbackRef.current = onMapClick

  // Initialize Leaflet ONCE; never let React overwrite containerRef's className!
  useEffect(() => {
    const el = containerRef.current
    if (!el || mapRef.current) return

    const [lat, lng] = initialCenterRef.current
    const safeCenter: [number, number] = isInHyderabadServiceArea(lat, lng)
      ? [lat, lng]
      : DEFAULT_CENTER

    const map = L.map(el, {
      center: safeCenter,
      zoom: initialZoomRef.current,
      minZoom: 10,
      maxZoom: 19,
      zoomControl: false,
    })

    // Primary reliable street map tiles (watermark-free OSM with crisp dark CSS theme)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
      className: 'nr-map-tiles',
    }).addTo(map)

    L.control.zoom({ position: 'bottomright' }).addTo(map)
    overlayLayerRef.current = L.layerGroup().addTo(map)
    nearbyLayerRef.current = L.layerGroup().addTo(map)

    map.on('click', (event: L.LeafletMouseEvent) => {
      if (clickCallbackRef.current) {
        clickCallbackRef.current(event.latlng.lat, event.latlng.lng)
      }
    })

    mapRef.current = map

    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false })
    })
    ro.observe(el)

    const initTimer = window.setTimeout(() => {
      map.invalidateSize({ animate: false })
      if (latestBoundsRef.current) {
        map.fitBounds(latestBoundsRef.current, { padding: [58, 58], maxZoom: 15, animate: false })
      }
    }, 180)

    return () => {
      window.clearTimeout(initTimer)
      ro.disconnect()
      map.remove()
      mapRef.current = null
      overlayLayerRef.current = null
      nearbyLayerRef.current = null
      pickupMarkerRef.current = null
      destMarkerRef.current = null
      currentMarkerRef.current = null
      accuracyCircleRef.current = null
      driverMarkerRef.current = null
      routeLineRef.current = null
    }
  }, [])

  // Refit cleanly when user expands or collapses the map
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const timer = window.setTimeout(() => {
      map.invalidateSize({ animate: false })
      if (latestBoundsRef.current) {
        map.fitBounds(latestBoundsRef.current, { padding: [60, 60], maxZoom: 15, animate: true })
      }
    }, 200)
    return () => window.clearTimeout(timer)
  }, [expanded])

  // Render markers and routes safely; avoid zoom jumps during live polling
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    const validPickup =
      pickup && isInHyderabadServiceArea(pickup.lat, pickup.lng) ? pickup : null
    const validDest =
      destination && isInHyderabadServiceArea(destination.lat, destination.lng)
        ? destination
        : null
    const validCurrent =
      currentLocation && isInHyderabadServiceArea(currentLocation.lat, currentLocation.lng)
        ? currentLocation
        : null
    const validDriver =
      driverLocation && isInHyderabadServiceArea(driverLocation.lat, driverLocation.lng)
        ? driverLocation
        : null

    // Blue current-location dot + accuracy ring
    if (validCurrent) {
      if (!currentMarkerRef.current) {
        currentMarkerRef.current = L.marker([validCurrent.lat, validCurrent.lng], {
          icon: createCurrentLocationIcon(),
          zIndexOffset: -50,
        })
          .bindPopup('<strong>Your location</strong>')
          .addTo(map)
      } else {
        currentMarkerRef.current.setLatLng([validCurrent.lat, validCurrent.lng])
      }
      if (accuracyCircleRef.current) {
        accuracyCircleRef.current.remove()
        accuracyCircleRef.current = null
      }
      if (validCurrent.accuracy && validCurrent.accuracy > 20 && validCurrent.accuracy <= 1500) {
        accuracyCircleRef.current = L.circle([validCurrent.lat, validCurrent.lng], {
          radius: validCurrent.accuracy,
          color: '#3B82F6',
          weight: 1,
          fillColor: '#3B82F6',
          fillOpacity: 0.12,
        }).addTo(map)
      }
    } else {
      currentMarkerRef.current?.remove()
      currentMarkerRef.current = null
      accuracyCircleRef.current?.remove()
      accuracyCircleRef.current = null
    }

    // Pickup marker (green)
    if (validPickup) {
      if (!pickupMarkerRef.current) {
        pickupMarkerRef.current = L.marker([validPickup.lat, validPickup.lng], {
          icon: createPickupIcon(),
          zIndexOffset: 200,
        })
          .bindPopup(`<strong>Pickup</strong><br/>${escapeHtml(validPickup.address)}`)
          .addTo(map)
      } else {
        pickupMarkerRef.current
          .setLatLng([validPickup.lat, validPickup.lng])
          .setPopupContent(`<strong>Pickup</strong><br/>${escapeHtml(validPickup.address)}`)
      }
    } else {
      pickupMarkerRef.current?.remove()
      pickupMarkerRef.current = null
    }

    // Destination marker (red)
    if (validDest) {
      if (!destMarkerRef.current) {
        destMarkerRef.current = L.marker([validDest.lat, validDest.lng], {
          icon: createDestinationIcon(),
          zIndexOffset: 200,
        })
          .bindPopup(`<strong>Destination</strong><br/>${escapeHtml(validDest.address)}`)
          .addTo(map)
      } else {
        destMarkerRef.current
          .setLatLng([validDest.lat, validDest.lng])
          .setPopupContent(`<strong>Destination</strong><br/>${escapeHtml(validDest.address)}`)
      }
    } else {
      destMarkerRef.current?.remove()
      destMarkerRef.current = null
    }

    // Driver marker (actual backend coordinates only)
    if (validDriver) {
      if (!driverMarkerRef.current) {
        driverMarkerRef.current = L.marker([validDriver.lat, validDriver.lng], {
          icon: createDriverIcon(),
          zIndexOffset: 300,
        })
          .bindPopup(
            `<strong>Driver</strong><br/>${escapeHtml(validDriver.label || 'Assigned driver location')}`
          )
          .addTo(map)
      } else {
        driverMarkerRef.current
          .setLatLng([validDriver.lat, validDriver.lng])
          .setPopupContent(
            `<strong>Driver</strong><br/>${escapeHtml(validDriver.label || 'Assigned driver location')}`
          )
      }
    } else {
      driverMarkerRef.current?.remove()
      driverMarkerRef.current = null
    }

    // Clear previous routes
    routeLineRef.current?.remove()
    routeLineRef.current = null
    overlayLayerRef.current?.clearLayers()

    const boundsPoints: [number, number][] = []
    if (validPickup) boundsPoints.push([validPickup.lat, validPickup.lng])
    if (validDest) boundsPoints.push([validDest.lat, validDest.lng])
    if (validDriver) boundsPoints.push([validDriver.lat, validDriver.lng])

    const layer = overlayLayerRef.current
    let modeKey = 'none'

    if (twoStagePlan && layer && validPickup && validDest) {
      modeKey = `ts-${twoStagePlan.intermediate_point.id}`
      const hub = twoStagePlan.intermediate_point
      const s1Coords = twoStagePlan.stage_1.route.coordinates
      if (s1Coords && s1Coords.length > 1) {
        L.polyline(s1Coords, { color: '#60A5FA', weight: 5, opacity: 0.95 })
          .bindTooltip('Stage 1: Pickup → Transfer hub', { sticky: true })
          .addTo(layer)
        s1Coords.forEach((pt) => {
          if (isInHyderabadServiceArea(pt[0], pt[1])) boundsPoints.push(pt)
        })
      } else {
        L.polyline(
          [
            [twoStagePlan.stage_1.pickup.lat, twoStagePlan.stage_1.pickup.lng],
            [hub.lat, hub.lng],
          ],
          { color: '#60A5FA', weight: 3.5, opacity: 0.85, dashArray: '6, 6' }
        )
          .bindTooltip('Stage 1 (approximate straight-line fallback)', { sticky: true })
          .addTo(layer)
      }

      const s2Coords = twoStagePlan.stage_2.route.coordinates
      if (s2Coords && s2Coords.length > 1) {
        L.polyline(s2Coords, { color: '#A78BFA', weight: 5, opacity: 0.95 })
          .bindTooltip('Stage 2: Transfer hub → Final destination', { sticky: true })
          .addTo(layer)
        s2Coords.forEach((pt) => {
          if (isInHyderabadServiceArea(pt[0], pt[1])) boundsPoints.push(pt)
        })
      } else {
        L.polyline(
          [
            [hub.lat, hub.lng],
            [twoStagePlan.stage_2.destination.lat, twoStagePlan.stage_2.destination.lng],
          ],
          { color: '#A78BFA', weight: 3.5, opacity: 0.85, dashArray: '6, 6' }
        )
          .bindTooltip('Stage 2 (approximate straight-line fallback)', { sticky: true })
          .addTo(layer)
      }

      L.marker([hub.lat, hub.lng], { icon: createHubIcon(), zIndexOffset: 250 })
        .bindPopup(`<strong>Transfer Point (NOT final stop)</strong><br/>${escapeHtml(hub.name)}`)
        .addTo(layer)
      boundsPoints.push([hub.lat, hub.lng])
    } else if (metroPlan && layer && validPickup && validDest) {
      modeKey = `metro-${metroPlan.origin_station.id}-${metroPlan.destination_station.id}`
      const fmCoords = metroPlan.first_mile.route.coordinates
      if (fmCoords && fmCoords.length > 1) {
        L.polyline(fmCoords, { color: '#60A5FA', weight: 4.5, opacity: 0.95 }).addTo(layer)
        fmCoords.forEach((pt) => {
          if (isInHyderabadServiceArea(pt[0], pt[1])) boundsPoints.push(pt)
        })
      } else {
        L.polyline(
          [
            [metroPlan.first_mile.pickup.lat, metroPlan.first_mile.pickup.lng],
            [metroPlan.origin_station.lat, metroPlan.origin_station.lng],
          ],
          { color: '#60A5FA', weight: 3.5, opacity: 0.82, dashArray: '6, 6' }
        ).addTo(layer)
      }

      metroPlan.metro.segments.forEach((seg) => {
        L.polyline(seg.coordinates, {
          color: seg.color,
          weight: 5,
          opacity: 0.95,
          dashArray: '10, 7',
        })
          .bindTooltip(
            `${seg.line_name}: ${seg.from_station} → ${seg.to_station} (schematic connection)`,
            { sticky: true }
          )
          .addTo(layer)
        seg.coordinates.forEach((pt) => {
          if (isInHyderabadServiceArea(pt[0], pt[1])) boundsPoints.push(pt)
        })
      })

      const lmCoords = metroPlan.last_mile.route.coordinates
      if (lmCoords && lmCoords.length > 1) {
        L.polyline(lmCoords, { color: '#39B978', weight: 4.5, opacity: 0.95 }).addTo(layer)
        lmCoords.forEach((pt) => {
          if (isInHyderabadServiceArea(pt[0], pt[1])) boundsPoints.push(pt)
        })
      } else {
        L.polyline(
          [
            [metroPlan.destination_station.lat, metroPlan.destination_station.lng],
            [metroPlan.last_mile.destination.lat, metroPlan.last_mile.destination.lng],
          ],
          { color: '#39B978', weight: 3.5, opacity: 0.85, dashArray: '6, 6' }
        ).addTo(layer)
      }

      const originColor = metroPlan.metro.segments[0]?.color || '#EF4444'
      const destColor =
        metroPlan.metro.segments[metroPlan.metro.segments.length - 1]?.color || '#3B82F6'

      L.marker([metroPlan.origin_station.lat, metroPlan.origin_station.lng], {
        icon: createStationIcon(originColor),
        zIndexOffset: 240,
      })
        .bindPopup(
          `<strong>Origin Metro Station</strong><br/>${escapeHtml(metroPlan.origin_station.name)}`
        )
        .addTo(layer)

      L.marker([metroPlan.destination_station.lat, metroPlan.destination_station.lng], {
        icon: createStationIcon(destColor),
        zIndexOffset: 240,
      })
        .bindPopup(
          `<strong>Destination Metro Station</strong><br/>${escapeHtml(metroPlan.destination_station.name)}`
        )
        .addTo(layer)

      metroPlan.metro.interchanges.forEach((st) => {
        L.circleMarker([st.lat, st.lng], {
          radius: 7,
          color: '#121212',
          weight: 2.5,
          fillColor: '#F5F5F5',
          fillOpacity: 1,
        })
          .bindPopup(`<strong>Interchange</strong><br/>${escapeHtml(st.name)}`)
          .addTo(layer)
      })
    } else if (validPickup && validDest && routeCoordinates && routeCoordinates.length > 1) {
      modeKey = `direct-${routeCoordinates.length}`
      const safeCoords = routeCoordinates.filter((pt) => isInHyderabadServiceArea(pt[0], pt[1]))
      if (safeCoords.length > 1) {
        // Subtle outer glow casing + crisp high-contrast route line
        routeLineRef.current = L.polyline(safeCoords, {
          color: '#3B82F6',
          weight: 5,
          opacity: 0.95,
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(map)
        safeCoords.forEach((pt) => boundsPoints.push(pt))
      }
    } else if (isFallbackRoute && validPickup && validDest) {
      modeKey = 'fallback'
      routeLineRef.current = L.polyline(
        [
          [validPickup.lat, validPickup.lng],
          [validDest.lat, validDest.lng],
        ],
        { color: '#60A5FA', weight: 3.5, opacity: 0.85, dashArray: '8, 8' }
      ).addTo(map)
    }

    // Store latest bounds for expand/collapse & recenter; only auto-fit when key geometry changes
    const boundsKey = [
      modeKey,
      validPickup ? `${validPickup.lat.toFixed(4)},${validPickup.lng.toFixed(4)}` : '',
      validDest ? `${validDest.lat.toFixed(4)},${validDest.lng.toFixed(4)}` : '',
      validDriver ? 'drv' : '',
      !validPickup && !validDest && validCurrent
        ? `${validCurrent.lat.toFixed(4)},${validCurrent.lng.toFixed(4)}`
        : '',
    ].join('|')

    if (boundsPoints.length >= 2) {
      const bounds = L.latLngBounds(boundsPoints)
      latestBoundsRef.current = bounds
      if (lastBoundsKeyRef.current !== boundsKey) {
        lastBoundsKeyRef.current = boundsKey
        map.fitBounds(bounds, { padding: [58, 58], maxZoom: 15, animate: true })
      }
    } else if (boundsPoints.length === 1) {
      latestBoundsRef.current = null
      if (lastBoundsKeyRef.current !== boundsKey) {
        lastBoundsKeyRef.current = boundsKey
        map.setView(boundsPoints[0], 15, { animate: true })
      }
    } else if (validCurrent) {
      latestBoundsRef.current = null
      if (lastBoundsKeyRef.current !== boundsKey) {
        lastBoundsKeyRef.current = boundsKey
        map.setView([validCurrent.lat, validCurrent.lng], 15, { animate: true })
      }
    } else {
      latestBoundsRef.current = null
    }
  }, [
    pickup,
    destination,
    currentLocation,
    driverLocation,
    routeCoordinates,
    isFallbackRoute,
    metroPlan,
    twoStagePlan,
  ])

  // Render ONLY verified live-GPS nearby drivers in their own layer (never disturbs route fitBounds)
  useEffect(() => {
    const layer = nearbyLayerRef.current
    if (!layer) return
    layer.clearLayers()
    if (!nearbyDrivers || nearbyDrivers.length === 0) return

    const catLabel = (c: string) =>
      c.charAt(0).toUpperCase() + c.slice(1)

    for (const drv of nearbyDrivers) {
      if (drv.location_source !== 'gps') continue
      if (!isInHyderabadServiceArea(drv.lat, drv.lng)) continue
      L.marker([drv.lat, drv.lng], {
        icon: createNearbyVehicleIcon(drv.vehicle_type),
        zIndexOffset: 150,
      })
        .bindPopup(
          `<strong>${escapeHtml(catLabel(drv.vehicle_type))} · Live GPS</strong><br/>${drv.distance_km.toFixed(1)} km from pickup`
        )
        .addTo(layer)
    }
  }, [nearbyDrivers])

  const handleRecenter = () => {
    if (onRecenter) {
      onRecenter()
      return
    }
    const map = mapRef.current
    if (!map) return
    if (latestBoundsRef.current) {
      map.fitBounds(latestBoundsRef.current, { padding: [58, 58], maxZoom: 15, animate: true })
    } else if (currentLocation && isInHyderabadServiceArea(currentLocation.lat, currentLocation.lng)) {
      map.setView([currentLocation.lat, currentLocation.lng], 15, { animate: true })
    } else if (pickup && isInHyderabadServiceArea(pickup.lat, pickup.lng)) {
      map.setView([pickup.lat, pickup.lng], 15, { animate: true })
    } else {
      map.setView(DEFAULT_CENTER, DEFAULT_ZOOM, { animate: true })
    }
  }

  return (
    <div
      className={
        expanded
          ? 'fixed inset-3 z-[880] overflow-hidden rounded-2xl border border-[var(--nr-map-chrome-border)] bg-[var(--nr-map-bg)] shadow-[var(--nr-shadow-panel)]'
          : `relative overflow-hidden rounded-2xl border border-[var(--nr-border)] bg-[var(--nr-map-bg)] ${onMapClick ? 'cursor-crosshair' : ''} ${className}`
      }
    >
      {/* Keep className static on Leaflet's managed div so React NEVER wipes .leaflet-container! */}
      <div
        ref={containerRef}
        className="h-full w-full"
        aria-label="Interactive ride map"
      />

      <div className="absolute right-3 top-3 z-[400] flex flex-col gap-2">
        {!hideExpand && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Collapse map' : 'Expand map'}
            title={expanded ? 'Collapse map' : 'Expand map'}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--nr-map-chrome-border)] bg-[var(--nr-map-chrome)] text-[var(--nr-text)] shadow-[var(--nr-shadow-float)] backdrop-blur transition hover:bg-[var(--nr-map-chrome-hover)]"
          >
            {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        )}
        <button
          type="button"
          onClick={handleRecenter}
          aria-label="Recenter map"
          title="Recenter map"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--nr-map-chrome-border)] bg-[var(--nr-map-chrome)] text-[var(--nr-text)] shadow-[var(--nr-shadow-float)] backdrop-blur transition hover:bg-[var(--nr-map-chrome-hover)]"
        >
          <LocateFixed className="h-4 w-4" />
        </button>
      </div>

      {clickHint && (
        <div className="pointer-events-none absolute left-3 top-3 z-[400] rounded-full border border-[var(--nr-map-chrome-border)] bg-[var(--nr-map-chrome)] px-3 py-1.5 text-xs font-medium text-[var(--nr-text)] shadow-[var(--nr-shadow-float)] backdrop-blur">
          {clickHint}
        </div>
      )}

      {twoStagePlan && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-[400] flex flex-wrap items-center gap-3 rounded-xl border border-[var(--nr-map-chrome-border)] bg-[var(--nr-map-chrome)] px-3 py-2 text-[11px] font-medium text-[var(--nr-text)] shadow-[var(--nr-shadow-float)] backdrop-blur">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1 w-4 rounded-full bg-[#60A5FA]" />
            Stage 1
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#E5A93B] text-[9px] font-bold text-[#121212]">
              T
            </span>
            Transfer hub
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1 w-4 rounded-full bg-[#A78BFA]" />
            Stage 2
          </span>
        </div>
      )}

      {!twoStagePlan && metroPlan && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-[400] flex flex-wrap items-center gap-3 rounded-xl border border-[var(--nr-map-chrome-border)] bg-[var(--nr-map-chrome)] px-3 py-2 text-[11px] font-medium text-[var(--nr-text)] shadow-[var(--nr-shadow-float)] backdrop-blur">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1 w-4 rounded-full bg-[#60A5FA]" />
            First-mile
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-0.5 w-4 border-t-2 border-dashed"
              style={{ borderColor: metroPlan.metro.segments[0]?.color || '#EF4444' }}
            />
            Metro (schematic)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1 w-4 rounded-full bg-[#39B978]" />
            Last-mile
          </span>
        </div>
      )}
    </div>
  )
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
