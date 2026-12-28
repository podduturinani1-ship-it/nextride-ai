import { test, expect } from '@playwright/test'

const ARTIFACT_DIR = 'C:/Users/poddu/.gemini/antigravity/brain/350d7cff-27d3-42fe-b795-e3431f76aa7c'

const PICKUP = { address: 'Kukatpally, Hyderabad, Telangana', lat: 17.4849, lng: 78.4138 }
const DEST = { address: 'Madhapur, Hyderabad, Telangana', lat: 17.4483, lng: 78.3915 }

const MOCK_CATEGORIES = [
  { id: 'bike', name: 'Bike', group: 'two_wheeler', group_label: 'Two-wheelers', description: 'Quick solo motorcycle ride', capacity: 1, estimated_fare: 82, currency: 'INR', eta_min: null, eta_max: null, duration_min: 14, distance_km: 5.4, is_simulated_estimate: true, online_drivers_count: 1, fare_breakdown: { base_fare: 25, distance_charge: 40.5, time_charge: 14, minimum_fare: 35 } },
  { id: 'scooter', name: 'Scooter', group: 'two_wheeler', group_label: 'Two-wheelers', description: 'Smooth solo scooter ride', capacity: 1, estimated_fare: 74, currency: 'INR', eta_min: null, eta_max: null, duration_min: 15, distance_km: 5.4, is_simulated_estimate: true, online_drivers_count: 0, fare_breakdown: { base_fare: 22, distance_charge: 37.8, time_charge: 15, minimum_fare: 32 } },
  { id: 'auto', name: 'Auto', group: 'three_wheeler', group_label: 'Three-wheelers', description: 'Everyday three-wheeler ride', capacity: 3, estimated_fare: 121, currency: 'INR', eta_min: null, eta_max: null, duration_min: 16, distance_km: 5.4, is_simulated_estimate: true, online_drivers_count: 0, fare_breakdown: { base_fare: 35, distance_charge: 64.8, time_charge: 24, minimum_fare: 50 } },
  { id: 'auto_priority', name: 'Auto Priority', group: 'three_wheeler', group_label: 'Three-wheelers', description: 'Priority-tier auto category', capacity: 3, estimated_fare: 147, currency: 'INR', eta_min: null, eta_max: null, duration_min: 16, distance_km: 5.4, is_simulated_estimate: true, online_drivers_count: 0, fare_breakdown: { base_fare: 45, distance_charge: 72.9, time_charge: 28.8, minimum_fare: 65 } },
  { id: 'economy', name: 'Economy AC', group: 'economy', group_label: 'Economy', description: 'Air-conditioned hatchback or sedan', capacity: 4, estimated_fare: 167, currency: 'INR', eta_min: null, eta_max: null, duration_min: 14, distance_km: 5.4, is_simulated_estimate: true, online_drivers_count: 0, fare_breakdown: { base_fare: 55, distance_charge: 83.7, time_charge: 28, minimum_fare: 85 } },
  { id: 'economy_non_ac', name: 'Economy Non-AC', group: 'economy', group_label: 'Economy', description: 'Budget hatchback without AC', capacity: 4, estimated_fare: 143, currency: 'INR', eta_min: null, eta_max: null, duration_min: 14, distance_km: 5.4, is_simulated_estimate: true, online_drivers_count: 0, fare_breakdown: { base_fare: 45, distance_charge: 72.9, time_charge: 25.2, minimum_fare: 70 } },
  { id: 'sedan', name: 'Sedan', group: 'premium', group_label: 'Premium', description: 'Comfortable AC sedan with boot space', capacity: 4, estimated_fare: 209, currency: 'INR', eta_min: null, eta_max: null, duration_min: 14, distance_km: 5.4, is_simulated_estimate: true, online_drivers_count: 0, fare_breakdown: { base_fare: 75, distance_charge: 99.9, time_charge: 35, minimum_fare: 115 } },
  { id: 'premium', name: 'Premier', group: 'premium', group_label: 'Premium', description: 'Spacious top-tier sedan ride', capacity: 4, estimated_fare: 256, currency: 'INR', eta_min: null, eta_max: null, duration_min: 13, distance_km: 5.4, is_simulated_estimate: true, online_drivers_count: 0, fare_breakdown: { base_fare: 95, distance_charge: 118.8, time_charge: 39, minimum_fare: 150 } },
  { id: 'xl', name: 'XL', group: 'large', group_label: 'Larger vehicles', description: 'Roomy 6-seater MPV for groups', capacity: 6, estimated_fare: 286, currency: 'INR', eta_min: null, eta_max: null, duration_min: 15, distance_km: 5.4, is_simulated_estimate: true, online_drivers_count: 0, fare_breakdown: { base_fare: 110, distance_charge: 129.6, time_charge: 48, minimum_fare: 175 } },
  { id: 'suv', name: 'SUV', group: 'large', group_label: 'Larger vehicles', description: 'Full-size SUV for extra comfort', capacity: 6, estimated_fare: 332, currency: 'INR', eta_min: null, eta_max: null, duration_min: 14, distance_km: 5.4, is_simulated_estimate: true, online_drivers_count: 0, fare_breakdown: { base_fare: 135, distance_charge: 148.5, time_charge: 49, minimum_fare: 210 } },
]

test.describe('NextRide AI — Uber-Inspired Booking Upgrade E2E', () => {
  test('Profile dropdown, Schedule + Someone else, grouped 10-vehicle picker, Promotions empty state (Desktop & Mobile)', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } })
    const page = await ctx.newPage()
    try {
      await page.addInitScript(() => {
        localStorage.setItem('nextride_auth_token', 'mock-upgrade-jwt')
        localStorage.setItem('nextride_theme', 'dark')
      })

      await page.route('**/api/auth/me', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            user: {
              id: 'usr_up_1',
              role: 'passenger',
              name: 'Navaneeth Podduturi',
              email: 'nav@test.local',
              phone: '9876543210',
              rating: 4.84,
              saved_locations: [],
            },
          }),
        })
      )
      await page.route('**/api/notifications**', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ unread_count: 0, notifications: [] }),
        })
      )
      await page.route('**/api/promotions**', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ promotions: [] }),
        })
      )
      await page.route('**/api/ai/status', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ configured: false, provider: 'mock', model_configured: false, supported_languages: ['en', 'te', 'hi'], places_source: 'openstreetmap_nominatim', retention_policy: 'Stored.' }) })
      )
      await page.route('**/api/ai/preferences', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ preferences: { language: 'en', memory_enabled: false, preferred_vehicle_category: null, travel_style: null, remembered_notes: [], has_saved_preferences: false, updated_at: null }, retention_policy: 'Stored.' }) })
      )
      await page.route('**/api/ai/conversations', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ conversations: [], retention_policy: 'Stored.' }) })
      )
      await page.route('**/api/reviews/eligible', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rides: [] }) })
      )
      await page.route('**/api/passengers/rides', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rides: [], active_ride: null }) })
      )
      await page.route('**/api/rides/my**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ bookings: [], active_booking: null }) })
      )
      await page.route('**/api/metro/journeys**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ journeys: [] }) })
      )
      await page.route('**/api/two-stage/journeys**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ journeys: [] }) })
      )
      await page.route('**/api/metro/plan', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ metro_available: false, unavailable_reason: 'Not needed for test' }) })
      )
      await page.route('**/api/two-stage/plan', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ two_stage_available: false, unavailable_reason: 'Not needed for test' }) })
      )
      await page.route('**/api/locations/search**', (route) => {
        const q = (new URL(route.request().url()).searchParams.get('q') || '').toLowerCase()
        const results = q.includes('kukat')
          ? [{ short_name: 'Kukatpally', display_name: PICKUP.address, lat: PICKUP.lat, lng: PICKUP.lng, in_service_area: true, zone_id: 'hyderabad', zone_name: 'Hyderabad' }]
          : q.includes('madha')
            ? [{ short_name: 'Madhapur', display_name: DEST.address, lat: DEST.lat, lng: DEST.lng, in_service_area: true, zone_id: 'hyderabad', zone_name: 'Hyderabad' }]
            : []
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results, source: 'nominatim' }) })
      })
      await page.route('**/api/rides/estimate', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            route: { distance_km: 5.4, duration_min: 14, coordinates: [[PICKUP.lat, PICKUP.lng], [DEST.lat, DEST.lng]], source: 'osrm', is_fallback: false, notice: null },
            categories: MOCK_CATEGORIES,
            fare_is_simulated: true,
            currency: 'INR',
          }),
        })
      )

      // 1) Uber-inspired Profile Dropdown on desktop
      await page.goto('/ride')
      await page.getByTestId('profile-menu-trigger').first().click()
      const menu = page.getByTestId('profile-menu-dropdown')
      await expect(menu).toBeVisible()
      await expect(menu.getByText('Navaneeth Podduturi')).toBeVisible()
      await expect(menu.getByText('4.84')).toBeVisible()
      await expect(menu.getByRole('menuitem', { name: 'Manage account' })).toBeVisible()
      await expect(menu.getByRole('menuitem', { name: 'Promotions' })).toBeVisible()
      await expect(menu.getByRole('menuitem', { name: 'Sign out' })).toBeVisible()
      // No Help, Activity, or fake Wallet inside dropdown
      await expect(menu.getByText('Help')).toHaveCount(0)
      await expect(menu.getByText('Activity')).toHaveCount(0)
      await expect(menu.getByText('Wallet')).toHaveCount(0)
      await page.waitForTimeout(250)
      await page.screenshot({ path: `${ARTIFACT_DIR}/upgrade-01-profile-dropdown-desktop.png` })

      // Open Promotions modal -> clean empty state
      await menu.getByRole('menuitem', { name: 'Promotions' }).click()
      await expect(page.getByText('No active offers right now')).toBeVisible()
      await page.getByRole('button', { name: /Close/i }).click()
      await expect(page.getByText('No active offers right now')).toHaveCount(0)

      // 2) Wait for /ride lazy bundle and fill Schedule + Someone else
      await expect(page.getByRole('button', { name: 'Schedule' })).toBeVisible()
      await page.getByRole('button', { name: 'Schedule' }).click()
      await expect(page.getByText('Asia/Kolkata (IST)')).toBeVisible()
      await page.getByRole('button', { name: 'Someone else' }).click()
      await page.getByLabel('Rider full name').fill('Kiran Guest')
      await page.getByLabel('Rider mobile number').fill('9876501234')

      await page.getByPlaceholder(/Enter pickup/i).first().fill('Kukatpally')
      await page.getByText(PICKUP.address).first().click()
      await page.getByPlaceholder(/Where to/i).first().fill('Madhapur')
      await page.getByText(DEST.address).first().click()
      await page.waitForTimeout(250)
      await page.screenshot({ path: `${ARTIFACT_DIR}/upgrade-02-schedule-guest-desktop.png` })

      // 3) See ride options -> Direct Ride -> Grouped 10-vehicle selection + Promotions empty state
      await page.getByRole('button', { name: /See ride options/i }).click()
      await page.getByRole('button', { name: /Direct Ride/i }).click()
      await expect(page.getByText('Two-wheelers')).toBeVisible()
      await expect(page.getByText('Three-wheelers')).toBeVisible()
      await expect(page.getByText('Larger vehicles')).toBeVisible()
      await expect(page.getByText('SUV', { exact: true }).first()).toBeVisible()
      await expect(page.getByText('Scooter', { exact: true }).first()).toBeVisible()
      await page.getByRole('button', { name: /Apply promotion/i }).click()
      await expect(page.getByText('No active offers right now.')).toBeVisible()
      await page.waitForTimeout(300)
      await page.screenshot({ path: `${ARTIFACT_DIR}/upgrade-03-vehicles-dark-desktop.png` })

      // Light mode vehicle picker check
      await page.getByTestId('theme-toggle').first().click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      await page.waitForTimeout(300)
      await page.screenshot({ path: `${ARTIFACT_DIR}/upgrade-04-vehicles-light-desktop.png` })

      // 4) Mobile viewport check
      await page.setViewportSize({ width: 390, height: 844 })
      await page.waitForTimeout(350)
      await page.screenshot({ path: `${ARTIFACT_DIR}/upgrade-05-vehicles-mobile-light.png` })
    } finally {
      await ctx.close()
    }
  })
})
