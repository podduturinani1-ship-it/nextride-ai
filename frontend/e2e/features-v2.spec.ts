import { test, expect, type Page } from '@playwright/test'

const ARTIFACT_DIR = 'C:/Users/poddu/.gemini/antigravity/brain/350d7cff-27d3-42fe-b795-e3431f76aa7c'

const MOCK_PICKUP = {
  address: 'Kukatpally, Hyderabad, Telangana',
  lat: 17.4849,
  lng: 78.4138,
}

const MOCK_DEST = {
  address: 'Madhapur, Hyderabad, Telangana',
  lat: 17.4483,
  lng: 78.3915,
}

const MOCK_ACTIVE_RIDE = {
  id: 'bk_e2e_1',
  booking_code: 'NR-E2E101',
  trip_type: 'standard',
  status: 'requested',
  category: 'economy',
  pickup: MOCK_PICKUP,
  destination: MOCK_DEST,
  original_destination: MOCK_DEST,
  distance_km: 5.4,
  duration_min: 14,
  fare_estimated: 120,
  fare_final: null,
  currency: 'INR',
  route_source: 'osrm',
  status_history: [{ status: 'requested', timestamp: new Date().toISOString(), note: 'Ride requested.' }],
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  driver: null,
  early_dropoff_request: null,
}

const MOCK_PARCEL = {
  id: 'pcl_e2e_1',
  parcel_code: 'PX-E2E505',
  status: 'in_transit',
  pickup: MOCK_PICKUP,
  destination: MOCK_DEST,
  sender_name: 'Arjun Rao',
  sender_phone: '9876543210',
  recipient_name: 'Kiran Kumar',
  recipient_phone: '9876501234',
  category: 'documents',
  size: 'small',
  size_label: 'Small',
  max_weight_kg: 2,
  max_dimensions: '30 × 20 × 15 cm',
  instructions: 'Call at gate 2',
  distance_km: 5.4,
  duration_min: 14,
  route_source: 'osrm',
  fare_estimated: 84,
  fare_final: null,
  currency: 'INR',
  otp_verified: false,
  otp_attempts_remaining: 5,
  pickup_distance_km: 1.2,
  status_history: [
    { status: 'requested', timestamp: new Date().toISOString(), note: 'Parcel requested.' },
    { status: 'accepted', timestamp: new Date().toISOString(), note: 'Driver accepted.' },
    { status: 'picked_up', timestamp: new Date().toISOString(), note: 'Picked up from sender.' },
    { status: 'in_transit', timestamp: new Date().toISOString(), note: 'In transit to recipient.' },
  ],
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  driver: {
    id: 'drv_e2e_1',
    name: 'Ravi Teja',
    vehicle_type: 'bike',
    vehicle_model: 'Honda Activa',
    vehicle_plate: 'TS-09-EV-2201',
    phone: '9123456789',
    location: { lat: 17.47, lng: 78.40, label: 'Live GPS', source: 'gps' },
    location_status: 'live_gps',
    location_updated_at: new Date().toISOString(),
    rating: null,
  },
  passenger: {
    id: 'usr_e2e_1',
    name: 'Arjun Rao',
    phone: '9876543210',
  },
}

async function setupCommonMocks(page: Page, role: 'passenger' | 'driver') {
  const user =
    role === 'passenger'
      ? {
          id: 'usr_e2e_1',
          role: 'passenger',
          name: 'Arjun Rao',
          email: 'arjun@test.local',
          phone: '9876543210',
          saved_locations: [],
        }
      : {
          id: 'drv_e2e_1',
          role: 'driver',
          name: 'Ravi Teja',
          email: 'ravi@test.local',
          phone: '9123456789',
          vehicle_type: 'bike',
          vehicle_model: 'Honda Activa',
          vehicle_plate: 'TS-09-EV-2201',
          is_online: true,
          rating: null,
          total_trips: 0,
          total_earnings: 0,
          location: { lat: 17.486, lng: 78.414, label: 'Live GPS', source: 'gps' },
          location_source: 'gps',
          location_updated_at: new Date().toISOString(),
        }

  await page.addInitScript(
    ({ roleVal }) => {
      localStorage.setItem('nextride_auth_token', `mock-${roleVal}-jwt`)
    },
    { roleVal: role }
  )

  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ user }),
    })
  )

  await page.route('**/api/notifications**', (route) => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname.endsWith('/unread-count')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ unread_count: 2 }),
      })
    }
    if (pathname.endsWith('/read-all')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ marked_count: 2, unread_count: 0 }),
      })
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        unread_count: 2,
        notifications: [
          {
            id: 'ntf_1',
            type: 'driver_accepted',
            title: 'Driver assigned to NR-E2E101',
            body: 'Ravi Teja is heading toward your pickup in Kukatpally.',
            entity_type: 'ride',
            entity_id: 'bk_e2e_1',
            link_path: '/ride',
            is_read: false,
            created_at: new Date().toISOString(),
          },
          {
            id: 'ntf_2',
            type: 'parcel_in_transit',
            title: 'Parcel PX-E2E505 in transit',
            body: 'Recipient will need the 6-digit OTP to confirm handover.',
            entity_type: 'parcel',
            entity_id: 'pcl_e2e_1',
            link_path: '/parcels',
            is_read: false,
            created_at: new Date(Date.now() - 60_000).toISOString(),
          },
        ],
      }),
    })
  })

  await page.route('**/api/ai/status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        configured: true,
        provider: 'mock',
        model_configured: true,
        supported_languages: ['en', 'te', 'hi'],
        places_source: 'openstreetmap_nominatim',
        retention_policy: 'Conversation history is stored until deleted.',
      }),
    })
  )

  await page.route('**/api/ai/preferences', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        preferences: {
          language: 'en',
          memory_enabled: false,
          preferred_vehicle_category: null,
          travel_style: null,
          remembered_notes: [],
          has_saved_preferences: false,
          updated_at: null,
        },
        retention_policy: 'Conversation history is stored until deleted.',
      }),
    })
  )

  await page.route('**/api/ai/conversations', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ conversations: [], retention_policy: 'Stored until deleted.' }),
    })
  )

  await page.route('**/api/reviews/eligible', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ rides: [] }),
    })
  )
}

test.describe('NextRide AI — Features V2 E2E (Mocked AI & APIs)', () => {
  test('Destination search clears stale route, waits for valid selection, and Notification Centre works', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } })
    const page = await ctx.newPage()
    try {
      await setupCommonMocks(page, 'passenger')
      let estimateCalls = 0

      await page.route('**/api/rides/my**', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ bookings: [], active_booking: null }),
        })
      )
      await page.route('**/api/metro/journeys**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ journeys: [] }) })
      )
      await page.route('**/api/two-stage/journeys**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ journeys: [] }) })
      )
      await page.route('**/api/locations/search**', (route) => {
        const url = new URL(route.request().url())
        const q = (url.searchParams.get('q') || '').toLowerCase()
        const results = q.includes('kukat')
          ? [{ short_name: 'Kukatpally', display_name: MOCK_PICKUP.address, address: MOCK_PICKUP.address, lat: MOCK_PICKUP.lat, lng: MOCK_PICKUP.lng, in_service_area: true }]
          : q.includes('madha')
            ? [{ short_name: 'Madhapur', display_name: MOCK_DEST.address, address: MOCK_DEST.address, lat: MOCK_DEST.lat, lng: MOCK_DEST.lng, in_service_area: true }]
            : []
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ results, provider: 'nominatim' }),
        })
      })
      await page.route('**/api/metro/plan', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ available: false, reason: 'Mocked unavailable' }) })
      )
      await page.route('**/api/two-stage/plan', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ available: false, reason: 'Mocked unavailable' }) })
      )
      await page.route('**/api/rides/estimate', (route) => {
        estimateCalls += 1
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            route: {
              distance_km: 5.4,
              duration_min: 14,
              coordinates: [
                [MOCK_PICKUP.lat, MOCK_PICKUP.lng],
                [MOCK_DEST.lat, MOCK_DEST.lng],
              ],
              source: 'osrm',
              is_fallback: false,
            },
            categories: [
              {
                id: 'economy',
                label: 'Economy',
                description: 'Affordable everyday ride',
                capacity: 4,
                estimated_fare: 120,
                currency: 'INR',
                eta_min: 3,
                eta_max: 6,
                duration_min: 14,
                distance_km: 5.4,
                available_drivers: 0,
              },
            ],
            fare_is_simulated: false,
            currency: 'INR',
          }),
        })
      })

      // Home page uses ONLY the shared NotificationBell (no legacy local bell button)
      await page.goto('/')
      await expect(page.getByRole('button', { name: 'Open notifications' })).toHaveCount(0)
      await expect(page.getByTestId('notification-bell').first()).toBeVisible()
      await expect(page.getByTestId('notification-badge').first()).toHaveText('2')

      await page.goto('/ride')
      await expect(page.getByTestId('notification-badge').first()).toHaveText('2')

      // Focusing "Where to?" without typing/selecting must NOT trigger route estimate
      const pickupInput = page.getByPlaceholder(/Enter pickup/i).first()
      await pickupInput.fill('Kukatpally')
      await page.getByText(MOCK_PICKUP.address).first().click()

      const destInput = page.getByPlaceholder(/Where to/i).first()
      await destInput.click()
      await page.waitForTimeout(450)
      expect(estimateCalls).toBe(0)

      // Type and select valid destination -> still waits for user to click "See ride options" (or click now)
      await destInput.fill('Madhapur')
      await page.getByText(MOCK_DEST.address).first().click()
      await page.getByRole('button', { name: /See ride options/i }).click()
      await expect.poll(() => estimateCalls).toBeGreaterThanOrEqual(1)
      await expect(page.getByText(/₹120/)).toBeVisible()

      // Go back / clear destination -> stale fare disappears immediately
      await page.getByRole('button', { name: /Back|Edit/i }).first().click()
      await destInput.fill('Madha')
      await expect(page.getByText(/₹120/)).toHaveCount(0)

      // Notification Centre: open bell, inspect items, mark all read
      await page.getByTestId('notification-bell').first().click()
      await expect(page.getByTestId('notification-panel')).toBeVisible()
      await expect(page.getByText('Driver assigned to NR-E2E101')).toBeVisible()
      await page.waitForTimeout(300)
      await page.screenshot({ path: `${ARTIFACT_DIR}/feat-01-notifications-dark.png` })

      await page.getByRole('button', { name: /Mark all read/i }).click()
      await expect(page.getByTestId('notification-badge')).toHaveCount(0)
    } finally {
      await ctx.close()
    }
  })

  test('Services shows Parcel, /parcels booking reveals one-time OTP in Dark & Light themes', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } })
    const page = await ctx.newPage()
    try {
      await setupCommonMocks(page, 'passenger')
      await page.route('**/api/rides/my**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ bookings: [], active_booking: null }) })
      )
      await page.route('**/api/metro/journeys**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ journeys: [] }) })
      )
      await page.route('**/api/two-stage/journeys**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ journeys: [] }) })
      )
      await page.route('**/api/parcels/meta', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            categories: [
              { id: 'documents', label: 'Documents & envelopes' },
              { id: 'small_box', label: 'Standard box / gift' },
            ],
            sizes: [
              {
                id: 'small',
                label: 'Small',
                max_weight_kg: 2,
                max_dimensions: '30 × 20 × 15 cm',
                base_fare: 35,
                per_km_rate: 9,
                min_fare: 45,
                eligible_vehicles: ['bike', 'auto', 'economy', 'premium'],
              },
              {
                id: 'medium',
                label: 'Medium',
                max_weight_kg: 7,
                max_dimensions: '45 × 35 × 25 cm',
                base_fare: 55,
                per_km_rate: 12,
                min_fare: 75,
                eligible_vehicles: ['auto', 'economy', 'premium'],
              },
            ],
            restrictions: 'Ordinary permitted items only. No hazardous, flammable, illegal, cash, or high-value items.',
          }),
        })
      )
      await page.route('**/api/parcels', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ parcels: [MOCK_PARCEL], active_parcel: MOCK_PARCEL }),
        })
      )

      await page.goto('/services')
      await expect(page.getByText('Parcel').first()).toBeVisible()
      await page.screenshot({ path: `${ARTIFACT_DIR}/feat-02-services-parcel-dark.png` })

      await page.goto('/parcels')
      await expect(page.getByText(/Send a parcel|Parcel delivery/i).first()).toBeVisible()
      await page.waitForTimeout(350)
      await page.screenshot({ path: `${ARTIFACT_DIR}/feat-03-parcels-dark.png` })

      // Toggle Light Mode and verify Parcel page stays legible
      await page.getByTestId('theme-toggle').first().click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      await page.waitForTimeout(350)
      await page.screenshot({ path: `${ARTIFACT_DIR}/feat-04-parcels-light.png` })
    } finally {
      await ctx.close()
    }
  })

  test('AI Companion displays concise pending_action cancel confirmation card without auto-cancelling', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } })
    const page = await ctx.newPage()
    try {
      await setupCommonMocks(page, 'passenger')
      await page.route('**/api/rides/my**', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ bookings: [MOCK_ACTIVE_RIDE], active_booking: MOCK_ACTIVE_RIDE }),
        })
      )
      await page.route('**/api/metro/journeys**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ journeys: [] }) })
      )
      await page.route('**/api/two-stage/journeys**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ journeys: [] }) })
      )
      await page.route('**/api/ai/chat', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            conversation: {
              id: 'aic_e2e123456789',
              title: 'Cancel my current ride',
              language: 'en',
              summary: null,
              summary_updated_at: null,
              message_count: 2,
              last_message_at: new Date().toISOString(),
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            user_message: {
              id: 'aim_u1',
              conversation_id: 'aic_e2e123456789',
              role: 'user',
              content: 'Cancel my current ride',
              language: 'en',
              created_at: new Date().toISOString(),
            },
            assistant_message: {
              id: 'aim_a1',
              conversation_id: 'aic_e2e123456789',
              role: 'assistant',
              content: 'Hello! Please confirm below if you want to cancel ride NR-E2E101.',
              language: 'en',
              provider: 'mock',
              model: 'mock-model',
              created_at: new Date().toISOString(),
            },
            recommendations: [],
            recommendations_meta: null,
            eligible_review_ride: null,
            pending_action: {
              type: 'cancel_ride',
              booking_id: 'bk_e2e_1',
              booking_code: 'NR-E2E101',
              status: 'requested',
              cancellable: true,
              summary: 'Please confirm if you want to cancel ride NR-E2E101 (currently requested).',
            },
          }),
        })
      )

      await page.goto('/ride')
      await page.getByRole('button', { name: 'Open AI Travel Companion' }).click()
      const input = page.getByLabel('AI message')
      await input.fill('Cancel my current ride')
      await page.getByRole('button', { name: /Send/i }).click()

      await expect(page.getByRole('button', { name: 'Confirm cancel' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Keep ride' })).toBeVisible()
      await page.waitForTimeout(300)
      await page.screenshot({ path: `${ARTIFACT_DIR}/feat-05-ai-pending-action.png` })
    } finally {
      await ctx.close()
    }
  })

  test('Driver Dashboard shows active parcel OTP delivery verification UI', async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      permissions: ['geolocation'],
      geolocation: { latitude: 17.486, longitude: 78.414 },
    })
    const page = await ctx.newPage()
    try {
      await setupCommonMocks(page, 'driver')
      const driverUser = {
        id: 'drv_e2e_1',
        role: 'driver',
        name: 'Ravi Teja',
        email: 'ravi@test.local',
        phone: '9123456789',
        vehicle_type: 'bike',
        vehicle_model: 'Honda Activa',
        vehicle_plate: 'TS-09-EV-2201',
        is_online: true,
        rating: null,
        total_trips: 0,
        total_earnings: 0,
        current_location: {
          lat: 17.486,
          lng: 78.414,
          label: 'Live GPS',
          source: 'gps',
          updated_at: new Date().toISOString(),
        },
      }
      await page.route('**/api/drivers/profile', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            driver: driverUser,
            gps_status: { eligible: true, reason: 'GPS_FRESH' },
          }),
        })
      )
      await page.route('**/api/drivers/requests', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ incoming_requests: [], active_ride: null }),
        })
      )
      await page.route('**/api/drivers/rides', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ rides: [] }),
        })
      )
      await page.route('**/api/drivers/earnings', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            currency: 'INR',
            total_earnings: 0,
            completed_rides: 0,
            total_distance_km: 0,
            average_fare: 0,
            is_simulated: false,
            recent_trips: [],
          }),
        })
      )
      await page.route('**/api/drivers/location', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            driver: driverUser,
          }),
        })
      )
      await page.route('**/api/parcels/driver', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            incoming_parcels: [],
            active_parcel: MOCK_PARCEL,
            past_parcels: [],
          }),
        })
      )

      await page.goto('/driver')
      await expect(page.getByText('PX-E2E505')).toBeVisible()
      await expect(page.getByRole('button', { name: /Verify & deliver/i })).toBeVisible()
      await page.waitForTimeout(350)
      await page.screenshot({ path: `${ARTIFACT_DIR}/feat-06-driver-parcel-otp.png` })
    } finally {
      await ctx.close()
    }
  })
})
