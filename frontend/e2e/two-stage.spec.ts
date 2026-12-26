import { test, expect, type Page } from '@playwright/test'

async function selectLocation(page: Page, label: string, query: string) {
  const input = page.getByRole('textbox', { name: label })
  await input.click()
  await input.fill(query)
  const firstSuggestion = page.locator('div.z-\\[60\\] button').first()
  await firstSuggestion.waitFor({ state: 'visible', timeout: 15_000 })
  await firstSuggestion.click()
}

test.describe('NextRide AI Unified UI — Two-Stage Ride E2E', () => {
  test('A. Unified booking shows Two-Stage card, hub map legend & rejects out-of-area route', async ({
    page,
  }) => {
    const consoleErrors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text()
        if (!text.includes('openstreetmap') && !text.includes('tile')) {
          consoleErrors.push(text)
        }
      }
    })

    await page.setViewportSize({ width: 1280, height: 860 })
    await page.goto('/ride')
    await expect(page.getByRole('heading', { name: 'Plan your ride' })).toBeVisible()

    await selectLocation(page, 'Pickup location', 'Miyapur Hyderabad')
    await selectLocation(page, 'Destination', 'Isnapur Telangana')
    await page.getByRole('button', { name: /See ride options/i }).click()

    await expect(page.getByRole('heading', { name: 'Choose how to travel' })).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByRole('button', { name: /Two-Stage Ride/i })).toBeVisible()
    await page.getByRole('button', { name: /Two-Stage Ride/i }).click()

    await expect(page.getByRole('heading', { name: 'Vehicle for both legs' })).toBeVisible()
    await expect(page.getByText(/Transfer hub:/i)).toBeVisible()
    await expect(
      page.getByText(/Both drivers must explicitly accept before the split journey is confirmed/i)
    ).toBeVisible()

    // Map legend confirms Stage 1, Transfer hub, Stage 2
    await expect(page.getByText('Stage 1', { exact: true })).toBeVisible()
    await expect(page.getByText('TTransfer hub')).toBeVisible()
    await expect(page.getByText('Stage 2', { exact: true })).toBeVisible()

    await page.waitForTimeout(800)
    await page.screenshot({ path: 'e2e/two-stage-plan-desktop.png' })

    // Out-of-area route cleanly rejected
    await page.goto('/ride')
    await selectLocation(page, 'Pickup location', 'Istanbul Turkey')
    await expect(
      page.getByText(
        /NextRide is currently available in Hyderabad and selected surrounding areas/i
      )
    ).toBeVisible({ timeout: 15_000 })

    expect(consoleErrors, `Console errors: ${consoleErrors.join(' | ')}`).toEqual([])
  })

  test('B. Full 3-context E2E: Passenger + Stage 1 Driver + Stage 2 Driver', async ({ browser }) => {
    const pCtx = await browser.newContext({ viewport: { width: 1280, height: 860 } })
    const d1Ctx = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      permissions: ['geolocation'],
      geolocation: { latitude: 17.5142, longitude: 78.3685, accuracy: 12 },
    })
    const d2Ctx = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      permissions: ['geolocation'],
      geolocation: { latitude: 17.5295, longitude: 78.2660, accuracy: 12 },
    })

    const pPage = await pCtx.newPage()
    const d1Page = await d1Ctx.newPage()
    const d2Page = await d2Ctx.newPage()

    try {
      const email = `ts-e2e-${Date.now()}@example.com`
      await pPage.goto('/register?role=passenger')
      await pPage.getByLabel('Full name').fill('Two Stage QA')
      await pPage.getByLabel('Email address').fill(email)
      await pPage.getByLabel('Phone number').fill('+919444400001')
      await pPage.getByRole('textbox', { name: 'Password' }).fill('Password123')
      await pPage.getByRole('button', { name: 'Create passenger account' }).click()
      await expect(pPage).toHaveURL(/\/ride/)

      await selectLocation(pPage, 'Pickup location', 'Miyapur Hyderabad')
      await selectLocation(pPage, 'Destination', 'Isnapur Telangana')
      await pPage.getByRole('button', { name: /See ride options/i }).click()
      await pPage.getByRole('button', { name: /Two-Stage Ride/i }).click()
      await expect(pPage.getByRole('button', { name: /Request both drivers/i })).toBeVisible({
        timeout: 15_000,
      })
      await pPage.getByRole('button', { name: /Request both drivers/i }).click()

      // Must start Pending / NOT confirmed yet!
      await expect(pPage.getByText(/Journey TS-[A-Z0-9]{6}/)).toBeVisible({ timeout: 15_000 })
      await expect(pPage.getByText(/NOT confirmed yet/i)).toBeVisible()

      // Log in both Hyderabad economy drivers in separate browser contexts
      await d1Page.goto('/login?role=driver')
      await d1Page.getByLabel('Email address').fill('hyd-firstmile@nextride.demo')
      await d1Page.getByLabel('Password').fill('DemoDriver123')
      await d1Page.getByRole('button', { name: 'Sign in as Driver' }).click()
      await expect(d1Page).toHaveURL(/\/driver/)

      await d2Page.goto('/login?role=driver')
      await d2Page.getByLabel('Email address').fill('ts-stage2@nextride.demo')
      await d2Page.getByLabel('Password').fill('DemoDriver123')
      await d2Page.getByRole('button', { name: 'Sign in as Driver' }).click()
      await expect(d2Page).toHaveURL(/\/driver/)

      // Identify which driver got Leg 1 vs Leg 2 dynamically
      const d1HasLeg1 = await d1Page
        .getByText('Two-Stage · Leg 1')
        .isVisible({ timeout: 8_000 })
        .catch(() => false)
      const leg1Page = d1HasLeg1 ? d1Page : d2Page
      const leg2Page = d1HasLeg1 ? d2Page : d1Page

      await expect(leg1Page.getByText('Two-Stage · Leg 1')).toBeVisible({ timeout: 10_000 })
      await expect(leg2Page.getByText('Two-Stage · Leg 2')).toBeVisible({ timeout: 10_000 })

      // Both drivers accept explicitly
      await leg1Page.getByRole('button', { name: 'Accept ride' }).click()
      await leg2Page.getByRole('button', { name: 'Accept ride' }).click()

      // Passenger sees BOTH drivers confirmed!
      await expect(pPage.getByRole('heading', { name: 'Both drivers confirmed' })).toBeVisible({
        timeout: 12_000,
      })
      await expect(pPage.getByText('Confirmed', { exact: true })).toBeVisible()

      // Leg 1 starts & completes
      await leg1Page.getByRole('button', { name: 'Start ride' }).click()
      await expect(pPage.getByRole('heading', { name: 'Leg 1 in progress' })).toBeVisible({
        timeout: 12_000,
      })
      await leg1Page.getByRole('button', { name: 'Complete ride' }).click()
      await leg1Page.getByRole('button', { name: 'Confirm complete' }).click()
      await expect(pPage.getByRole('heading', { name: 'Arrived at transfer hub' })).toBeVisible({
        timeout: 12_000,
      })

      // Leg 2 starts & completes
      await leg2Page.getByRole('button', { name: 'Start ride' }).click()
      await expect(pPage.getByRole('heading', { name: 'Leg 2 in progress' })).toBeVisible({
        timeout: 12_000,
      })
      await leg2Page.getByRole('button', { name: 'Complete ride' }).click()
      await leg2Page.getByRole('button', { name: 'Confirm complete' }).click()

      // Completed!
      await expect(pPage.getByRole('heading', { name: 'Completed' })).toBeVisible({
        timeout: 12_000,
      })
      await pPage.screenshot({ path: 'e2e/two-stage-completed-desktop.png' })
    } finally {
      await pCtx.close()
      await d1Ctx.close()
      await d2Ctx.close()
    }
  })
})
