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

test.describe('NextRide AI — Coordinated Live Tracking E2E (Automatic GPS)', () => {
  test('Automatic device GPS -> approach route to pickup -> passenger live marker -> destination route -> stop sharing on complete', async ({
    browser,
  }) => {
    const pCtx = await browser.newContext({ viewport: { width: 1366, height: 860 } })
    const dCtx = await browser.newContext({
      viewport: { width: 1366, height: 860 },
      permissions: ['geolocation'],
      geolocation: { latitude: 17.4240, longitude: 78.4480, accuracy: 15 },
    })

    const pPage = await pCtx.newPage()
    const dPage = await dCtx.newPage()

    try {
      // 1. Driver (bike) logs in -> automatic GPS acquisition activates without any button click
      await dPage.goto('/login?role=driver')
      await dPage.getByLabel('Email address').fill('bike@nextride.demo')
      await dPage.getByLabel('Password').fill('DemoDriver123')
      await dPage.getByRole('button', { name: 'Sign in as Driver' }).click()
      await expect(dPage).toHaveURL(/\/driver/)

      await expect(dPage.getByText('GPS active')).toBeVisible({ timeout: 15_000 })
      await expect(dPage.getByRole('button', { name: /Update GPS/i })).toHaveCount(0)

      // 2. Passenger registers and books a Bike ride
      const email = `live-track-${Date.now()}@example.com`
      await pPage.goto('/register?role=passenger')
      await pPage.getByLabel('Full name').fill('Meera Live')
      await pPage.getByLabel('Email address').fill(email)
      await pPage.getByLabel('Phone number').fill('+919800055566')
      await pPage.getByRole('textbox', { name: 'Password' }).fill('Password123')
      await pPage.getByRole('button', { name: 'Create passenger account' }).click()
      await expect(pPage).toHaveURL(/\/ride/)

      await selectLocation(pPage, 'Pickup location', 'Banjara Hills Hyderabad')
      await selectLocation(pPage, 'Destination', 'HITEC City Hyderabad')
      await pPage.getByRole('button', { name: /See ride options/i }).click()
      await pPage.getByRole('button', { name: /Direct Ride/i }).click()
      await pPage.getByRole('button', { name: /Bike/i }).click()
      await pPage.getByRole('button', { name: /Confirm Bike/i }).click()
      await expect(pPage.getByText(/Booking NR-/)).toBeVisible({ timeout: 15_000 })

      // 3. Driver accepts -> sees live road route to pickup!
      await expect(dPage.getByRole('button', { name: 'Accept ride' })).toBeVisible({ timeout: 12_000 })
      await dPage.getByRole('button', { name: 'Accept ride' }).click()
      await expect(dPage.getByText(/road route to pickup/i)).toBeVisible({ timeout: 12_000 })
      await expect(dPage.getByRole('link', { name: /Navigate/i })).toBeVisible()

      // Passenger sees verified GPS source + road route to pickup
      await expect(pPage.getByText(/road route to pickup/i)).toBeVisible({ timeout: 12_000 })
      await expect(pPage.getByText('GPS', { exact: true }).first()).toBeVisible({ timeout: 12_000 })
      await dPage.waitForTimeout(600)
      await dPage.screenshot({ path: `${ARTIFACT_DIR}/gps-03-driver-approach.png` })

      // 4. Start ride -> BOTH maps switch to destination route
      await dPage.getByRole('button', { name: 'Start ride' }).click()
      await expect(dPage.getByText(/road route to drop-off/i)).toBeVisible({ timeout: 12_000 })
      await expect(pPage.getByText(/remaining road route/i)).toBeVisible({ timeout: 12_000 })

      // 5. Complete -> passenger stops seeing driver location
      await dPage.getByRole('button', { name: 'Complete ride' }).click()
      await dPage.getByRole('button', { name: 'Confirm complete' }).click()
      await expect(
        pPage.getByText(/Driver location sharing stopped after ride ended/i)
      ).toBeVisible({ timeout: 12_000 })
    } finally {
      await pCtx.close()
      await dCtx.close()
    }
  })
})
