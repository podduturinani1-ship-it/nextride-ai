import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  Clock,
  ExternalLink,
  Loader2,
  MapPin,
  MessageSquare,
  Plus,
  RotateCcw,
  Send,
  Shield,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { usePassengerActiveRide } from '../../context/PassengerActiveRideContext'
import { useToast } from '../../context/ToastContext'
import { aiApi, reviewApi } from '../../services/aiApi'
import { rideApi } from '../../services/rideApi'
import { LocationInput } from '../booking/LocationInput'
import type { LocationPoint, RideCategoryId } from '../../types'
import type {
  AIConversation,
  AILanguage,
  AIMessage,
  AIPreferences,
  AIStatus,
  EligibleReviewRide,
  PendingAIAction,
  PlaceCategory,
  RecommendedPlace,
} from '../../types/ai'
import { AI_I18N, LANGUAGE_LABELS } from '../../utils/aiI18n'
import { formatDateTime } from '../../utils/format'
import { Button } from '../common/Button'
import { StatusBanner } from '../common/Feedback'
import {
  PostRideReviewModal,
  getDismissedReviewIds,
  getSkippedReviewIds,
  markReviewDismissed,
  markReviewSkipped,
} from '../reviews/PostRideReviewModal'

type TabKey = 'chat' | 'history' | 'places' | 'memory'

const PLACE_CATEGORIES: PlaceCategory[] = [
  'restaurants',
  'food',
  'attractions',
  'shopping',
  'entertainment',
  'nearby',
]

export function AICompanionWidget() {
  const { user } = useAuth()
  const { activeRide, activeJourney, activeTwoStage, refreshActiveRide } = usePassengerActiveRide()
  const { showToast } = useToast()
  const { pathname } = useLocation()

  const isPassengerPortal =
    Boolean(user && user.role === 'passenger') &&
    !pathname.startsWith('/driver') &&
    !pathname.startsWith('/login') &&
    !pathname.startsWith('/register')

  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<TabKey>('chat')

  const [status, setStatus] = useState<AIStatus | null>(null)
  const [language, setLanguage] = useState<AILanguage>('en')
  const [preferences, setPreferences] = useState<AIPreferences>({
    language: 'en',
    memory_enabled: false,
    preferred_vehicle_category: null,
    travel_style: null,
    remembered_notes: [],
    has_saved_preferences: false,
    updated_at: null,
  })
  const [retentionPolicy, setRetentionPolicy] = useState('')

  // Chat state
  const [activeConv, setActiveConv] = useState<AIConversation | null>(null)
  const [messages, setMessages] = useState<AIMessage[]>([])
  const [chatRecommendations, setChatRecommendations] = useState<RecommendedPlace[]>([])
  const [chatRecNote, setChatRecNote] = useState<string | null>(null)
  const [inlineReviewRide, setInlineReviewRide] = useState<EligibleReviewRide | null>(null)
  const [pendingAction, setPendingAction] = useState<PendingAIAction | null>(null)
  const [actionBusy, setActionBusy] = useState(false)
  const [actionResult, setActionResult] = useState<string | null>(null)
  const [earlyStop, setEarlyStop] = useState<LocationPoint | null>(null)
  const [inputText, setInputText] = useState('')
  const [sending, setSending] = useState(false)
  const [chatError, setChatError] = useState<string | null>(null)
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null)
  const sendingRef = useRef(false)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)

  // History state
  const [conversations, setConversations] = useState<AIConversation[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [confirmDeleteConvId, setConfirmDeleteConvId] = useState<string | null>(null)
  const [deletingConv, setDeletingConv] = useState(false)

  // Places state
  const [placeCat, setPlaceCat] = useState<PlaceCategory>('restaurants')
  const [placeQuery, setPlaceQuery] = useState('')
  const [places, setPlaces] = useState<RecommendedPlace[]>([])
  const [placesLoading, setPlacesLoading] = useState(false)
  const [placesError, setPlacesError] = useState<string | null>(null)
  const [placesNote, setPlacesNote] = useState<string | null>(null)

  // Memory / Preferences draft state
  const [noteDraft, setNoteDraft] = useState('')
  const [savingPrefs, setSavingPrefs] = useState(false)
  const [confirmClearPrefs, setConfirmClearPrefs] = useState(false)
  const [prefsMsg, setPrefsMsg] = useState<string | null>(null)

  // Post-ride review auto-prompt state
  const [autoReviewRide, setAutoReviewRide] = useState<EligibleReviewRide | null>(null)
  const [reviewModalOpen, setReviewModalOpen] = useState(false)
  const checkedEligibleRef = useRef<string | null>(null)

  // Real-state ride status updates (pushed directly from backend state, zero AI billing calls)
  const [rideUpdates, setRideUpdates] = useState<Array<{ id: string; text: string; ts: string }>>([])
  const lastObservedRideKeyRef = useRef<string | null>(null)

  const t = AI_I18N[language]

  const loadBootstrap = useCallback(async () => {
    if (!isPassengerPortal) return
    try {
      const [stRes, prefRes] = await Promise.all([
        aiApi.status().catch(() => null),
        aiApi.getPreferences().catch(() => null),
      ])
      if (stRes) {
        setStatus(stRes)
        setRetentionPolicy(stRes.retention_policy)
      }
      if (prefRes) {
        setPreferences(prefRes.preferences)
        setLanguage(prefRes.preferences.language || 'en')
        if (prefRes.retention_policy) setRetentionPolicy(prefRes.retention_policy)
      }
    } catch {
      // Quiet on initial load
    }
  }, [isPassengerPortal])

  useEffect(() => {
    if (isPassengerPortal) void loadBootstrap()
  }, [isPassengerPortal, loadBootstrap])

  // Auto-detect completed unreviewed rides ONLY on the active ride screen (never interrupt /activity browsing)
  useEffect(() => {
    if (!isPassengerPortal || !user) return
    if (!pathname.startsWith('/ride/active')) return
    const key = `${user.id}:${activeRide?.status || 'none'}`
    if (checkedEligibleRef.current === key) return
    checkedEligibleRef.current = key

    reviewApi
      .eligible()
      .then((res) => {
        const dismissed = getDismissedReviewIds()
        const skipped = getSkippedReviewIds()
        const candidate = res.eligible_rides.find(
          (r) => !dismissed.includes(r.booking_id) && !skipped.includes(r.booking_id)
        )
        if (candidate) {
          setAutoReviewRide(candidate)
          setReviewModalOpen(true)
        }
      })
      .catch(() => {})
  }, [isPassengerPortal, user, activeRide?.status, pathname])

  const loadConversations = useCallback(async () => {
    if (!isPassengerPortal) return
    setLoadingHistory(true)
    try {
      const res = await aiApi.listConversations(30)
      setConversations(res.conversations)
      setRetentionPolicy(res.retention_policy)
    } catch {
      showToast('Could not load conversation history.', 'error')
    } finally {
      setLoadingHistory(false)
    }
  }, [isPassengerPortal, showToast])

  const loadPlaces = useCallback(
    async (category: PlaceCategory, query?: string) => {
      setPlacesLoading(true)
      setPlacesError(null)
      try {
        const anchor =
          activeTwoStage?.destination ||
          activeJourney?.destination ||
          activeRide?.destination ||
          null
        const res = await aiApi.recommendations({
          category,
          q: query?.trim() || undefined,
          lat: anchor?.lat,
          lng: anchor?.lng,
          limit: 6,
        })
        setPlaces(res.places)
        setPlacesNote(res.data_limitations)
        if (res.error) setPlacesError(res.error)
      } catch (err) {
        setPlacesError(err instanceof Error ? err.message : 'Unable to search places.')
        setPlaces([])
      } finally {
        setPlacesLoading(false)
      }
    },
    [activeRide?.destination, activeJourney?.destination, activeTwoStage?.destination]
  )

  useEffect(() => {
    if (!open) return
    if (tab === 'history') void loadConversations()
    if (tab === 'places' && places.length === 0 && !placesLoading) void loadPlaces(placeCat)
  }, [open, tab, loadConversations, loadPlaces, placeCat, places.length, placesLoading])

  // Push compact, truthful ride status updates when real backend state changes (stops on terminal states)
  useEffect(() => {
    if (!isPassengerPortal) return
    const current = activeRide
    if (!current) {
      lastObservedRideKeyRef.current = null
      return
    }
    const key = `${current.id}:${current.status}`
    if (lastObservedRideKeyRef.current === key) return
    const isInitial = lastObservedRideKeyRef.current === null
    lastObservedRideKeyRef.current = key

    // Don't nag with unchanged initial searching text if chat is closed; emit on real transitions
    if (isInitial && current.status === 'requested') return

    let text: string | null = null
    if (current.status === 'accepted' && current.driver) {
      const gpsLive = current.driver.location_status === 'live_gps'
      text = `${current.booking_code}: ${current.driver.name} accepted (${current.driver.vehicle_model} · ${current.driver.vehicle_plate}).${
        gpsLive ? ' Live GPS active.' : ' Driver location currently unavailable.'
      }`
    } else if (current.status === 'in_progress') {
      text = `${current.booking_code}: Trip started toward ${current.destination.address.split(',')[0]}.`
    } else if (current.status === 'completed') {
      text = `${current.booking_code}: Ride completed. Have a great day in Hyderabad!`
    } else if (current.status === 'cancelled') {
      text = `${current.booking_code}: Ride cancelled.`
    }

    if (text) {
      setRideUpdates((prev) => [
        ...prev.slice(-4),
        { id: `${key}-${Date.now()}`, text: text!, ts: new Date().toISOString() },
      ])
    }
  }, [isPassengerPortal, activeRide])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, sending, rideUpdates.length])

  if (!isPassengerPortal) return null

  const handleLanguageChange = async (next: AILanguage) => {
    setLanguage(next)
    setPreferences((prev) => ({ ...prev, language: next }))
    try {
      const res = await aiApi.updatePreferences({
        language: next,
        memory_enabled: preferences.memory_enabled,
      })
      setPreferences(res.preferences)
    } catch {
      // Keep local selection active even if preference save fails temporarily
    }
  }

  const handleSend = async (promptOverride?: string) => {
    const text = (promptOverride ?? inputText).trim()
    if (!text || sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    setChatError(null)
    setLastFailedPrompt(null)
    if (!promptOverride) setInputText('')

    try {
      const res = await aiApi.chat({
        message: text,
        conversation_id: activeConv?.id || undefined,
        language,
      })
      setActiveConv(res.conversation)
      setMessages((prev) => [...prev, res.user_message, res.assistant_message])
      setChatRecommendations(res.recommendations || [])
      setChatRecNote(res.recommendations_meta?.data_limitations || null)
      setPendingAction(res.pending_action || null)
      setActionResult(null)
      setEarlyStop(null)
      if (res.eligible_review_ride) {
        setInlineReviewRide(res.eligible_review_ride)
      }
    } catch (err) {
      setLastFailedPrompt(text)
      setChatError(err instanceof Error ? err.message : 'Unable to reach AI companion.')
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  const handleOpenConversation = async (convId: string) => {
    try {
      const res = await aiApi.getConversation(convId)
      setActiveConv(res.conversation)
      setMessages(res.messages)
      setChatRecommendations([])
      setChatError(null)
      setLastFailedPrompt(null)
      setInlineReviewRide(null)
      setTab('chat')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load conversation.', 'error')
    }
  }

  const handleConfirmPendingCancel = async () => {
    if (!pendingAction?.booking_id || actionBusy) return
    setActionBusy(true)
    try {
      await rideApi.cancel(pendingAction.booking_id, 'Cancelled by passenger via Travel Companion')
      setActionResult(`Ride ${pendingAction.booking_code} has been cancelled.`)
      setPendingAction(null)
      await refreshActiveRide()
      showToast('Ride cancelled.', 'info')
    } catch (err) {
      setActionResult(err instanceof Error ? err.message : 'Unable to cancel ride right now.')
    } finally {
      setActionBusy(false)
    }
  }

  const handleConfirmEarlyDropoff = async () => {
    if (!pendingAction?.booking_id || !earlyStop || actionBusy) return
    setActionBusy(true)
    try {
      await rideApi.requestEarlyDropoff(pendingAction.booking_id, earlyStop)
      setActionResult(
        `Early drop-off request sent for ${earlyStop.address}. Waiting for your driver to accept or decline.`
      )
      setPendingAction(null)
      setEarlyStop(null)
      await refreshActiveRide()
      showToast('Early drop-off request sent to driver.', 'success')
    } catch (err) {
      setActionResult(err instanceof Error ? err.message : 'Could not send early drop-off request.')
    } finally {
      setActionBusy(false)
    }
  }

  const handleNewChat = () => {
    setActiveConv(null)
    setMessages([])
    setChatRecommendations([])
    setChatRecNote(null)
    setInlineReviewRide(null)
    setPendingAction(null)
    setActionResult(null)
    setEarlyStop(null)
    setChatError(null)
    setLastFailedPrompt(null)
    setTab('chat')
  }

  const handleDeleteConversation = async (convId: string) => {
    setDeletingConv(true)
    try {
      await aiApi.deleteConversation(convId)
      setConversations((prev) => prev.filter((c) => c.id !== convId))
      if (activeConv?.id === convId) handleNewChat()
      setConfirmDeleteConvId(null)
      showToast('Conversation deleted.', 'info')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete conversation.', 'error')
    } finally {
      setDeletingConv(false)
    }
  }

  const handleSavePreferences = async () => {
    setSavingPrefs(true)
    setPrefsMsg(null)
    try {
      const payload: Partial<AIPreferences> = {
        language,
        memory_enabled: preferences.memory_enabled,
        ...(preferences.memory_enabled
          ? {
              preferred_vehicle_category: preferences.preferred_vehicle_category,
              travel_style: preferences.travel_style,
              remembered_notes: preferences.remembered_notes,
            }
          : {}),
      }
      const res = await aiApi.updatePreferences(payload)
      setPreferences(res.preferences)
      setPrefsMsg('Preferences saved.')
    } catch (err) {
      setPrefsMsg(err instanceof Error ? err.message : 'Could not save preferences.')
    } finally {
      setSavingPrefs(false)
    }
  }

  const handleDeletePreferences = async () => {
    setSavingPrefs(true)
    setPrefsMsg(null)
    try {
      const res = await aiApi.deletePreferences()
      setPreferences(res.preferences)
      setLanguage(res.preferences.language)
      setConfirmClearPrefs(false)
      setPrefsMsg('Saved preferences deleted.')
    } catch (err) {
      setPrefsMsg(err instanceof Error ? err.message : 'Could not delete preferences.')
    } finally {
      setSavingPrefs(false)
    }
  }

  const addNote = () => {
    const clean = noteDraft.trim()
    if (!clean || preferences.remembered_notes.length >= 10) return
    setPreferences((prev) => ({
      ...prev,
      remembered_notes: [...prev.remembered_notes, clean.slice(0, 160)],
    }))
    setNoteDraft('')
  }

  const fontStyle: React.CSSProperties = {
    fontFamily:
      language === 'te'
        ? "'Noto Sans Telugu', 'Inter', sans-serif"
        : language === 'hi'
          ? "'Noto Sans Devanagari', 'Inter', sans-serif"
          : "'Inter', sans-serif",
  }

  return (
    <>
      {/* Post-ride automatic or manual review modal */}
      <PostRideReviewModal
        open={reviewModalOpen}
        ride={autoReviewRide}
        language={language}
        source={inlineReviewRide && autoReviewRide?.booking_id === inlineReviewRide.booking_id ? 'chat_confirmed' : 'modal'}
        onClose={() => setReviewModalOpen(false)}
        onSkip={(bookingId) => {
          markReviewSkipped(bookingId)
          setReviewModalOpen(false)
        }}
        onDismiss={(bookingId) => {
          markReviewDismissed(bookingId)
          setReviewModalOpen(false)
        }}
        onSubmitted={() => {
          setReviewModalOpen(false)
          setAutoReviewRide(null)
          setInlineReviewRide(null)
          showToast(t.reviewSaved, 'success')
        }}
      />

      {/* Floating trigger button (passenger pages only; clears bottom mobile nav) */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t.openLabel}
          className="fixed bottom-[90px] right-4 z-[740] flex h-12 w-12 items-center justify-center rounded-full border border-[var(--nr-border-mid)] bg-[var(--nr-raised)] text-[var(--nr-text)] shadow-[var(--nr-shadow-float)] transition-colors hover:bg-[var(--nr-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nr-accent)] md:bottom-6 md:right-6"
        >
          <Sparkles className="h-5 w-5" strokeWidth={1.75} />
        </button>
      )}

      {/* Responsive floating chat panel */}
      {open && (
        <section
          role="dialog"
          data-testid="ai-companion-dialog"
          aria-label={t.title}
          style={fontStyle}
          className="fixed inset-x-3 bottom-[84px] z-[820] flex h-[min(560px,calc(100vh-140px))] flex-col overflow-hidden rounded-2xl border border-[var(--nr-border-mid)] bg-[var(--nr-card)] text-[var(--nr-text)] shadow-[var(--nr-shadow-panel)] md:inset-x-auto md:bottom-6 md:right-6 md:h-[580px] md:w-[396px] md:max-h-[calc(100vh-100px)]"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--nr-border)] bg-[var(--nr-bg)] px-4 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 shrink-0 text-[var(--nr-positive-text)]" strokeWidth={1.75} />
                <h2 className="truncate text-sm font-medium text-[var(--nr-text)]">{t.title}</h2>
              </div>
              <p className="truncate text-[11px] text-[var(--nr-muted)]">{t.subtitle}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <div className="flex rounded-[8px] border border-[var(--nr-border)] bg-[var(--nr-card)] p-0.5">
                {LANGUAGE_LABELS.map((lang) => (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => void handleLanguageChange(lang.id)}
                    className={`rounded-[6px] px-1.5 py-1 text-[10px] font-medium transition-colors ${
                      language === lang.id
                        ? 'bg-[var(--nr-accent)] text-[var(--nr-accent-fg)]'
                        : 'text-[var(--nr-muted)] hover:text-[var(--nr-text)]'
                    }`}
                  >
                    {lang.native}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t.closeLabel}
                className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--nr-muted)] transition-colors hover:bg-[var(--nr-raised)] hover:text-[var(--nr-text)]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="grid grid-cols-4 border-b border-[var(--nr-border)] bg-[var(--nr-bg)] px-2 pt-1.5">
            {(
              [
                { key: 'chat', label: t.tabChat, icon: MessageSquare },
                { key: 'history', label: t.tabHistory, icon: Clock },
                { key: 'places', label: t.tabPlaces, icon: MapPin },
                { key: 'memory', label: t.tabMemory, icon: Shield },
              ] as const
            ).map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`flex items-center justify-center gap-1 border-b-2 pb-2 pt-1 text-xs font-medium transition-colors ${
                  tab === key
                    ? 'border-[var(--nr-accent)] text-[var(--nr-text)]'
                    : 'border-transparent text-[var(--nr-muted)] hover:text-[var(--nr-text)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>

          {/* Tab Body */}
          <div className="flex min-h-0 flex-1 flex-col">
            {tab === 'chat' && (
              <>
                <div className="flex-1 space-y-3 overflow-y-auto p-4">
                  {status && !status.configured && (
                    <StatusBanner variant="warning">
                      <p className="font-medium">{t.unconfiguredTitle}</p>
                      <p className="mt-1 text-xs opacity-90">{t.unconfiguredBody}</p>
                    </StatusBanner>
                  )}

                  {messages.length === 0 && !sending && (
                    <div className="space-y-2.5">
                      <div className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-4 text-xs">
                        <p className="font-medium text-[var(--nr-text)]">{t.greetingTitle}</p>
                        <p className="mt-1.5 text-[var(--nr-secondary)]">{t.emptyChat}</p>
                      </div>
                    </div>
                  )}

                  {rideUpdates.length > 0 && (
                    <div className="space-y-1.5">
                      {rideUpdates.slice(-2).map((u) => (
                        <div
                          key={u.id}
                          className="rounded-xl border border-[#4cc38a]/25 bg-[#4cc38a]/[0.07] px-3 py-2 text-[11px] text-[var(--nr-text)]"
                        >
                          <p className="font-medium text-[var(--nr-positive-text)]">{t.liveUpdateLabel}</p>
                          <p className="mt-0.5 text-[var(--nr-secondary)]">{u.text}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                          m.role === 'user'
                            ? 'bg-[var(--nr-accent)] text-[var(--nr-accent-fg)]'
                            : 'border border-[var(--nr-border)] bg-[var(--nr-raised)] text-[var(--nr-text)]'
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">{m.content}</p>
                      </div>
                    </div>
                  ))}

                  {chatRecommendations.length > 0 && (
                    <div className="space-y-2 pt-1">
                      {chatRecommendations.map((p) => (
                        <PlaceCard key={`${p.name}-${p.lat}`} place={p} t={t} />
                      ))}
                      {chatRecNote && (
                        <p className="text-[11px] text-[var(--nr-muted)]">{chatRecNote}</p>
                      )}
                    </div>
                  )}

                  {actionResult && (
                    <StatusBanner variant="info">{actionResult}</StatusBanner>
                  )}

                  {pendingAction && (
                    <div
                      data-testid="ai-pending-action"
                      className="space-y-2.5 rounded-xl border border-[#e5a93b]/35 bg-[var(--nr-bg)] p-3.5 text-xs"
                    >
                      <p className="font-medium text-[var(--nr-text)]">
                        {pendingAction.type === 'cancel_ride'
                          ? 'Confirm ride cancellation'
                          : 'Request early drop-off'}
                      </p>
                      <p className="text-[var(--nr-secondary)]">{pendingAction.summary}</p>
                      {pendingAction.type === 'cancel_ride' && pendingAction.cancellable && (
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            fullWidth
                            disabled={actionBusy}
                            onClick={() => setPendingAction(null)}
                          >
                            Keep ride
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            fullWidth
                            loading={actionBusy}
                            onClick={() => void handleConfirmPendingCancel()}
                          >
                            Confirm cancel
                          </Button>
                        </div>
                      )}
                      {pendingAction.type === 'early_dropoff' && pendingAction.eligible && (
                        <div className="space-y-2">
                          <LocationInput
                            label="Earlier drop-off stop"
                            placeholder="Search Hyderabad landmark..."
                            value={earlyStop}
                            onChange={setEarlyStop}
                            markerVariant="destination"
                          />
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              variant="secondary"
                              fullWidth
                              disabled={actionBusy}
                              onClick={() => {
                                setPendingAction(null)
                                setEarlyStop(null)
                              }}
                            >
                              Dismiss
                            </Button>
                            <Button
                              size="sm"
                              variant="primary"
                              fullWidth
                              disabled={!earlyStop}
                              loading={actionBusy}
                              onClick={() => void handleConfirmEarlyDropoff()}
                            >
                              Send request
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {inlineReviewRide && (
                    <div className="rounded-xl border border-[#e5a93b]/30 bg-[var(--nr-bg)] p-3 text-xs">
                      <div className="flex items-center gap-2 font-medium text-[var(--nr-text)]">
                        <Star className="h-3.5 w-3.5 text-[var(--nr-warning-text)]" strokeWidth={1.6} />
                        <span>{t.reviewTitle}</span>
                      </div>
                      <p className="mt-1 text-[var(--nr-secondary)]">
                        {inlineReviewRide.booking_code} · {inlineReviewRide.destination_address}
                      </p>
                      <Button
                        size="sm"
                        className="mt-2.5"
                        fullWidth
                        onClick={() => {
                          setAutoReviewRide(inlineReviewRide)
                          setReviewModalOpen(true)
                        }}
                      >
                        {t.reviewTitle}
                      </Button>
                    </div>
                  )}

                  {sending && (
                    <div className="flex items-center gap-2 text-xs text-[var(--nr-muted)]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
                      <span>{t.sending}</span>
                    </div>
                  )}

                  {chatError && (
                    <div className="space-y-2">
                      <StatusBanner variant="warning">{chatError}</StatusBanner>
                      {lastFailedPrompt && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void handleSend(lastFailedPrompt)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                          {t.retry}
                        </Button>
                      )}
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void handleSend()
                  }}
                  className="flex items-center gap-2 border-t border-[var(--nr-border)] bg-[var(--nr-bg)] p-3"
                >
                  <input
                    type="text"
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    placeholder={t.inputPlaceholder}
                    maxLength={2000}
                    aria-label="AI message"
                    className="h-10 min-w-0 flex-1 rounded-xl border border-[var(--nr-border-mid)] bg-[var(--nr-card)] px-3 text-sm text-[var(--nr-text)] placeholder:text-[var(--nr-placeholder)] focus:border-[var(--nr-border-focus)] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sending || !inputText.trim()}
                    aria-label={t.send}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--nr-accent)] text-[var(--nr-accent-fg)] transition-colors hover:bg-[var(--nr-accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Send className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </form>
              </>
            )}

            {tab === 'history' && (
              <div className="flex-1 space-y-3 overflow-y-auto p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-[var(--nr-muted)]">{conversations.length} conversations</p>
                  <Button size="sm" variant="secondary" onClick={handleNewChat}>
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                    {t.newChat}
                  </Button>
                </div>

                {retentionPolicy && (
                  <p className="rounded-lg border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] px-3 py-2 text-[11px] text-[var(--nr-muted)]">
                    {retentionPolicy}
                  </p>
                )}

                {loadingHistory ? (
                  <div className="flex h-32 items-center justify-center">
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--nr-muted)]" strokeWidth={1.5} />
                  </div>
                ) : conversations.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[var(--nr-muted)]">{t.emptyHistory}</p>
                ) : (
                  <div className="space-y-2">
                    {conversations.map((c) => (
                      <div
                        key={c.id}
                        className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => void handleOpenConversation(c.id)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <p className="truncate text-sm font-medium text-[var(--nr-text)]">{c.title}</p>
                            <p className="mt-0.5 text-[11px] text-[var(--nr-muted)]">
                              {c.message_count} msgs · {c.language.toUpperCase()} ·{' '}
                              {formatDateTime(c.updated_at)}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteConvId(c.id)}
                            aria-label={t.deleteChat}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--nr-muted)] transition-colors hover:bg-[#e5484d]/15 hover:text-[var(--nr-negative-text)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                          </button>
                        </div>

                        {confirmDeleteConvId === c.id && (
                          <div className="mt-2.5 flex items-center justify-end gap-2 border-t border-[var(--nr-border-subtle)] pt-2.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={deletingConv}
                              onClick={() => setConfirmDeleteConvId(null)}
                            >
                              {t.cancel}
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              loading={deletingConv}
                              onClick={() => void handleDeleteConversation(c.id)}
                            >
                              {t.confirmDelete}
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'places' && (
              <div className="flex-1 space-y-3 overflow-y-auto p-4">
                <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  {PLACE_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setPlaceCat(cat)
                        void loadPlaces(cat, placeQuery)
                      }}
                      className={`shrink-0 rounded-[8px] px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        placeCat === cat
                          ? 'bg-[var(--nr-accent)] text-[var(--nr-accent-fg)]'
                          : 'border border-[var(--nr-border)] bg-[var(--nr-bg)] text-[var(--nr-secondary)] hover:text-[var(--nr-text)]'
                      }`}
                    >
                      {t.categories[cat]}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void loadPlaces(placeCat, placeQuery)
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={placeQuery}
                    onChange={(e) => setPlaceQuery(e.target.value)}
                    placeholder={t.placesSearchPlaceholder}
                    className="h-9 min-w-0 flex-1 rounded-[10px] border border-[var(--nr-border-mid)] bg-[var(--nr-bg)] px-3 text-xs text-[var(--nr-text)] placeholder:text-[var(--nr-placeholder)] focus:border-[var(--nr-border-focus)] focus:outline-none"
                  />
                  <Button type="submit" size="sm" variant="secondary">
                    {t.placesSearchButton}
                  </Button>
                </form>

                {placesError && <StatusBanner variant="warning">{placesError}</StatusBanner>}

                {placesLoading ? (
                  <div className="flex h-32 items-center justify-center">
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--nr-muted)]" strokeWidth={1.5} />
                  </div>
                ) : places.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--nr-muted)]">{t.placesEmpty}</p>
                ) : (
                  <div className="space-y-2">
                    {places.map((p) => (
                      <PlaceCard key={`${p.name}-${p.lat}-${p.lng}`} place={p} t={t} />
                    ))}
                  </div>
                )}

                <p className="text-[11px] text-[var(--nr-muted)]">{placesNote || t.placesNote}</p>
              </div>
            )}

            {tab === 'memory' && (
              <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
                <p className="rounded-lg border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] px-3 py-2 text-[11px] text-[var(--nr-secondary)]">
                  {t.historyVsMemory}
                </p>

                <div>
                  <label className="mb-1.5 block font-medium text-[var(--nr-text)]">
                    {t.languageLabel}
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {LANGUAGE_LABELS.map((lang) => (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => void handleLanguageChange(lang.id)}
                        className={`h-9 rounded-[8px] border text-xs font-medium transition-colors ${
                          language === lang.id
                            ? 'border-[var(--nr-accent)] bg-[var(--nr-accent)] text-[var(--nr-accent-fg)]'
                            : 'border-[var(--nr-border)] bg-[var(--nr-bg)] text-[var(--nr-secondary)] hover:text-[var(--nr-text)]'
                        }`}
                      >
                        {lang.native}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-3">
                  <label className="flex cursor-pointer items-start justify-between gap-3">
                    <div>
                      <p className="font-medium text-[var(--nr-text)]">{t.memoryToggle}</p>
                      <p className="mt-0.5 text-[11px] text-[var(--nr-muted)]">{t.memoryDescription}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={preferences.memory_enabled}
                      onChange={(e) => {
                        const enabled = e.target.checked
                        setPreferences((prev) => ({
                          ...prev,
                          memory_enabled: enabled,
                          ...(enabled
                            ? {}
                            : {
                                preferred_vehicle_category: null,
                                travel_style: null,
                                remembered_notes: [],
                              }),
                        }))
                      }}
                      className="mt-1 h-4 w-4 accent-[#4cc38a]"
                    />
                  </label>
                </div>

                {preferences.memory_enabled && (
                  <div className="space-y-3">
                    <div>
                      <label className="mb-1 block text-[var(--nr-secondary)]">{t.vehicleLabel}</label>
                      <select
                        value={preferences.preferred_vehicle_category || ''}
                        onChange={(e) =>
                          setPreferences((prev) => ({
                            ...prev,
                            preferred_vehicle_category: (e.target.value ||
                              null) as RideCategoryId | null,
                          }))
                        }
                        className="h-9 w-full rounded-[8px] border border-[var(--nr-border-mid)] bg-[var(--nr-bg)] px-2.5 text-xs text-[var(--nr-text)] focus:outline-none"
                      >
                        <option value="">None</option>
                        <option value="bike">Bike</option>
                        <option value="auto">Auto</option>
                        <option value="economy">Economy</option>
                        <option value="premium">Premium</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-[var(--nr-secondary)]">{t.travelStyleLabel}</label>
                      <input
                        type="text"
                        maxLength={60}
                        value={preferences.travel_style || ''}
                        onChange={(e) =>
                          setPreferences((prev) => ({
                            ...prev,
                            travel_style: e.target.value || null,
                          }))
                        }
                        placeholder="e.g. Budget-friendly, fast"
                        className="h-9 w-full rounded-[8px] border border-[var(--nr-border-mid)] bg-[var(--nr-bg)] px-3 text-xs text-[var(--nr-text)] placeholder:text-[var(--nr-placeholder)] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[var(--nr-secondary)]">{t.notesLabel}</label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={noteDraft}
                          maxLength={160}
                          onChange={(e) => setNoteDraft(e.target.value)}
                          placeholder={t.addNotePlaceholder}
                          className="h-9 min-w-0 flex-1 rounded-[8px] border border-[var(--nr-border-mid)] bg-[var(--nr-bg)] px-3 text-xs text-[var(--nr-text)] placeholder:text-[var(--nr-placeholder)] focus:outline-none"
                        />
                        <Button size="sm" variant="secondary" onClick={addNote}>
                          {t.addNote}
                        </Button>
                      </div>
                      {preferences.remembered_notes.length > 0 && (
                        <ul className="mt-2 space-y-1.5">
                          {preferences.remembered_notes.map((n, idx) => (
                            <li
                              key={`${n}-${idx}`}
                              className="flex items-center justify-between gap-2 rounded-lg border border-[var(--nr-border-subtle)] bg-[var(--nr-bg)] px-2.5 py-1.5 text-[var(--nr-text)]"
                            >
                              <span className="min-w-0 flex-1 truncate">{n}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setPreferences((prev) => ({
                                    ...prev,
                                    remembered_notes: prev.remembered_notes.filter(
                                      (_, i) => i !== idx
                                    ),
                                  }))
                                }
                                className="text-[var(--nr-muted)] hover:text-[var(--nr-negative-text)]"
                                aria-label="Remove note"
                              >
                                <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}

                {prefsMsg && <StatusBanner variant="info">{prefsMsg}</StatusBanner>}

                <div className="flex flex-col gap-2 pt-1">
                  <Button
                    fullWidth
                    size="sm"
                    loading={savingPrefs}
                    onClick={() => void handleSavePreferences()}
                  >
                    {t.savePrefs}
                  </Button>
                  {!confirmClearPrefs ? (
                    <Button
                      fullWidth
                      size="sm"
                      variant="danger"
                      onClick={() => setConfirmClearPrefs(true)}
                    >
                      {t.clearPrefs}
                    </Button>
                  ) : (
                    <div className="flex gap-2">
                      <Button
                        fullWidth
                        size="sm"
                        variant="secondary"
                        onClick={() => setConfirmClearPrefs(false)}
                      >
                        {t.cancel}
                      </Button>
                      <Button
                        fullWidth
                        size="sm"
                        variant="danger"
                        loading={savingPrefs}
                        onClick={() => void handleDeletePreferences()}
                      >
                        {t.clearPrefsConfirm}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </>
  )
}

function PlaceCard({
  place,
  t,
}: {
  place: RecommendedPlace
  t: (typeof AI_I18N)['en']
}) {
  return (
    <div className="rounded-xl border border-[var(--nr-border)] bg-[var(--nr-bg)] p-3 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium text-[var(--nr-text)]">{place.name}</p>
          <p className="mt-0.5 truncate text-[11px] text-[var(--nr-secondary)]">{place.area}</p>
        </div>
        <span className="shrink-0 font-mono text-[11px] text-[var(--nr-positive-text)] tabular-nums">
          {place.distance_km.toFixed(1)} km
        </span>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--nr-muted)]">{t.noRatingsNote}</span>
        <a
          href={place.maps_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-medium text-[var(--nr-text)] underline underline-offset-2 hover:text-[var(--nr-text)]"
        >
          {t.openInMaps}
          <ExternalLink className="h-3 w-3" strokeWidth={1.5} />
        </a>
      </div>
    </div>
  )
}
