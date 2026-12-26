import { test, expect, type Page } from '@playwright/test'

async function selectLocation(page: Page, label: string, query: string) {
  const input = page.getByRole('textbox', { name: label })
  await input.click()
  await input.fill(query)
  const firstSuggestion = page.locator('div.z-\\[60\\] button').first()
  await firstSuggestion.waitFor({ state: 'visible', timeout: 15_000 })
  await firstSuggestion.click()
}

test.describe('NextRide AI Unified UI — Metro + Ride E2E', () => {
  test('A. Unified booking shows Metro + Ride card, 3-segment map, transparency labels & rejects out-of-area', async ({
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

    // No top-level mode tabs remain
    await expect(page.getByRole('tablist')).toHaveCount(0)

    // Select Bachupally -> Jubilee Bus Station
    await selectLocation(page, 'Pickup location', 'Bachupally Hyderabad')
    await selectLocation(page, 'Destination', 'Jubilee Bus Station')
    await page.getByRole('button', { name: /See ride options/i }).click()

    // Unified journey choice cards
    await expect(page.getByRole('heading', { name: 'Choose how to travel' })).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText('Direct Ride').first()).toBeVisible()
    await expect(page.getByText('Metro + Ride').first()).toBeVisible()

    // Select Metro + Ride inside unified flow
    await page.getByRole('button', { name: /Metro \+ Ride/i }).click()
    await expect(page.getByRole('heading', { name: 'First & last-mile vehicle' })).toBeVisible()
    await expect(page.getByText(/First-mile/i).first()).toBeVisible()
    await expect(page.getByText(/HMRL-derived prototype data/i)).toBeVisible()

    // Map legend confirms 3 distinct segments + schematic label
    await expect(page.getByText('First-mile', { exact: true })).toBeVisible()
    await expect(page.getByText('Metro (schematic)', { exact: true })).toBeVisible()
    await expect(page.getByText('Last-mile', { exact: true })).toBeVisible()

    // Vehicle cards show total multimodal trip time (not raw direct ride time) when selected
    await expect(page.getByText(/total$/i).first()).toBeVisible()

    await page.waitForTimeout(800)
    await page.screenshot({ path: 'e2e/metro-plan-desktop.png' })

    // Out-of-Hyderabad route (Bengaluru) honestly rejected
    await page.goto('/ride')
    await selectLocation(page, 'Pickup location', 'Indiranagar Bengaluru')
    await expect(
      page.getByText(
        /NextRide is currently available in Hyderabad and selected surrounding areas/i
      )
    ).toBeVisible({ timeout: 15_000 })

    expect(consoleErrors, `Console errors: ${consoleErrors.join(' | ')}`).toEqual([])
  })

  test('B. Full 3-context E2E: Passenger + First-mile Driver + Last-mile Driver + GPS Denied + Manual Arrival', async ({
    browser,
  }) => {
    const pCtx = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      permissions: [], // No geolocation permission -> test GPS denied fallback!
    })
    const fmCtx = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      permissions: ['geolocation'],
      geolocation: { latitude: 17.5142, longitude: 78.3685, accuracy: 12 },
    })
    const lmCtx = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      permissions: ['geolocation'],
      geolocation: { latitude: 17.4455, longitude: 78.4972, accuracy: 12 },
    })

    const pPage = await pCtx.newPage()
    const fmPage = await fmCtx.newPage()
    const lmPage = await lmCtx.newPage()

    try {
      const uniqueEmail = `metro-e2e-${Date.now()}@example.com`
      await pPage.goto('/register?role=passenger')
      await pPage.getByLabel('Full name').fill('Metro QA Passenger')
      await pPage.getByLabel('Email address').fill(uniqueEmail)
      await pPage.getByLabel('Phone number').fill('+919111100001')
      await pPage.getByRole('textbox', { name: 'Password' }).fill('Password123')
      await pPage.getByRole('button', { name: 'Create passenger account' }).click()
      await expect(pPage).toHaveURL(/\/ride/)

      await selectLocation(pPage, 'Pickup location', 'Bachupally Hyderabad')
      await selectLocation(pPage, 'Destination', 'Jubilee Bus Station')
      await pPage.getByRole('button', { name: /See ride options/i }).click()
      await pPage.getByRole('button', { name: /Metro \+ Ride/i }).click()
      await expect(pPage.getByRole('button', { name: /Book Metro \+ Ride/i })).toBeVisible({
        timeout: 15_000,
      })
      await pPage.getByRole('button', { name: /Book Metro \+ Ride/i }).click()

      // Journey created & first-mile driver assigned
      await expect(pPage.getByText(/Journey MJ-[A-Z0-9]{6}/)).toBeVisible({ timeout: 15_000 })
      await expect(pPage.getByText('First-mile driver assigned')).toBeVisible()

      // First-mile driver logs in (separate context)
      await fmPage.goto('/login?role=driver')
      await fmPage.getByLabel('Email address').fill('hyd-firstmile@nextride.demo')
      await fmPage.getByLabel('Password').fill('DemoDriver123')
      await fmPage.getByRole('button', { name: 'Sign in as Driver' }).click()
      await expect(fmPage).toHaveURL(/\/driver/)

      await expect(fmPage.getByText('Metro first-mile')).toBeVisible({ timeout: 12_000 })
      await fmPage.getByRole('button', { name: 'Accept ride' }).click()
      await fmPage.getByRole('button', { name: 'Start ride' }).click()
      await fmPage.getByRole('button', { name: 'Complete ride' }).click()
      await fmPage.getByRole('button', { name: 'Confirm complete' }).click()

      // Passenger auto-advances to awaiting_metro_journey
      await expect(pPage.getByText('Ready for Metro')).toBeVisible({ timeout: 12_000 })
      await pPage.getByRole('button', { name: /I've boarded the Metro/i }).click()
      await expect(pPage.getByText('Metro leg active')).toBeVisible()

      // Test GPS denied notice -> manual station arrival confirmation fallback
      await pPage.getByRole('button', { name: /Share GPS/i }).click()
      await expect(pPage.getByText(/Location permission denied or unavailable/i)).toBeVisible({
        timeout: 12_000,
      })
      await pPage.getByRole('button', { name: /Reached station/i }).click()
      await expect(pPage.getByText('Approaching station')).toBeVisible()
      await expect(pPage.getByText('Arrival confirmed manually')).toBeVisible()

      // Passenger requests last-mile driver
      await pPage.getByRole('button', { name: /Request last-mile driver/i }).click()
      await expect(pPage.getByText('Last-mile driver assigned')).toBeVisible({ timeout: 12_000 })

      // Last-mile driver logs in (third separate context)
      await lmPage.goto('/login?role=driver')
      await lmPage.getByLabel('Email address').fill('hyd-lastmile@nextride.demo')
      await lmPage.getByLabel('Password').fill('DemoDriver123')
      await lmPage.getByRole('button', { name: 'Sign in as Driver' }).click()
      await expect(lmPage).toHaveURL(/\/driver/)

      await expect(lmPage.getByText('Metro last-mile')).toBeVisible({ timeout: 12_000 })
      await lmPage.getByRole('button', { name: 'Accept ride' }).click()
      await lmPage.getByRole('button', { name: 'Start ride' }).click()
      await lmPage.getByRole('button', { name: 'Complete ride' }).click()
      await lmPage.getByRole('button', { name: 'Confirm complete' }).click()

      // Passenger sees complete journey finished!
      await expect(pPage.getByRole('heading', { name: 'Completed' })).toBeVisible({
        timeout: 12_000,
      })
      await pPage.screenshot({ path: 'e2e/metro-completed-desktop.png' })
    } finally {
      await pCtx.close()
      await fmCtx.close()
      await lmCtx.close()
    }
  })

  test('C. Passenger can cancel Metro + Ride journey during first-mile stage', async ({ page }) => {
    const uniqueEmail = `metro-cancel-${Date.now()}@example.com`
    await page.goto('/register?role=passenger')
    await page.getByLabel('Full name').fill('Cancel Metro Pax')
    await page.getByLabel('Email address').fill(uniqueEmail)
    await page.getByLabel('Phone number').fill('+919222200002')
    await page.getByRole('textbox', { name: 'Password' }).fill('Password123')
    await page.getByRole('button', { name: 'Create passenger account' }).click()
    await expect(page).toHaveURL(/\/ride/)

    await selectLocation(page, 'Pickup location', 'Bachupally Hyderabad')
    await selectLocation(page, 'Destination', 'Jubilee Bus Station')
    await page.getByRole('button', { name: /See ride options/i }).click()
    await page.getByRole('button', { name: /Metro \+ Ride/i }).click()
    await page.getByRole('button', { name: /Book Metro \+ Ride/i }).click()
    await expect(page).toHaveURL(/\/ride\/active/, { timeout: 15_000 })
    await expect(page.getByRole('button', { name: 'Cancel journey' })).toBeVisible({
      timeout: 15_000,
    })
    await page.getByRole('button', { name: 'Cancel journey' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('button', { name: 'Confirm cancel' }).click()
    await expect(page.getByRole('main').getByText('Journey cancelled.')).toBeVisible({
      timeout: 12_000,
    })
  })
})
