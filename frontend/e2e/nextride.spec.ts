import { test, expect, type Page } from '@playwright/test'

async function selectLocation(page: Page, label: string, query: string) {
  const input = page.getByRole('textbox', { name: label })
  await input.click()
  await input.fill(query)
  const firstSuggestion = page.locator('div.z-\\[60\\] button').first()
  await firstSuggestion.waitFor({ state: 'visible', timeout: 15_000 })
  await firstSuggestion.click()
}

test.describe('NextRide AI Unified UI — Direct Ride & Regression E2E', () => {
  test('1. Home page loads cleanly without console errors and checks responsive viewports', async ({
    page,
  }) => {
    const consoleErrors: string[] = []
    const failedUrls: string[] = []
    page.on('response', (res) => {
      if (res.status() >= 400) {
        failedUrls.push(`${res.status()} ${res.url()}`)
      }
    })
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text()
        if (!text.includes('openstreetmap') && !text.includes('tile')) {
          consoleErrors.push(text)
        }
      }
    })

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    await expect(page.getByRole('button', { name: /Where to\?/i })).toBeVisible()
    await expect(page.locator('.leaflet-container').last()).toBeVisible()
    await expect(page.getByText('Compare Direct, Metro + Ride & Two-Stage')).toBeVisible()
    await page.waitForTimeout(1200)
    await page.screenshot({ path: 'e2e/desktop-home.png' })

    // Desktop horizontal overflow check
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    )
    expect(desktopOverflow, 'Desktop horizontal overflow detected').toBe(false)

    // Tablet viewport check
    await page.setViewportSize({ width: 768, height: 1024 })
    await page.waitForTimeout(250)
    const tabletOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    )
    expect(tabletOverflow, 'Tablet horizontal overflow detected').toBe(false)

    // Mobile viewport check + mobile menu toggle
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(250)
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    )
    expect(mobileOverflow, 'Mobile horizontal overflow detected').toBe(false)

    await expect(
      page.getByRole('navigation', { name: 'Passenger bottom navigation' }).getByRole('link', { name: 'Services' })
    ).toBeVisible()

    expect(
      consoleErrors,
      `Unexpected console errors: ${consoleErrors.join(' | ')} (failed URLs: ${failedUrls.join(', ')})`
    ).toEqual([])
  })

  test('2. Guest booking continuity + Cross-user Passenger & Driver full ride lifecycle', async ({
    browser,
  }) => {
    const passengerContext = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const driverContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      permissions: ['geolocation'],
      geolocation: { latitude: 17.4239, longitude: 78.4738, accuracy: 12 },
    })

    const pPage = await passengerContext.newPage()
    const dPage = await driverContext.newPage()

    try {
      // Guest opens Ride Planner from Home "Where to?"
      await pPage.goto('/')
      await pPage.getByRole('button', { name: /Where to\?/i }).click()
      await expect(pPage).toHaveURL(/\/ride/)
      await selectLocation(pPage, 'Pickup location', 'Banjara Hills Hyderabad')
      await selectLocation(pPage, 'Destination', 'HITEC City Hyderabad')
      await pPage.getByRole('button', { name: /See ride options/i }).click()

      // Options loaded
      await expect(pPage.getByRole('heading', { name: 'Choose how to travel' })).toBeVisible({
        timeout: 15_000,
      })

      // Choose Direct Ride inside unified panel
      await pPage.getByRole('button', { name: /Direct Ride/i }).click()
      await expect(pPage.getByRole('heading', { name: 'Choose a ride' })).toBeVisible()

      // All 4 categories display
      await expect(pPage.getByText('Bike', { exact: true }).first()).toBeVisible()
      await expect(pPage.getByText('Auto', { exact: true }).first()).toBeVisible()
      await expect(pPage.getByText('Economy', { exact: true }).first()).toBeVisible()
      await expect(pPage.getByText('Premium', { exact: true }).first()).toBeVisible()

      await pPage.getByRole('button', { name: /Economy/i }).click()
      await pPage.getByRole('button', { name: /Sign in & confirm/i }).click()

      // Redirected to login
      await expect(pPage).toHaveURL(/\/login/)
      await pPage.getByLabel('Email address').fill('passenger@nextride.demo')
      await pPage.getByLabel('Password').fill('DemoPass123')
      await pPage.getByRole('button', { name: 'Sign in as Passenger' }).click()

      // Redirected back to /ride with pickup/destination restored AND journey options loaded!
      await expect(pPage).toHaveURL(/\/ride/)
      await expect(pPage.getByRole('heading', { name: 'Choose how to travel' })).toBeVisible({
        timeout: 15_000,
      })
      await pPage.getByRole('button', { name: /Direct Ride/i }).click()
      await expect(pPage.getByRole('button', { name: /Confirm Economy/i })).toBeVisible()

      // Confirm booking as passenger
      await pPage.getByRole('button', { name: /Confirm Economy/i }).click()

      const bookingCodeText = await pPage.getByText(/Booking NR-[A-Z0-9]{6}/).textContent()
      expect(bookingCodeText).toBeTruthy()
      const bookingCode = bookingCodeText!.replace('Booking ', '').trim()

      // Verify privacy: driver email is NOT rendered on passenger screen
      await expect(pPage.getByText('driver@nextride.demo')).toHaveCount(0)

      // Driver logs in in a SEPARATE browser context
      await dPage.goto('/login?role=driver')
      await dPage.getByLabel('Email address').fill('driver@nextride.demo')
      await dPage.getByLabel('Password').fill('DemoDriver123')
      await dPage.getByRole('button', { name: 'Sign in as Driver' }).click()
      await expect(dPage).toHaveURL(/\/driver/)

      // Wait for incoming request (or pick whichever Hyderabad economy driver received it)
      await expect(dPage.getByText(bookingCode)).toBeVisible({ timeout: 12_000 })
      // Privacy check: passenger email NOT rendered to driver
      await expect(dPage.getByText('passenger@nextride.demo')).toHaveCount(0)

      // Driver accepts -> Passenger live polling updates!
      await dPage.getByRole('button', { name: 'Accept ride' }).click()
      await expect(dPage.getByRole('button', { name: 'Start ride' })).toBeVisible()
      await expect(pPage.getByRole('heading', { name: 'Driver on the way' })).toBeVisible({
        timeout: 12_000,
      })

      // Driver starts -> Passenger sees In progress
      await dPage.getByRole('button', { name: 'Start ride' }).click()
      await expect(dPage.getByRole('button', { name: 'Complete ride' })).toBeVisible()
      await expect(pPage.getByRole('heading', { name: 'Heading to destination' })).toBeVisible({
        timeout: 12_000,
      })

      // Verify NO duplicate toast rendered for the status update
      await expect(pPage.getByText('Ride status updated: in progress')).toHaveCount(1)

      // Driver completes (with confirmation modal + completion summary) -> Earnings update & history populated
      await dPage.getByRole('button', { name: 'Complete ride' }).click()
      await dPage.getByRole('button', { name: 'Confirm complete' }).click()
      await expect(dPage.getByRole('region', { name: 'Ride completion summary' })).toBeVisible({
        timeout: 12_000,
      })
      await dPage.getByRole('button', { name: 'Done' }).click()
      await expect(dPage.getByText('Waiting for ride requests')).toBeVisible({ timeout: 12_000 })
      await expect(pPage.getByRole('heading', { name: 'Ride completed' })).toBeVisible({
        timeout: 12_000,
      })

      await dPage.goto('/driver/trips')
      await expect(dPage.getByText(bookingCode)).toBeVisible()
      // Legacy /driver/rides alias still works
      await dPage.goto('/driver/rides')
      await expect(dPage.getByText(bookingCode)).toBeVisible()

      await pPage.goto('/activity')
      await expect(pPage.getByRole('button', { name: 'View details' }).first()).toBeVisible()
      await pPage.getByRole('button', { name: 'View details' }).first().click()
      await expect(pPage.getByRole('dialog')).toBeVisible()
      await expect(pPage.getByText(bookingCode)).toBeVisible()
      await expect(pPage.getByText('Timeline')).toBeVisible()

      // Passenger account & saved places (Hyderabad)
      await pPage.goto('/account')
      await expect(pPage.getByRole('main').getByText('Home', { exact: true })).toBeVisible()
      await expect(pPage.getByRole('main').getByText('Work', { exact: true })).toBeVisible()

      // Role guard check: passenger redirected away from /driver
      await pPage.goto('/driver')
      await expect(pPage).toHaveURL(/\/ride/)

      // Role guard check: driver redirected away from /rides
      await dPage.goto('/rides')
      await expect(dPage).toHaveURL(/\/driver/)
    } finally {
      await passengerContext.close()
      await driverContext.close()
    }
  })

  test('3. Fresh passenger registration + cancellation flow works via unified UI', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    const uniqueEmail = `e2e-${Date.now()}@example.com`
    await page.goto('/register?role=passenger')
    await page.getByLabel('Full name').fill('E2E Test Passenger')
    await page.getByLabel('Email address').fill(uniqueEmail)
    await page.getByLabel('Phone number').fill('+919999988888')
    await page.getByRole('textbox', { name: 'Password' }).fill('Password123')
    await page.getByRole('button', { name: 'Create passenger account' }).click()
    await expect(page).toHaveURL(/\/ride/)

    await selectLocation(page, 'Pickup location', 'Madhapur Hyderabad')
    await selectLocation(page, 'Destination', 'Gachibowli Hyderabad')
    await page.getByRole('button', { name: /See ride options/i }).click()
    await page.getByRole('button', { name: /Direct Ride/i }).click()
    await page.getByRole('button', { name: /Confirm Economy/i }).click()

    await expect(page).toHaveURL(/\/ride\/active\//, { timeout: 12_000 })
    await expect(page.getByRole('button', { name: 'Cancel ride' })).toBeVisible({ timeout: 12_000 })
    await page.getByRole('button', { name: 'Cancel ride' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('button', { name: 'Confirm cancel' }).click()
    await expect(page.getByRole('heading', { name: 'Ride cancelled' })).toBeVisible({
      timeout: 12_000,
    })
  })
})
