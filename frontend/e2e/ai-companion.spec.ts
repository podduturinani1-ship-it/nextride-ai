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

test.describe('NextRide AI — AI Travel Companion Phase 2 & Post-Ride Review E2E', () => {
  test('1. Floating button hidden on Driver portal; Passenger chat, retry, Telugu/Hindi, Places, History delete & Memory opt-in work', async ({
    browser,
  }) => {
    const pCtx = await browser.newContext({ viewport: { width: 1280, height: 860 } })
    const dCtx = await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: [] })
    const pPage = await pCtx.newPage()
    const dPage = await dCtx.newPage()

    try {
      // Driver portal must NOT show floating AI Companion button (use fresh driver so demo pool stays untouched)
      const drvEmail = `ai-drv-${Date.now()}@example.com`
      await dPage.goto('/register?role=driver')
      await dPage.getByLabel('Full name').fill('AI Check Driver')
      await dPage.getByLabel('Email address').fill(drvEmail)
      await dPage.getByLabel('Phone number').fill('+919866699900')
      await dPage.getByRole('textbox', { name: 'Password' }).fill('Password123')
      await dPage.getByLabel('Vehicle model').fill('Tata Punch')
      await dPage.getByLabel('License plate').fill('TS-09-AI-1010')
      await dPage.getByRole('button', { name: 'Create driver account' }).click()
      await expect(dPage).toHaveURL(/\/driver/)
      await expect(dPage.getByRole('button', { name: /Open AI Travel Companion/i })).toHaveCount(0)

      // Register fresh passenger
      const email = `ai-e2e-${Date.now()}@example.com`
      await pPage.goto('/register?role=passenger')
      await pPage.getByLabel('Full name').fill('AI QA Rider')
      await pPage.getByLabel('Email address').fill(email)
      await pPage.getByLabel('Phone number').fill('+919866600011')
      await pPage.getByRole('textbox', { name: 'Password' }).fill('Password123')
      await pPage.getByRole('button', { name: 'Create passenger account' }).click()
      await expect(pPage).toHaveURL(/\/ride/)

      // Verify floating button visible on passenger portal
      const trigger = pPage.getByRole('button', { name: /Open AI Travel Companion/i })
      await expect(trigger).toBeVisible()
      await trigger.click()

      const dialog = pPage.getByTestId('ai-companion-dialog')
      await expect(dialog).toBeVisible()

      // Verify natural greeting is displayed on open (whether AI is configured or not)
      await expect(dialog.getByText(/Hi! How can I help with your Hyderabad trip today\?/i)).toBeVisible({
        timeout: 10_000,
      })
      await pPage.waitForTimeout(300)
      await pPage.screenshot({ path: `${ARTIFACT_DIR}/ai-01-unconfigured-desktop.png` })

      // Language switching: Telugu & Hindi UI strings
      await dialog.getByRole('button', { name: 'తెలుగు' }).click()
      await expect(dialog.getByRole('heading', { name: 'ప్రయాణ సహాయకుడు' })).toBeVisible()
      await dialog.getByRole('button', { name: 'हिन्दी' }).click()
      await expect(dialog.getByRole('heading', { name: 'यात्रा सहायक' })).toBeVisible()
      await dialog.getByRole('button', { name: 'EN' }).click()
      await expect(dialog.getByRole('heading', { name: 'Travel Companion' })).toBeVisible()

      // Mock grounded Places endpoint so test stays deterministic
      await pPage.route('**/api/ai/recommendations**', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            places: [
              {
                name: 'Paradise Biryani',
                area: 'Secunderabad, Hyderabad',
                category: 'restaurants',
                place_type: 'restaurant',
                lat: 17.4411,
                lng: 78.4872,
                distance_km: 2.3,
                maps_url: 'https://www.google.com/maps/search/?api=1&query=17.4411,78.4872',
                rating: null,
                price_level: null,
                opening_hours: null,
                source: 'openstreetmap_nominatim',
              },
            ],
            category: 'restaurants',
            query: 'restaurant',
            source: 'openstreetmap_nominatim',
            error: null,
            data_limitations:
              'From OpenStreetMap Nominatim. Ratings, prices, and live opening hours are unavailable.',
            reference_location: { lat: 17.385, lng: 78.4867 },
          }),
        })
      )
      await dialog.getByRole('button', { name: 'Places' }).click()
      await expect(dialog.getByText('Paradise Biryani')).toBeVisible({ timeout: 10_000 })
      await expect(dialog.getByText(/Ratings\/hours N\/A/i)).toBeVisible()
      await expect(dialog.getByRole('link', { name: /Open in Maps/i })).toBeVisible()
      await pPage.screenshot({ path: `${ARTIFACT_DIR}/ai-02-places-desktop.png` })

      // Memory / Preferences opt-in + save + opt-out + delete (real backend API!)
      await dialog.getByRole('button', { name: 'Memory' }).click()
      await dialog.getByRole('checkbox').check()
      await dialog.getByPlaceholder(/Prefer metro/i).fill('Prefers metro for long trips')
      await dialog.getByRole('button', { name: 'Add', exact: true }).click()
      await dialog.getByRole('button', { name: 'Save preferences' }).click()
      await expect(dialog.getByText('Preferences saved.')).toBeVisible({ timeout: 10_000 })
      await dialog.getByRole('button', { name: 'Delete saved preferences' }).click()
      await dialog.getByRole('button', { name: 'Confirm delete' }).click()
      await expect(dialog.getByText('Saved preferences deleted.')).toBeVisible({ timeout: 10_000 })

      // Mock Chat: first call times out (504) -> Retry succeeds -> appears in History -> Delete with confirmation
      let chatCalls = 0
      const convId = 'aic_112233445566'
      await pPage.route('**/api/ai/chat', (route) => {
        chatCalls += 1
        if (chatCalls === 1) {
          return route.fulfill({
            status: 504,
            contentType: 'application/json',
            body: JSON.stringify({
              error: { code: 'AI_TIMEOUT', message: 'The AI service took too long to respond.' },
            }),
          })
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            conversation: {
              id: convId,
              title: 'Best biryani in Hyderabad',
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
              conversation_id: convId,
              role: 'user',
              content: 'Best biryani in Hyderabad',
              language: 'en',
              created_at: new Date().toISOString(),
            },
            assistant_message: {
              id: 'aim_a1',
              conversation_id: convId,
              role: 'assistant',
              content: 'Here is a grounded restaurant result from OpenStreetMap Nominatim.',
              language: 'en',
              provider: 'openai',
              model: 'configured-model',
              created_at: new Date().toISOString(),
            },
            recommendations: [],
            recommendations_meta: null,
            eligible_review_ride: null,
          }),
        })
      })
      await pPage.route('**/api/ai/conversations?limit=30', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            conversations: [
              {
                id: convId,
                title: 'Best biryani in Hyderabad',
                language: 'en',
                summary: null,
                summary_updated_at: null,
                message_count: 2,
                last_message_at: new Date().toISOString(),
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
            ],
            retention_policy: 'Full conversation history is stored until you delete a conversation.',
          }),
        })
      )
      await pPage.route(`**/api/ai/conversations/${convId}`, (route) => {
        if (route.request().method() === 'DELETE') {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ deleted: true, conversation_id: convId, deleted_messages: 2 }),
          })
        }
        return route.continue()
      })

      await dialog.getByRole('button', { name: 'Chat', exact: true }).click()
      await dialog.getByLabel('AI message').fill('Best biryani in Hyderabad')
      await dialog.getByRole('button', { name: 'Send' }).click()
      await expect(dialog.getByText(/took too long/i)).toBeVisible({ timeout: 8_000 })
      await dialog.getByRole('button', { name: 'Retry' }).click()
      await expect(dialog.getByText(/grounded restaurant result/i)).toBeVisible({ timeout: 8_000 })

      // Mobile viewport overflow check with panel open
      await pPage.setViewportSize({ width: 390, height: 844 })
      await pPage.waitForTimeout(300)
      const mobileOverflow = await pPage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      )
      expect(mobileOverflow).toBe(false)
      await pPage.screenshot({ path: `${ARTIFACT_DIR}/ai-03-chat-mobile.png` })

      // Delete conversation with confirmation
      await dialog.getByRole('button', { name: 'History' }).click()
      await expect(dialog.getByText('Best biryani in Hyderabad')).toBeVisible()
      await dialog.getByRole('button', { name: 'Delete conversation' }).click()
      await dialog.getByRole('button', { name: 'Confirm delete' }).click()
      await expect(dialog.getByText('Best biryani in Hyderabad')).toHaveCount(0)
    } finally {
      await pCtx.close()
      await dCtx.close()
    }
  })

  test('2. Post-ride review flow: complete ride -> auto modal -> Skip -> rate from Activity -> Rated badge persists', async ({
    browser,
  }) => {
    const pCtx = await browser.newContext({ viewport: { width: 1280, height: 860 } })
    const dCtx = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      permissions: ['geolocation'],
      geolocation: { latitude: 17.424, longitude: 78.448, accuracy: 12 },
    })
    const pPage = await pCtx.newPage()
    const dPage = await dCtx.newPage()

    try {
      const email = `rev-e2e-${Date.now()}@example.com`
      await pPage.goto('/register?role=passenger')
      await pPage.getByLabel('Full name').fill('Review QA Rider')
      await pPage.getByLabel('Email address').fill(email)
      await pPage.getByLabel('Phone number').fill('+919866622233')
      await pPage.getByRole('textbox', { name: 'Password' }).fill('Password123')
      await pPage.getByRole('button', { name: 'Create passenger account' }).click()
      await expect(pPage).toHaveURL(/\/ride/)

      await selectLocation(pPage, 'Pickup location', 'Banjara Hills Hyderabad')
      await selectLocation(pPage, 'Destination', 'HITEC City Hyderabad')
      await pPage.getByRole('button', { name: /See ride options/i }).click()
      await pPage.getByRole('button', { name: /Direct Ride/i }).click()
      await pPage.getByRole('button', { name: /Bike/i }).click()
      await pPage.getByRole('button', { name: /Confirm Bike/i }).click()
      await expect(pPage).toHaveURL(/\/ride\/active\//, { timeout: 15_000 })
      const bookingCodeMatch = (await pPage.getByText(/Booking NR-[A-Z0-9]+/).innerText()).match(/NR-[A-Z0-9]+/)
      const bookingCode = bookingCodeMatch?.[0]
      expect(bookingCode).toBeTruthy()

      // Register fresh real GPS driver inside 10 km, grant GPS, go online -> receives open request!
      const drvEmail = `rev-drv-${Date.now()}@example.com`
      await dPage.goto('/register?role=driver')
      await dPage.getByLabel('Full name').fill('Real GPS Bike Driver')
      await dPage.getByLabel('Email address').fill(drvEmail)
      await dPage.getByLabel('Phone number').fill('+919866699911')
      await dPage.getByRole('textbox', { name: 'Password' }).fill('Password123')
      await dPage.getByRole('button', { name: 'bike', exact: true }).click()
      await dPage.getByLabel('Vehicle model').fill('Honda Activa')
      await dPage.getByLabel('License plate').fill('TS-09-RV-2026')
      await dPage.getByRole('button', { name: 'Create driver account' }).click()
      await expect(dPage).toHaveURL(/\/driver/)
      await expect(dPage.getByText('GPS active')).toBeVisible({ timeout: 15_000 })
      await dPage.getByRole('button', { name: 'Go online' }).click()
      const reqCard = dPage.getByRole('region', { name: `Incoming ride request ${bookingCode}` })
      await expect(reqCard.getByRole('button', { name: 'Accept ride' })).toBeVisible({ timeout: 15_000 })
      await reqCard.getByRole('button', { name: 'Accept ride' }).click()
      await dPage.getByRole('button', { name: 'Start ride' }).click()
      await dPage.getByRole('button', { name: 'Complete ride' }).click()
      await dPage.getByRole('button', { name: 'Confirm complete' }).click()

      // Passenger automatically offered post-ride review modal
      await expect(pPage.getByRole('dialog', { name: /Rate your completed ride/i })).toBeVisible({
        timeout: 15_000,
      })
      await pPage.waitForTimeout(300)
      await pPage.screenshot({ path: `${ARTIFACT_DIR}/ai-04-review-modal.png` })

      // Skip for now
      await pPage.getByRole('button', { name: 'Skip for now' }).click()
      await expect(pPage.getByRole('dialog', { name: /Rate your completed ride/i })).toHaveCount(0)

      // Open Activity -> click Rate ride -> submit 5-star review
      await pPage.goto('/activity')
      await expect(pPage.getByRole('button', { name: 'Rate ride' })).toBeVisible({ timeout: 10_000 })
      await pPage.getByRole('button', { name: 'Rate ride' }).click()
      const revDialog = pPage.getByRole('dialog', { name: /Rate your completed ride/i })
      await revDialog.getByRole('radio', { name: '5 stars' }).click()
      await revDialog.getByLabel('Review comment').fill('Great ride across Banjara Hills!')
      await revDialog.getByRole('button', { name: 'Submit review' }).click()

      await expect(pPage.getByText('Rated 5/5')).toBeVisible({ timeout: 10_000 })
      await pPage.reload()
      await expect(pPage.getByText('Rated 5/5')).toBeVisible({ timeout: 10_000 })
    } finally {
      await pCtx.close()
      await dCtx.close()
    }
  })
})
