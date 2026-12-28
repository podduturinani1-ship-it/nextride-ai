import { lazy, Suspense } from 'react'
import { BrowserRouter, Outlet, Route, Routes } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { AuthProvider } from './context/AuthContext'
import { ThemeProvider } from './context/ThemeContext'
import { PassengerActiveRideProvider } from './context/PassengerActiveRideContext'
import { DriverProvider } from './context/DriverContext'
import { ToastProvider } from './context/ToastContext'
import { Navbar } from './components/layout/Navbar'
import { Footer } from './components/layout/Footer'
import { BottomNavigation } from './components/layout/BottomNavigation'
import { AICompanionWidget } from './components/ai/AICompanionWidget'
import { DriverShell } from './components/driver/DriverShell'
import { ProtectedRoute } from './components/common/ProtectedRoute'

const HomePage = lazy(() =>
  import('./pages/HomePage').then((m) => ({ default: m.HomePage }))
)
const ServicesPage = lazy(() =>
  import('./pages/ServicesPage').then((m) => ({ default: m.ServicesPage }))
)
const ParcelPage = lazy(() =>
  import('./pages/ParcelPage').then((m) => ({ default: m.ParcelPage }))
)
const ActivityPage = lazy(() =>
  import('./pages/ActivityPage').then((m) => ({ default: m.ActivityPage }))
)
const AccountPage = lazy(() =>
  import('./pages/AccountPage').then((m) => ({ default: m.AccountPage }))
)
const LoginPage = lazy(() =>
  import('./pages/LoginPage').then((m) => ({ default: m.LoginPage }))
)
const RegisterPage = lazy(() =>
  import('./pages/RegisterPage').then((m) => ({ default: m.RegisterPage }))
)
const PassengerDashboard = lazy(() =>
  import('./pages/PassengerDashboard').then((m) => ({ default: m.PassengerDashboard }))
)
const DriverDashboard = lazy(() =>
  import('./pages/DriverDashboard').then((m) => ({ default: m.DriverDashboard }))
)
const DriverEarningsPage = lazy(() =>
  import('./pages/DriverEarningsPage').then((m) => ({ default: m.DriverEarningsPage }))
)
const DriverRidesPage = lazy(() =>
  import('./pages/DriverRidesPage').then((m) => ({ default: m.DriverRidesPage }))
)
const DriverAccountPage = lazy(() =>
  import('./pages/DriverAccountPage').then((m) => ({ default: m.DriverAccountPage }))
)
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
)

function RouteFallback() {
  return (
    <div className="flex min-h-[55vh] items-center justify-center bg-[var(--nr-bg)]">
      <Loader2 className="h-6 w-6 animate-spin text-[var(--nr-muted)]" strokeWidth={1.5} aria-label="Loading page" />
    </div>
  )
}

function DriverLayout() {
  return (
    <ProtectedRoute role="driver">
      <DriverProvider>
        <DriverShell>
          <Outlet />
        </DriverShell>
      </DriverProvider>
    </ProtectedRoute>
  )
}

export function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <PassengerActiveRideProvider>
            <ToastProvider>
            <div className="flex min-h-screen flex-col bg-[var(--nr-bg)] text-[var(--nr-text)]">
            <Navbar />
            <main className="flex-1">
              <Suspense fallback={<RouteFallback />}>
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/services" element={<ServicesPage />} />
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<RegisterPage />} />

                  {/* Unified ride planner & dedicated active-ride tracker */}
                  <Route path="/ride" element={<PassengerDashboard />} />
                  <Route path="/ride/active" element={<PassengerDashboard />} />
                  <Route path="/ride/active/:bookingId" element={<PassengerDashboard />} />

                  {/* Parcel Delivery Service */}
                  <Route
                    path="/parcels"
                    element={
                      <ProtectedRoute role="passenger">
                        <ParcelPage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Activity (aliased from /rides for backwards compatibility) */}
                  <Route
                    path="/activity"
                    element={
                      <ProtectedRoute role="passenger">
                        <ActivityPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/rides"
                    element={
                      <ProtectedRoute role="passenger">
                        <ActivityPage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Account (aliased from /profile for backwards compatibility) */}
                  <Route
                    path="/account"
                    element={
                      <ProtectedRoute role="passenger">
                        <AccountPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/profile"
                    element={
                      <ProtectedRoute role="passenger">
                        <AccountPage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Driver portal (shared DriverProvider + DriverShell across all 4 screens) */}
                  <Route path="/driver" element={<DriverLayout />}>
                    <Route index element={<DriverDashboard />} />
                    <Route path="earnings" element={<DriverEarningsPage />} />
                    <Route path="trips" element={<DriverRidesPage />} />
                    <Route path="rides" element={<DriverRidesPage />} />
                    <Route path="account" element={<DriverAccountPage />} />
                  </Route>

                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </Suspense>
            </main>
            <Footer />
            <BottomNavigation />
            <AICompanionWidget />
          </div>
            </ToastProvider>
          </PassengerActiveRideProvider>
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  )
}

export default App
