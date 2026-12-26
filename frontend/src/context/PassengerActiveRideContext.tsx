import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { useAuth } from './AuthContext'
import { metroApi } from '../services/metroApi'
import { passengerApi } from '../services/rideApi'
import { twoStageApi } from '../services/twoStageApi'
import type { Booking } from '../types'
import type { Journey } from '../types/metro'
import type { TwoStageJourney } from '../types/twoStage'

export interface ActiveSummary {
  kind: 'direct' | 'metro' | 'two_stage'
  id: string
  code: string
  title: string
  status: string
}

interface PassengerActiveRideContextValue {
  activeRide: Booking | null
  activeJourney: Journey | null
  activeTwoStage: TwoStageJourney | null
  activeSummary: ActiveSummary | null
  loaded: boolean
  setActiveRide: React.Dispatch<React.SetStateAction<Booking | null>>
  setActiveJourney: React.Dispatch<React.SetStateAction<Journey | null>>
  setActiveTwoStage: React.Dispatch<React.SetStateAction<TwoStageJourney | null>>
  refreshActiveRide: () => Promise<void>
}

const PassengerActiveRideContext = createContext<PassengerActiveRideContextValue | null>(null)

function isDirectActive(bk: Booking | null): boolean {
  return Boolean(bk && bk.status !== 'completed' && bk.status !== 'cancelled')
}

function isMetroActive(j: Journey | null): boolean {
  return Boolean(j && j.status !== 'completed' && j.status !== 'cancelled')
}

function isTwoStageActive(j: TwoStageJourney | null): boolean {
  return Boolean(
    j &&
      j.status !== 'completed' &&
      j.status !== 'cancelled' &&
      j.status !== 'allocation_failed'
  )
}

export function PassengerActiveRideProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  const [activeRide, setActiveRide] = useState<Booking | null>(null)
  const [activeJourney, setActiveJourney] = useState<Journey | null>(null)
  const [activeTwoStage, setActiveTwoStage] = useState<TwoStageJourney | null>(null)
  const [loaded, setLoaded] = useState(false)

  const refreshActiveRide = useCallback(async () => {
    if (!user || user.role !== 'passenger') {
      setActiveRide(null)
      setActiveJourney(null)
      setActiveTwoStage(null)
      setLoaded(true)
      return
    }
    try {
      const [rideRes, journeyRes, tsRes] = await Promise.all([
        passengerApi.rides(),
        metroApi.listJourneys().catch(() => ({ active_journey: null, journeys: [] })),
        twoStageApi.listJourneys().catch(() => ({ active_journey: null, journeys: [] })),
      ])

      if (tsRes.active_journey) {
        setActiveTwoStage(tsRes.active_journey)
        setActiveJourney(null)
        setActiveRide(null)
      } else if (journeyRes.active_journey) {
        setActiveJourney(journeyRes.active_journey)
        setActiveTwoStage(null)
        setActiveRide(null)
      } else if (rideRes.active_ride) {
        setActiveRide(rideRes.active_ride)
        setActiveJourney(null)
        setActiveTwoStage(null)
      } else {
        setActiveRide(null)
        setActiveJourney(null)
        setActiveTwoStage(null)
      }
    } catch {
      // Preserve last known active state across transient network hiccups
    } finally {
      setLoaded(true)
    }
  }, [user])

  useEffect(() => {
    setLoaded(false)
    void refreshActiveRide()
  }, [refreshActiveRide])

  const activeSummary: ActiveSummary | null = isTwoStageActive(activeTwoStage)
    ? {
        kind: 'two_stage',
        id: activeTwoStage!.id,
        code: activeTwoStage!.journey_code,
        status: activeTwoStage!.status,
        title:
          activeTwoStage!.status === 'both_drivers_confirmed'
            ? 'Two-Stage drivers confirmed'
            : activeTwoStage!.status === 'first_stage_in_progress'
              ? 'Two-Stage Leg 1 in progress'
              : activeTwoStage!.status === 'second_stage_in_progress'
                ? 'Two-Stage Leg 2 in progress'
                : 'Two-Stage Ride active',
      }
    : isMetroActive(activeJourney)
      ? {
          kind: 'metro',
          id: activeJourney!.id,
          code: activeJourney!.journey_code,
          status: activeJourney!.status,
          title:
            activeJourney!.status === 'first_mile_in_progress'
              ? 'First-mile ride in progress'
              : activeJourney!.status === 'metro_in_progress'
                ? 'Metro leg active'
                : activeJourney!.status === 'last_mile_in_progress'
                  ? 'Last-mile ride in progress'
                  : 'Metro + Ride active',
        }
      : isDirectActive(activeRide)
        ? {
            kind: 'direct',
            id: activeRide!.id,
            code: activeRide!.booking_code,
            status: activeRide!.status,
            title:
              activeRide!.status === 'requested'
                ? 'Finding your driver'
                : activeRide!.status === 'assigned'
                  ? 'Waiting for driver confirmation'
                  : activeRide!.status === 'accepted'
                    ? 'Driver on the way'
                    : 'Heading to destination',
          }
        : null

  return (
    <PassengerActiveRideContext.Provider
      value={{
        activeRide,
        activeJourney,
        activeTwoStage,
        activeSummary,
        loaded,
        setActiveRide,
        setActiveJourney,
        setActiveTwoStage,
        refreshActiveRide,
      }}
    >
      {children}
    </PassengerActiveRideContext.Provider>
  )
}

export function usePassengerActiveRide(): PassengerActiveRideContextValue {
  const ctx = useContext(PassengerActiveRideContext)
  if (!ctx) {
    throw new Error('usePassengerActiveRide must be used within PassengerActiveRideProvider')
  }
  return ctx
}
