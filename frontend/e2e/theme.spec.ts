import { test, expect } from '@playwright/test'

const ARTIFACT_DIR = 'C:/Users/poddu/.gemini/antigravity/brain/350d7cff-27d3-42fe-b795-e3431f76aa7c'

test.describe('NextRide AI — Light & Dark Theme System E2E', () => {
  test('Default dark, toggle to light, persist on reload, sync across Passenger & Driver portals, and capture screenshots', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } })
    const page = await ctx.newPage()

    try {
      // Mock AI endpoints so ZERO live Gemini/OpenAI API calls are ever made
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

      // 1. Fresh user defaults to Dark Mode
      await page.goto('/')
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
      const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
      expect(darkBg).toBe('rgb(20, 20, 21)')

      // Header displays Sun toggle with "Switch to light mode" tooltip
      const toggle = page.getByTestId('theme-toggle').first()
      await expect(toggle).toHaveAttribute('aria-label', 'Switch to light mode')
      await expect(toggle).toHaveAttribute('title', 'Switch to light mode')
      await page.waitForTimeout(700)
      await page.screenshot({ path: `${ARTIFACT_DIR}/theme-01-home-dark.png` })

      // 2. Toggle to Light Mode -> applies immediately & updates localStorage
      await toggle.click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      await expect(toggle).toHaveAttribute('aria-label', 'Switch to dark mode')
      await expect(toggle).toHaveAttribute('title', 'Switch to dark mode')
      await expect
        .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
        .toBe('rgb(244, 244, 246)')
      expect(await page.evaluate(() => localStorage.getItem('nextride_theme'))).toBe('light')
      await page.waitForTimeout(700)
      await page.screenshot({ path: `${ARTIFACT_DIR}/theme-02-home-light.png` })

      // 3. Reload persists Light Mode (no flash back to dark)
      await page.reload()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
        'rgb(244, 244, 246)'
      )

      // 4. Ride planner in Light Mode + check map tiles natural light styling
      await page.goto('/ride')
      await page.waitForTimeout(900)
      await page.screenshot({ path: `${ARTIFACT_DIR}/theme-03-ride-light.png` })

      // 5. Login page in Light Mode
      await page.goto('/login')
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      await page.waitForTimeout(300)
      await page.screenshot({ path: `${ARTIFACT_DIR}/theme-04-login-light.png` })

      // 6. Passenger portal with mocked auth session -> check AI Companion & Activity in Light & Dark
      await page.route('**/api/auth/me', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            user: {
              id: 'usr_theme_test',
              role: 'passenger',
              name: 'Theme Tester',
              email: 'theme@test.local',
              phone: '+919000000001',
              saved_locations: [],
            },
          }),
        })
      )
      await page.route('**/api/passengers/rides', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ rides: [], active_ride: null }),
        })
      )
      await page.route('**/api/journeys', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ journeys: [], active_journey: null }),
        })
      )
      await page.route('**/api/two-stage/journeys', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ journeys: [], active_journey: null }),
        })
      )
      await page.route('**/api/reviews', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ reviews: [] }),
        })
      )
      await page.route('**/api/reviews/eligible', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ eligible_rides: [] }),
        })
      )

      await page.evaluate(() => {
        localStorage.setItem('nextride_auth_token', 'mock-theme-token-passenger')
      })
      await page.goto('/activity')
      await page.waitForTimeout(400)
      await page.getByRole('button', { name: /Open AI Travel Companion/i }).click()
      await expect(page.getByTestId('ai-companion-dialog')).toBeVisible()
      await page.waitForTimeout(300)
      await page.screenshot({ path: `${ARTIFACT_DIR}/theme-05-ai-activity-light.png` })

      // 7. Mobile viewport (390x844) in Light Mode -> toggle visible, zero horizontal overflow
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto('/')
      await page.waitForTimeout(500)
      const mobileToggle = page.getByTestId('theme-toggle').last()
      await expect(mobileToggle).toBeVisible()
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      )
      expect(overflow).toBe(false)
      await page.screenshot({ path: `${ARTIFACT_DIR}/theme-06-home-mobile-light.png` })

      // 8. Switch to Driver Portal -> Light Mode persists identically!
      await page.setViewportSize({ width: 1280, height: 860 })
      await page.unroute('**/api/auth/me')
      await page.route('**/api/auth/me', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            user: {
              id: 'drv_theme_test',
              role: 'driver',
              name: 'Karan Driver',
              email: 'drv-theme@test.local',
              phone: '+919000000002',
              vehicle_type: 'economy',
              vehicle_model: 'Maruti Dzire',
              vehicle_plate: 'TS-09-TH-1234',
              is_online: false,
              current_location: null,
              rating: null,
              total_trips: 0,
              total_earnings: 0,
            },
          }),
        })
      )
      await page.route('**/api/drivers/profile', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            driver: {
              id: 'drv_theme_test',
              role: 'driver',
              name: 'Karan Driver',
              email: 'drv-theme@test.local',
              phone: '+919000000002',
              vehicle_type: 'economy',
              vehicle_model: 'Maruti Dzire',
              vehicle_plate: 'TS-09-TH-1234',
              is_online: false,
              current_location: null,
              rating: null,
              total_trips: 0,
              total_earnings: 0,
            },
            gps_status: { eligible: false, reason: 'GPS_MISSING' },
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

      await page.goto('/driver')
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      await page.waitForTimeout(800)
      await page.screenshot({ path: `${ARTIFACT_DIR}/theme-07-driver-light.png` })

      // Toggle back to Dark Mode inside Driver Portal -> switches immediately
      await page.getByTestId('theme-toggle').first().click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
      expect(await page.evaluate(() => localStorage.getItem('nextride_theme'))).toBe('dark')
      await page.waitForTimeout(600)
      await page.screenshot({ path: `${ARTIFACT_DIR}/theme-08-driver-dark.png` })
    } finally {
      await ctx.close()
    }
  })
})
