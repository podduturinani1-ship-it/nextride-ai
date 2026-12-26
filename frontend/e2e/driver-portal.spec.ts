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

async function loginDriver(page: Page, email: string, password = 'DemoDriver123') {
  await page.goto('/login?role=driver')
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in as Driver' }).click()
  await expect(page).toHaveURL(/\/driver/)
}

test.describe('NextRide AI — Mandatory Driver GPS Workflow & Redesign E2E', () => {
  test('1. No manual controls exist; denied GPS blocks Go online & auto-pauses offline; granted GPS enables Go online', async ({
    browser,
  }) => {
    // A. Register a brand-new driver with NO geolocation permission
    const deniedCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      permissions: [], // Geolocation denied
    })
    const deniedPage = await deniedCtx.newPage()
    const newDrvEmail = `gps-req-${Date.now()}@example.com`

    try {
      await deniedPage.goto('/register?role=driver')
      await deniedPage.getByLabel('Full name').fill('Neha GPS QA')
      await deniedPage.getByLabel('Email address').fill(newDrvEmail)
      await deniedPage.getByLabel('Phone number').fill('+919877711122')
      await deniedPage.getByRole('textbox', { name: 'Password' }).fill('Password123')
      await deniedPage.getByLabel('Vehicle model').fill('Tata Tigor')
      await deniedPage.getByLabel('License plate').fill('TS-09-GP-4400')
      await deniedPage.getByRole('button', { name: 'Create driver account' }).click()
      await expect(deniedPage).toHaveURL(/\/driver/)

      // Verify ZERO manual location controls remain
      await expect(deniedPage.getByRole('button', { name: /Update GPS/i })).toHaveCount(0)
      await expect(deniedPage.getByText(/Tap map to set your position/i)).toHaveCount(0)
      await expect(deniedPage.getByText(/Manual pin/i)).toHaveCount(0)

      // Permission denied -> Permission required + site settings guidance + Go online DISABLED
      await expect(deniedPage.getByText('Permission required')).toBeVisible({ timeout: 10_000 })
      await expect(deniedPage.getByText(/browser site settings/i)).toBeVisible()
      await expect(deniedPage.getByRole('button', { name: 'Go online' })).toBeDisabled()
      await expect(deniedPage.getByRole('button', { name: 'Retry location' }).first()).toBeVisible()
      await deniedPage.waitForTimeout(1200)
      await deniedPage.screenshot({ path: `${ARTIFACT_DIR}/gps-01-denied-blocked.png` })

      // Verify Account page also has NO Update GPS button
      await deniedPage.getByRole('navigation', { name: 'Driver navigation' }).getByRole('link', { name: 'Account' }).click()
      await expect(deniedPage.getByRole('heading', { name: 'Driver profile' })).toBeVisible()
      await expect(deniedPage.getByRole('heading', { name: 'Vehicle' })).toBeVisible()
      await expect(deniedPage.getByRole('button', { name: /Update GPS/i })).toHaveCount(0)
    } finally {
      await deniedCtx.close()
    }

    // B. Same driver logs in WITH geolocation granted -> auto-acquires GPS & enables Go online
    const okCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      permissions: ['geolocation'],
      geolocation: { latitude: 17.4357, longitude: 78.4446, accuracy: 14 },
    })
    const okPage = await okCtx.newPage()
    const consoleErrors: string[] = []
    okPage.on('console', (m) => {
      if (m.type() === 'error') {
        const t = m.text()
        if (!t.includes('openstreetmap') && !t.includes('tile')) consoleErrors.push(t)
      }
    })

    try {
      await loginDriver(okPage, newDrvEmail, 'Password123')
      await expect(okPage.getByText('GPS active')).toBeVisible({ timeout: 15_000 })
      await expect(okPage.getByRole('button', { name: 'Go online' }).first()).toBeEnabled()
      await okPage.screenshot({ path: `${ARTIFACT_DIR}/gps-02-active-ready.png` })

      // Simulate backend availability error -> stays offline & displays error
      await okPage.route('**/api/drivers/availability', (route) =>
        route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: { message: 'Simulated server error', code: 'TEST_ERR' } }),
        })
      )
      await okPage.getByRole('button', { name: 'Go online' }).first().click()
      await expect(okPage.getByText(/Simulated server error/i)).toBeVisible({ timeout: 8_000 })
      await expect(okPage.getByRole('heading', { name: 'You are offline' })).toBeVisible()
      await okPage.unroute('**/api/drivers/availability')

      // Go online cleanly -> survives reload
      await okPage.getByRole('button', { name: 'Go online' }).first().click()
      await expect(okPage.getByText('Waiting for ride requests')).toBeVisible({ timeout: 10_000 })
      await okPage.reload()
      await expect(okPage.getByText('GPS active')).toBeVisible({ timeout: 15_000 })
      await expect(okPage.getByText('Waiting for ride requests')).toBeVisible({ timeout: 10_000 })

      // Go offline cleanly so pool stays tidy
      await okPage.getByRole('button', { name: 'Go offline' }).click()
      await expect(okPage.getByRole('heading', { name: 'You are offline' })).toBeVisible({ timeout: 10_000 })

      // Verify Earnings & Trips pages load cleanly
      await okPage.getByRole('navigation', { name: 'Driver navigation' }).getByRole('link', { name: 'Earnings' }).click()
      await expect(okPage.getByRole('heading', { name: 'Earnings' })).toBeVisible()
      await expect(okPage.getByText(/Gross fares from completed rides/i)).toBeVisible()

      await okPage.getByRole('navigation', { name: 'Driver navigation' }).getByRole('link', { name: 'Trips' }).click()
      await expect(okPage.getByRole('heading', { name: 'Trips' })).toBeVisible()

      // Backend location save failure -> blocks Go online with clear error
      await okPage.route('**/api/drivers/location', (route) =>
        route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: { message: 'Location DB error', code: 'DB_ERR' } }),
        })
      )
      await okPage.goto('/driver')
      await expect(okPage.getByText(/Could not save GPS location to server/i)).toBeVisible({
        timeout: 12_000,
      })
      await expect(okPage.getByRole('button', { name: 'Go online' })).toBeDisabled()
      await okPage.unroute('**/api/drivers/location')

      const unexpectedErrors = consoleErrors.filter((m) => !m.includes('500 (Internal Server Error)'))
      expect(unexpectedErrors).toEqual([])
    } finally {
      await okCtx.close()
    }
  })

  test('2. Incoming -> accept -> active ride persists across reload -> active-ride return strip -> cancel modal -> responsive sweep', async ({
    browser,
  }) => {
    const pCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const dCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      permissions: ['geolocation'],
      geolocation: { latitude: 17.4239, longitude: 78.4738, accuracy: 12 },
    })
    const pPage = await pCtx.newPage()
    const dPage = await dCtx.newPage()

    try {
      const email = `drv-qa-${Date.now()}@example.com`
      await pPage.goto('/register?role=passenger')
      await pPage.getByLabel('Full name').fill('Ananya Rider')
      await pPage.getByLabel('Email address').fill(email)
      await pPage.getByLabel('Phone number').fill('+919877700011')
      await pPage.getByRole('textbox', { name: 'Password' }).fill('Password123')
      await pPage.getByRole('button', { name: 'Create passenger account' }).click()
      await expect(pPage).toHaveURL(/\/ride/)

      await selectLocation(pPage, 'Pickup location', 'Banjara Hills Hyderabad')
      await selectLocation(pPage, 'Destination', 'HITEC City Hyderabad')
      await pPage.getByRole('button', { name: /See ride options/i }).click()
      await pPage.getByRole('button', { name: /Direct Ride/i }).click()
      await pPage.getByRole('button', { name: /Confirm Economy/i }).click()
      await expect(pPage.getByText(/Booking NR-/)).toBeVisible({ timeout: 15_000 })

      const driverByName: Array<{ name: string; email: string; lat: number; lng: number }> = [
        { name: 'Rohan Verma', email: 'driver@nextride.demo', lat: 17.4239, lng: 78.4738 },
        { name: 'Srinivas Rao', email: 'hyd-firstmile@nextride.demo', lat: 17.5142, lng: 78.3685 },
        { name: 'Arjun Reddy', email: 'hyd-lastmile@nextride.demo', lat: 17.4455, lng: 78.4972 },
        { name: 'Deepak Yadav', email: 'ts-stage2@nextride.demo', lat: 17.5295, lng: 78.266 },
      ]
      const assignedCardText = (await pPage.locator('main').innerText()).toString()
      const matched = driverByName.find((d) => assignedCardText.includes(d.name))
      expect(matched, `Expected an economy driver name in passenger UI, got: ${assignedCardText.slice(0, 300)}`).toBeTruthy()
      await dCtx.setGeolocation({ latitude: matched!.lat, longitude: matched!.lng, accuracy: 12 })
      await loginDriver(dPage, matched!.email)
      await expect(dPage.locator('[aria-label="Loading ride status"]')).toHaveCount(0, {
        timeout: 10_000,
      })
      await expect(dPage.getByRole('button', { name: 'Accept ride' })).toBeVisible({ timeout: 10_000 })

      await dPage.getByRole('button', { name: 'Accept ride' }).click()
      await expect(dPage.getByRole('heading', { name: 'Head to pickup' })).toBeVisible({
        timeout: 10_000,
      })

      await dPage.reload()
      await expect(dPage.getByRole('heading', { name: 'Head to pickup' })).toBeVisible({
        timeout: 10_000,
      })

      await dPage.getByRole('navigation', { name: 'Driver navigation' }).getByRole('link', { name: 'Earnings' }).click()
      await expect(dPage.getByText(/Return to Drive/i)).toBeVisible()
      await dPage.getByText(/Return to Drive/i).click()
      await expect(dPage).toHaveURL(/\/driver$/)

      for (const vp of [
        { width: 360, height: 800 },
        { width: 390, height: 844 },
        { width: 768, height: 1024 },
        { width: 1024, height: 768 },
        { width: 1440, height: 900 },
        { width: 844, height: 390 },
      ]) {
        await dPage.setViewportSize(vp)
        await dPage.waitForTimeout(300)
        const overflow = await dPage.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        )
        expect(overflow, `Overflow at ${vp.width}x${vp.height}`).toBe(false)
      }

      await dPage.setViewportSize({ width: 1280, height: 800 })
      await dPage.getByRole('button', { name: 'Cancel ride' }).click()
      await expect(dPage.getByRole('dialog')).toBeVisible()
      await dPage.getByRole('button', { name: 'Confirm cancel' }).click()
      await expect(dPage.getByText('Waiting for ride requests')).toBeVisible({ timeout: 10_000 })
    } finally {
      await pCtx.close()
      await dCtx.close()
    }
  })

  test('3. Active ride controls remain usable even when geolocation permission is denied', async ({
    browser,
  }) => {
    const pCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const dCtx = await browser.newContext({
      viewport: { width: 1366, height: 820 },
      permissions: [], // Simulate denied/revoked GPS during an active ride
    })
    const pPage = await pCtx.newPage()
    const dPage = await dCtx.newPage()

    try {
      const email = `active-nogps-${Date.now()}@example.com`
      await pPage.goto('/register?role=passenger')
      await pPage.getByLabel('Full name').fill('Active Safe Rider')
      await pPage.getByLabel('Email address').fill(email)
      await pPage.getByLabel('Phone number').fill('+919800022233')
      await pPage.getByRole('textbox', { name: 'Password' }).fill('Password123')
      await pPage.getByRole('button', { name: 'Create passenger account' }).click()
      await expect(pPage).toHaveURL(/\/ride/)

      await selectLocation(pPage, 'Pickup location', 'Banjara Hills Hyderabad')
      await selectLocation(pPage, 'Destination', 'HITEC City Hyderabad')
      await pPage.getByRole('button', { name: /See ride options/i }).click()
      await pPage.getByRole('button', { name: /Direct Ride/i }).click()
      await pPage.getByRole('button', { name: /Premium/i }).click()
      await pPage.getByRole('button', { name: /Confirm Premium/i }).click()
      await expect(pPage.getByText(/Booking NR-/)).toBeVisible({ timeout: 15_000 })

      // Driver logs in with denied GPS -> sees warning but can STILL accept/start/complete the assigned ride safely
      await loginDriver(dPage, 'premium@nextride.demo')
      await expect(dPage.getByText('Permission required')).toBeVisible({ timeout: 10_000 })
      await expect(dPage.getByRole('button', { name: 'Accept ride' })).toBeVisible({ timeout: 12_000 })
      await dPage.getByRole('button', { name: 'Accept ride' }).click()
      await expect(dPage.getByText(/active ride remains available/i)).toBeVisible()
      await dPage.getByRole('button', { name: 'Start ride' }).click()
      await dPage.getByRole('button', { name: 'Complete ride' }).click()
      await dPage.getByRole('button', { name: 'Confirm complete' }).click()
      await expect(dPage.getByRole('region', { name: 'Ride completion summary' })).toBeVisible({
        timeout: 12_000,
      })
    } finally {
      await pCtx.close()
      await dCtx.close()
    }
  })
})
