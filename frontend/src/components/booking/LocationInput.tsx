import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Loader2, MapPin, Navigation, X } from 'lucide-react'
import { locationApi } from '../../services/locationApi'
import type { LocationPoint, PlaceSuggestion } from '../../types'
import { SERVICE_AREA_MESSAGE, isInHyderabadServiceArea } from '../../utils/serviceArea'

interface LocationInputProps {
  label: string
  placeholder: string
  value: LocationPoint | null
  onChange: (location: LocationPoint | null) => void
  onOutsideServiceArea?: (message: string) => void
  markerVariant?: 'pickup' | 'destination'
  showCurrentLocation?: boolean
  onUseCurrentLocation?: () => void
  locating?: boolean
  onFocusField?: () => void
  isActive?: boolean
  variant?: 'standalone' | 'connected'
}

export function LocationInput({
  label,
  placeholder,
  value,
  onChange,
  onOutsideServiceArea,
  markerVariant = 'pickup',
  showCurrentLocation = false,
  onUseCurrentLocation,
  locating = false,
  onFocusField,
  isActive = false,
  variant = 'standalone',
}: LocationInputProps) {
  const [query, setQuery] = useState(value?.address || '')
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([])
  const [open, setOpen] = useState(false)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const suppressNextSearch = useRef(false)
  const prevValueRef = useRef<LocationPoint | null>(value)
  const reqSeqRef = useRef(0)

  useEffect(() => {
    const prev = prevValueRef.current
    prevValueRef.current = value
    if (value) {
      setQuery(value.address)
      setSuggestions([])
      setSearchError(null)
      setOpen(false)
      suppressNextSearch.current = true
    } else if (prev && !value && query === prev.address) {
      // Only clear text when parent externally resets a previously confirmed value
      setQuery('')
      setSuggestions([])
      setSearchError(null)
      setOpen(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => {
    if (suppressNextSearch.current) {
      suppressNextSearch.current = false
      return
    }
    const trimmed = query.trim()
    if (trimmed.length < 2 || (value && trimmed === value.address)) {
      reqSeqRef.current += 1
      setSearching(false)
      setSuggestions([])
      setSearchError(null)
      return
    }

    const seq = ++reqSeqRef.current
    const timer = window.setTimeout(async () => {
      setSearching(true)
      setSearchError(null)
      setOpen(true)
      try {
        const res = await locationApi.search(trimmed)
        if (seq !== reqSeqRef.current) return
        setSuggestions(res.results)
        setOpen(true)
        if (res.results.length === 0) {
          setSearchError('No matching places found in Hyderabad')
        }
      } catch (err) {
        if (seq !== reqSeqRef.current) return
        setSuggestions([])
        setSearchError(
          err instanceof Error
            ? err.message
            : 'Address search is temporarily unavailable'
        )
        setOpen(true)
      } finally {
        if (seq === reqSeqRef.current) setSearching(false)
      }
    }, 320)

    return () => window.clearTimeout(timer)
  }, [query, value])

  const handleSelect = (place: PlaceSuggestion) => {
    const inArea =
      place.in_service_area !== false && isInHyderabadServiceArea(place.lat, place.lng)

    if (!inArea) {
      suppressNextSearch.current = true
      setSuggestions([])
      onChange(null)
      setQuery(place.short_name || place.display_name)
      if (onOutsideServiceArea) {
        onOutsideServiceArea(SERVICE_AREA_MESSAGE)
        setSearchError(null)
        setOpen(false)
      } else {
        setSearchError(SERVICE_AREA_MESSAGE)
        setOpen(true)
      }
      return
    }

    suppressNextSearch.current = true
    const chosen: LocationPoint = {
      address: place.short_name || place.display_name,
      lat: place.lat,
      lng: place.lng,
    }
    setQuery(chosen.address)
    setSuggestions([])
    setSearchError(null)
    setOpen(false)
    onChange(chosen)
  }

  const handleClear = () => {
    setQuery('')
    setSuggestions([])
    setSearchError(null)
    onChange(null)
  }

  const rowClass =
    variant === 'connected'
      ? 'flex h-12 items-center gap-2 px-3'
      : `flex items-center gap-3 rounded-[10px] border px-3.5 py-2.5 transition-colors ${
          isActive
            ? 'border-[var(--nr-border-focus)] bg-[var(--nr-raised)]'
            : 'border-[var(--nr-border)] bg-[var(--nr-bg)] hover:border-[var(--nr-border-strong)]'
        }`

  return (
    <div ref={containerRef} className="relative w-full">
      <div className={rowClass}>
        {variant === 'standalone' && (
          <div className="flex h-5 w-5 shrink-0 items-center justify-center">
            {markerVariant === 'pickup' ? (
              <span className="h-2.5 w-2.5 rounded-full bg-[#4cc38a]" />
            ) : (
              <span className="h-2.5 w-2.5 rounded-xs bg-[#e5484d]" />
            )}
          </div>
        )}

        <div className="min-w-0 flex-1">
          {variant === 'standalone' && (
            <span className="block text-xs text-[var(--nr-muted)]">{label}</span>
          )}
          <input
            type="text"
            value={query}
            onFocus={() => {
              onFocusField?.()
              if (suggestions.length > 0 || searchError) setOpen(true)
            }}
            onChange={(e) => {
              const next = e.target.value
              setQuery(next)
              if (searchError) setSearchError(null)
              if (value && next !== value.address) {
                onChange(null)
              }
            }}
            placeholder={placeholder}
            aria-label={label}
            className="w-full bg-transparent text-sm font-medium text-[var(--nr-text)] placeholder:font-normal placeholder:text-[var(--nr-muted)] focus:outline-none"
          />
        </div>

        {searching && (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--nr-muted)]" strokeWidth={1.5} />
        )}

        {!searching && query && (
          <button
            type="button"
            onClick={handleClear}
            className="rounded-[6px] p-1 text-[var(--nr-muted)] transition-colors hover:bg-[var(--nr-raised)] hover:text-[var(--nr-text)]"
            aria-label={`Clear ${label}`}
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        )}

        {showCurrentLocation && onUseCurrentLocation && (
          <button
            type="button"
            onClick={onUseCurrentLocation}
            disabled={locating}
            title="Use current location"
            aria-label="Use current location"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-raised)] text-[var(--nr-text)] transition-colors hover:bg-[var(--nr-hover)] disabled:opacity-45"
          >
            {locating ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
            ) : (
              <Navigation className="h-4 w-4" strokeWidth={1.5} />
            )}
          </button>
        )}
      </div>

      {open &&
        (searching ||
          suggestions.length > 0 ||
          searchError ||
          query.trim().length >= 2) &&
        !value && (
          <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-[600] overflow-hidden rounded-xl border border-[var(--nr-border-mid)] bg-[var(--nr-card)] shadow-[var(--nr-shadow-panel)]">
            {searching && suggestions.length === 0 && (
              <div className="flex items-center gap-2 px-3.5 py-3 text-xs text-[var(--nr-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
                <span>Searching Hyderabad locations…</span>
              </div>
            )}
            {!searching && searchError && (
              <div className="flex items-start gap-2 bg-[#e5a93b]/[0.08] px-3.5 py-2.5 text-xs text-[var(--nr-warning-text)]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>{searchError}</span>
              </div>
            )}
            {!searchError && suggestions.length === 0 && !searching && (
              <div className="px-3.5 py-3 text-xs text-[var(--nr-muted)]">
                No locations found in Hyderabad
              </div>
            )}
            {suggestions.map((place, idx) => {
              const outOfArea = place.in_service_area === false
              return (
                <button
                  key={`${place.lat}-${place.lng}-${idx}`}
                  type="button"
                  onClick={() => handleSelect(place)}
                  className={`flex w-full items-start gap-3 border-b border-[var(--nr-border-subtle)] px-3.5 py-2.5 text-left transition-colors last:border-b-0 ${
                    outOfArea ? 'hover:bg-[#e5a93b]/[0.08]' : 'hover:bg-[var(--nr-raised)]'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] ${
                      outOfArea
                        ? 'bg-[#e5a93b]/15 text-[var(--nr-warning-text)]'
                        : 'bg-[var(--nr-raised)] text-[var(--nr-muted)]'
                    }`}
                  >
                    <MapPin className="h-4 w-4" strokeWidth={1.5} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-medium text-[var(--nr-text)]">
                        {place.short_name || place.display_name}
                      </p>
                      {outOfArea ? (
                        <span className="shrink-0 rounded-md border border-[#e5a93b]/25 bg-[#e5a93b]/10 px-1.5 py-0.5 text-[11px] text-[var(--nr-warning-text)]">
                          Outside area
                        </span>
                      ) : place.zone_name ? (
                        <span className="shrink-0 rounded-md border border-[var(--nr-border)] bg-[var(--nr-raised)] px-1.5 py-0.5 text-[11px] text-[var(--nr-muted)]">
                          {place.zone_name}
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-xs text-[var(--nr-muted)]">{place.display_name}</p>
                  </div>
                </button>
              )
            })}
          </div>
        )}
    </div>
  )
}
