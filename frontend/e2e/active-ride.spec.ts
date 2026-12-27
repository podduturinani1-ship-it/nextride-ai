import { test, expect, type Page } from '@playwright/test'

const ARTIFACT_DIR = 'C:/Users/poddu/.gemini/antigravity/brain/350d7cff-27d3-42fe-b795-e3431f76aa7c'

async function selectLocation(page: Page, label: string, query: string) {
  const input = page.getByRole('textbox', { name: label })
  await input.click()
  await input.fill(query)
  const firstSuggestion = page.locator('div.z-\\[60\\] button').first()
  await firstSuggestion.waitFor({ state: 'visible', timeout: 15_000 })
  await firstSuggestion.click()
}

test.describe('NextRide AI — Active Ride Screen, Live Driver Search & Activity Cancel E2E', () => {
  test('1. Booking redirects to /ride/active/:id, persists on reload, shows banner on Home & Activity, and cancels from Activity details modal', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 })
    const uniqueEmail = `active-ux-${Date.now()}@example.com`
    await page.goto('/register?role=passenger')
    await page.getByLabel('Full name').fill('Active UX Rider')
    await page.getByLabel('Email address').fill(uniqueEmail)
    await page.getByLabel('Phone number').fill('+919855500011')
    await page.getByRole('textbox', { name: 'Password' }).fill('Password123')
    await page.getByRole('button', { name: 'Create passenger account' }).click()
    await expect(page).toHaveURL(/\/ride/)

    await selectLocation(page, 'Pickup location', 'Banjara Hills Hyderabad')
    await selectLocation(page, 'Destination', 'HITEC City Hyderabad')
    await page.getByRole('button', { name: /See ride options/i }).click()
    await page.getByRole('button', { name: /Direct Ride/i }).click()
    await page.getByRole('button', { name: /Confirm Economy/i }).click()

    // 1. Must navigate immediately to dedicated /ride/active/:id screen
    await expect(page).toHaveURL(/\/ride\/active\/bk_/, { timeout: 15_000 })
    const activeUrl = page.url()
    await expect(page.getByText(/Booking NR-/)).toBeVisible()
    await expect(
      page.getByRole('heading', { name: /Waiting for a nearby driver\.|Finding your driver/ })
    ).toBeVisible()
    await expect(
      page.getByText(/Requests are sent only to online drivers sharing fresh device GPS within 10 km\./i)
    ).toBeVisible()
    await page.waitForTimeout(800)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: `${ARTIFACT_DIR}/active-01-searching-desktop.png` })

    // 2. Reload restores active booking cleanly
    await page.reload()
    await expect(page).toHaveURL(activeUrl)
    await expect(
      page.getByRole('heading', { name: /Waiting for a nearby driver\.|Finding your driver/ })
    ).toBeVisible({
      timeout: 12_000,
    })

    // 3. Mobile layout check (no overflow)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(500)
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    )
    expect(mobileOverflow).toBe(false)
    await page.screenshot({ path: `${ARTIFACT_DIR}/active-02-searching-mobile.png` })

    // 4. Persistent banner on Home page returns to active ride
    await page.setViewportSize({ width: 1280, height: 860 })
    await page.goto('/')
    await expect(page.getByRole('link', { name: /View ride/i })).toBeVisible({ timeout: 10_000 })
    await page.getByRole('link', { name: /View ride/i }).click()
    await expect(page).toHaveURL(/\/ride\/active\//)

    // 5. Activity page shows active booking + View active ride + Cancel inside details modal
    await page.goto('/activity')
    await expect(page.getByRole('button', { name: 'View active ride' })).toBeVisible({
      timeout: 10_000,
    })
    await page.getByRole('button', { name: 'View details' }).first().click()
    const modal = page.getByRole('dialog')
    await expect(modal).toBeVisible()
    await expect(modal.getByRole('button', { name: 'View active ride' })).toBeVisible()
    await expect(modal.getByRole('button', { name: 'Cancel ride' })).toBeVisible()
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${ARTIFACT_DIR}/active-03-activity-modal.png` })

    // Cancel from details modal -> confirmation dialog -> confirms -> banner disappears!
    await modal.getByRole('button', { name: 'Cancel ride' }).click()
    const confirmDialog = page.getByRole('dialog', { name: /Cancel this ride/i })
    await expect(confirmDialog).toBeVisible()
    await confirmDialog.getByRole('button', { name: 'Confirm cancel' }).click()
    await expect(page.getByRole('link', { name: /View ride/i })).toHaveCount(0, {
      timeout: 10_000,
    })
    await expect(page.getByRole('button', { name: 'Cancel ride' })).toHaveCount(0)
  })

  test('2. No drivers available state displays honest waiting message when API reports 0 drivers', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 })
    const uniqueEmail = `nodrv-${Date.now()}@example.com`
    await page.goto('/register?role=passenger')
    await page.getByLabel('Full name').fill('No Driver Rider')
    await page.getByLabel('Email address').fill(uniqueEmail)
    await page.getByLabel('Phone number').fill('+919855500022')
    await page.getByRole('textbox', { name: 'Password' }).fill('Password123')
    await page.getByRole('button', { name: 'Create passenger account' }).click()
    await expect(page).toHaveURL(/\/ride/)

    // Mock /api/rides POST to return a booking in 'requested' status (no driver assigned)
    // and /api/drivers/nearby to return 0 live GPS drivers
    let cancelled = false
    const mockBooking = {
      id: 'bk_mock_nodrv',
      booking_code: 'NR-NODRV1',
      trip_type: 'standard',
      status: 'requested',
      category: 'economy',
      pickup: { address: 'Banjara Hills', lat: 17.417746, lng: 78.439901 },
      destination: { address: 'HITEC City, Madhapur', lat: 17.449005, lng: 78.383138 },
      distance_km: 8.2,
      duration_min: 20,
      route_source: 'osrm',
      fare_estimated: 222,
      fare_final: null,
      currency: 'INR',
      assignment_mode: 'simulated_local_pool',
      fare_is_simulated: true,
      status_history: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      driver: null,
    }
    await page.route('**/api/rides', (route) => {
      if (route.request().method() === 'POST') {
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ booking: mockBooking }),
        })
      }
      return route.continue()
    })
    await page.route('**/api/rides/bk_mock_nodrv', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          booking: { ...mockBooking, status: cancelled ? 'cancelled' : 'requested' },
        }),
      })
    )
    await page.route('**/api/rides/bk_mock_nodrv/cancel', (route) => {
      cancelled = true
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          booking: {
            ...mockBooking,
            status: 'cancelled',
            cancel_reason: 'Cancelled by passenger',
          },
        }),
      })
    })
    await page.route('**/api/drivers/nearby**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          drivers: [],
          counts: { live_gps_available: 0, simulated_online_count: 0, total_online_matching: 0 },
          radius_km: 10,
          max_age_seconds: 120,
        }),
      })
    )

    await selectLocation(page, 'Pickup location', 'Banjara Hills Hyderabad')
    await selectLocation(page, 'Destination', 'HITEC City Hyderabad')
    await page.getByRole('button', { name: /See ride options/i }).click()
    await page.getByRole('button', { name: /Direct Ride/i }).click()
    await page.getByRole('button', { name: /Confirm Economy/i }).click()

    await expect(page).toHaveURL(/\/ride\/active\/bk_mock_nodrv/, { timeout: 15_000 })
    await expect(
      page.getByRole('heading', { name: 'Waiting for a nearby driver.' })
    ).toBeVisible()
    await expect(
      page.getByText(/No eligible drivers within 10 km right now/i)
    ).toBeVisible()
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${ARTIFACT_DIR}/active-04-no-drivers.png` })

    // Cancel via confirmation dialog
    await page.getByRole('button', { name: 'Cancel ride' }).click()
    await page.getByRole('button', { name: 'Confirm cancel' }).click()
    await expect(page.getByRole('heading', { name: 'Ride cancelled' })).toBeVisible()
  })
})
