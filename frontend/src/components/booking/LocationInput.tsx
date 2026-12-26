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

  useEffect(() => {
    if (value) {
      setQuery(value.address)
      suppressNextSearch.current = true
    }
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
    if (trimmed.length < 3 || (value && trimmed === value.address)) {
      setSuggestions([])
      setSearchError(null)
      return
    }

    const timer = window.setTimeout(async () => {
      setSearching(true)
      setSearchError(null)
      try {
        const res = await locationApi.search(trimmed)
        setSuggestions(res.results)
        setOpen(true)
        if (res.results.length === 0) {
          setSearchError('No matching places found in Hyderabad')
        }
      } catch (err) {
        setSuggestions([])
        setSearchError(
          err instanceof Error
            ? err.message
            : 'Address search is temporarily unavailable'
        )
        setOpen(true)
      } finally {
        setSearching(false)
      }
    }, 360)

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
            ? 'border-white/25 bg-[#232325]'
            : 'border-white/[0.08] bg-[#141415] hover:border-white/[0.16]'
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
            <span className="block text-xs text-[#85858b]">{label}</span>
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
            className="w-full bg-transparent text-sm font-medium text-[#ededed] placeholder:font-normal placeholder:text-[#85858b] focus:outline-none"
          />
        </div>

        {searching && (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#85858b]" strokeWidth={1.5} />
        )}

        {!searching && query && (
          <button
            type="button"
            onClick={handleClear}
            className="rounded-[6px] p-1 text-[#85858b] transition-colors hover:bg-[#232325] hover:text-[#ededed]"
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
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-white/[0.08] bg-[#232325] text-[#ededed] transition-colors hover:bg-[#2c2c30] disabled:opacity-45"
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
        (suggestions.length > 0 ||
          searchError ||
          (!searching && query.trim().length >= 3 && !value)) && (
          <div className="animate-fade-up absolute left-0 right-0 top-[calc(100%+6px)] z-[60] overflow-hidden rounded-xl border border-white/[0.1] bg-[#19191b] shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
            {searchError && (
              <div className="flex items-start gap-2 bg-[#e5a93b]/[0.08] px-3.5 py-2.5 text-xs text-[#e5c17a]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>{searchError}</span>
              </div>
            )}
            {!searchError && suggestions.length === 0 && !searching && (
              <div className="px-3.5 py-3 text-xs text-[#85858b]">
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
                  className={`flex w-full items-start gap-3 border-b border-white/[0.06] px-3.5 py-2.5 text-left transition-colors last:border-b-0 ${
                    outOfArea ? 'hover:bg-[#e5a93b]/[0.08]' : 'hover:bg-[#232325]'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] ${
                      outOfArea
                        ? 'bg-[#e5a93b]/15 text-[#e5a93b]'
                        : 'bg-[#232325] text-[#85858b]'
                    }`}
                  >
                    <MapPin className="h-4 w-4" strokeWidth={1.5} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-medium text-[#ededed]">
                        {place.short_name}
                      </p>
                      {outOfArea && (
                        <span className="shrink-0 rounded-md border border-[#e5a93b]/25 bg-[#e5a93b]/10 px-1.5 py-0.5 text-xs text-[#e5c17a]">
                          Outside area
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-[#85858b]">{place.display_name}</p>
                  </div>
                </button>
              )
            })}
          </div>
        )}
    </div>
  )
}
