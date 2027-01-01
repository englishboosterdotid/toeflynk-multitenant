import { Loader2 } from 'lucide-react'
import { Component, Suspense, lazy, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { useAuth, membershipFor } from './lib/auth'
import { useI18n } from './lib/i18n'

/* Halaman dimuat lazy per rute supaya bundle awal tetap kecil. */
const AuthPage = lazy(() => import('./pages/auth/AuthPage'))
const ForgotPassword = lazy(() => import('./pages/auth/PasswordPages').then((m) => ({ default: m.ForgotPassword })))
const ResetPassword = lazy(() => import('./pages/auth/PasswordPages').then((m) => ({ default: m.ResetPassword })))
const SecurityPage = lazy(() => import('./pages/auth/SecurityPage'))
const ApiDocs = lazy(() => import('./pages/platform/ApiDocs'))
const LegalPage = lazy(() => import('./pages/platform/LegalPage'))
const Landing = lazy(() => import('./pages/platform/Landing'))
const TenantSite = lazy(() => import('./pages/public/TenantSite'))
const CheckoutPage = lazy(() => import('./pages/public/CheckoutPage'))
const OrderStatusPage = lazy(() => import('./pages/public/OrderStatusPage'))
const StudentDashboard = lazy(() => import('./pages/student/StudentDashboard'))
const StudentHistory = lazy(() => import('./pages/student/StudentHistory'))
const ExamRunner = lazy(() => import('./pages/student/ExamRunner'))
const ResultPage = lazy(() => import('./pages/student/ResultPage'))
const ReviewPage = lazy(() => import('./pages/student/ReviewPage'))
const CertificatePage = lazy(() => import('./pages/student/CertificatePage'))
const StudentSupport = lazy(() => import('./pages/student/SupportPage'))
const StudentLeaderboard = lazy(() => import('./pages/student/LeaderboardPage'))
const PracticePage = lazy(() => import('./pages/student/PracticePage'))
const StudentRefund = lazy(() => import('./pages/student/RefundPage'))
const ResellerOverview = lazy(() => import('./pages/reseller/Overview'))
const ResellerAnalytics = lazy(() => import('./pages/reseller/Analytics'))
const ResellerExamDocuments = lazy(() => import('./pages/reseller/ExamDocuments'))
const ResellerExams = lazy(() => import('./pages/reseller/Exams'))
const ResellerPackages = lazy(() => import('./pages/reseller/Packages'))
const ResellerPromos = lazy(() => import('./pages/reseller/Promos'))
const ResellerVouchers = lazy(() => import('./pages/reseller/Vouchers'))
const ResellerRefunds = lazy(() => import('./pages/reseller/Refunds'))
const ResellerAnnouncements = lazy(() => import('./pages/reseller/Announcements'))
const ResellerTeam = lazy(() => import('./pages/reseller/Team'))
const ResellerClasses = lazy(() => import('./pages/reseller/Classes'))
const ResellerAffiliates = lazy(() => import('./pages/reseller/Affiliates'))
const ResellerIntegrations = lazy(() => import('./pages/reseller/Integrations'))
const ResellerSupport = lazy(() => import('./pages/reseller/Support'))
const ResellerStudents = lazy(() => import('./pages/reseller/Students'))
const ResellerOrders = lazy(() => import('./pages/reseller/Orders'))
const ResellerLedger = lazy(() => import('./pages/reseller/Ledger'))
const ResellerAttempts = lazy(() => import('./pages/reseller/Attempts'))
const ResellerResultsReport = lazy(() => import('./pages/reseller/ResultsReport'))
const ResellerCertificates = lazy(() => import('./pages/reseller/Certificates'))
const ResellerSettings = lazy(() => import('./pages/reseller/Settings'))
const ResellerSubscription = lazy(() => import('./pages/reseller/Subscription'))
const Builder = lazy(() => import('./pages/builder/Builder'))
const SuperOverview = lazy(() => import('./pages/superadmin/Overview'))
const SuperTenants = lazy(() => import('./pages/superadmin/Tenants'))
const SuperTemplates = lazy(() => import('./pages/superadmin/Templates'))
const SuperTemplateEditor = lazy(() => import('./pages/superadmin/TemplateEditor'))
const SuperBank = lazy(() => import('./pages/superadmin/Bank'))
const SuperScoring = lazy(() => import('./pages/superadmin/Scoring'))
const SuperOrders = lazy(() => import('./pages/superadmin/Orders'))
const SuperPayouts = lazy(() => import('./pages/superadmin/Payouts'))
const SuperAudit = lazy(() => import('./pages/superadmin/Audit'))
const SuperBlog = lazy(() => import('./pages/superadmin/Blog'))
const ResellerBlog = lazy(() => import('./pages/reseller/Blog'))
const SuperMonitoring = lazy(() => import('./pages/superadmin/Monitoring'))
const SuperPlans = lazy(() => import('./pages/superadmin/Plans'))
const SuperWebhooks = lazy(() => import('./pages/superadmin/Webhooks'))

/* ------------------------------ guards ------------------------------ */

function FullPageSpinner() {
  return (
    <div className="grid min-h-screen place-items-center bg-ink-50">
      <div className="flex items-center gap-2.5 text-sm font-semibold text-ink-500">
        <Loader2 className="animate-spin" size={18} />
        Memuat…
      </div>
    </div>
  )
}

function LoginRedirect({ reason }: { reason?: string }) {
  const location = useLocation()
  return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}${reason ? `&reason=${reason}` : ''}`} replace />
}

function RequireStaff({ children }: { children: ReactNode }) {
  const { slug = '' } = useParams()
  const { user, memberships, loading } = useAuth()
  if (loading) return <FullPageSpinner />
  if (!user) return <LoginRedirect />
  const membership = membershipFor(memberships, slug)
  if (membership && (membership.role === 'owner' || membership.role === 'staff')) return <>{children}</>
  if (user.isSuperadmin) return <>{children}</>
  return <Navigate to={`/${slug}/app`} replace />
}

function RequireStudent({ children }: { children: ReactNode }) {
  const { slug = '' } = useParams()
  const { user, memberships, loading } = useAuth()
  if (loading) return <FullPageSpinner />
  if (!user) return <LoginRedirect />
  const membership = membershipFor(memberships, slug)
  if (membership) return <>{children}</>
  return <Navigate to={`/${slug}/masuk`} replace />
}

function RequireUser({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <FullPageSpinner />
  if (!user) return <LoginRedirect />
  return <>{children}</>
}

function RequireSuperadmin({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <FullPageSpinner />
  if (!user) return <LoginRedirect />
  if (!user.isSuperadmin) return <Navigate to="/" replace />
  return <>{children}</>
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (this.state.error) {
      return (
        <div className="grid min-h-screen place-items-center bg-ink-50 px-5">
          <div className="card max-w-lg p-8 text-center">
            <h1 className="text-lg font-extrabold text-ink-900">Terjadi kesalahan</h1>
            <p className="mt-2 text-sm text-ink-500">{this.state.error.message}</p>
            <button className="btn-primary mt-5" onClick={() => window.location.reload()}>
              Muat ulang
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

function NotFound() {
  const { t } = useI18n()
  return (
    <div className="grid min-h-screen place-items-center bg-ink-50 px-5">
      <div className="text-center">
        <p className="text-6xl font-extrabold text-ink-200">404</p>
        <h1 className="mt-3 text-lg font-bold text-ink-800">Halaman tidak ditemukan</h1>
        <Link to="/" className="btn-primary mt-6">
          {t('common.back')}
        </Link>
      </div>
    </div>
  )
}

/* ------------------------------ routes ------------------------------ */

export default function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<FullPageSpinner />}>
      <Routes>
        {/* platform */}
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/forgot" element={<ForgotPassword />} />
        <Route path="/reset" element={<ResetPassword />} />
        <Route path="/docs/api" element={<ApiDocs />} />
        <Route path="/legal/terms" element={<LegalPage kind="terms" />} />
        <Route path="/legal/privacy" element={<LegalPage kind="privacy" />} />
        <Route path="/legal/refund" element={<LegalPage kind="refund" />} />
        <Route
          path="/keamanan"
          element={
            <RequireUser>
              <SecurityPage />
            </RequireUser>
          }
        />

        {/* platform superadmin */}
        <Route
          path="/admin"
          element={
            <RequireSuperadmin>
              <SuperOverview />
            </RequireSuperadmin>
          }
        />
        <Route
          path="/admin/tenant"
          element={
            <RequireSuperadmin>
              <SuperTenants />
            </RequireSuperadmin>
          }
        />
        <Route
          path="/admin/template"
          element={
            <RequireSuperadmin>
              <SuperTemplates />
            </RequireSuperadmin>
          }
        />
        <Route
          path="/admin/template/:templateId"
          element={
            <RequireSuperadmin>
              <SuperTemplateEditor />
            </RequireSuperadmin>
          }
        />
        <Route
          path="/admin/bank"
          element={
            <RequireSuperadmin>
              <SuperBank />
            </RequireSuperadmin>
          }
        />
        <Route
          path="/admin/skoring"
          element={
            <RequireSuperadmin>
              <SuperScoring />
            </RequireSuperadmin>
          }
        />
        <Route
          path="/admin/pesanan"
          element={
            <RequireSuperadmin>
              <SuperOrders />
            </RequireSuperadmin>
          }
        />
        <Route
          path="/admin/payout"
          element={
            <RequireSuperadmin>
              <SuperPayouts />
            </RequireSuperadmin>
          }
        />
        <Route
          path="/admin/langganan"
          element={
            <RequireSuperadmin>
              <SuperPlans />
            </RequireSuperadmin>
          }
        />
        <Route
          path="/admin/monitoring"
          element={
            <RequireSuperadmin>
              <SuperMonitoring />
            </RequireSuperadmin>
          }
        />
        <Route
          path="/admin/webhook"
          element={
            <RequireSuperadmin>
              <SuperWebhooks />
            </RequireSuperadmin>
          }
        />
        <Route
          path="/admin/audit"
          element={
            <RequireSuperadmin>
              <SuperAudit />
            </RequireSuperadmin>
          }
        />
        <Route
          path="/admin/blog"
          element={
            <RequireSuperadmin>
              <SuperBlog />
            </RequireSuperadmin>
          }
        />

        {/* tenant scoped */}
        <Route path="/:slug/masuk" element={<TenantAuth mode="login" />} />
        <Route path="/:slug/daftar" element={<TenantAuth mode="register" />} />
        <Route path="/:slug/checkout" element={<CheckoutPage />} />
        <Route path="/:slug/status-pesanan" element={<OrderStatusPage />} />
        <Route path="/:slug/lupa" element={<ForgotPassword />} />

        <Route
          path="/:slug/app"
          element={
            <RequireStudent>
              <StudentDashboard />
            </RequireStudent>
          }
        />
        <Route
          path="/:slug/app/riwayat"
          element={
            <RequireStudent>
              <StudentHistory />
            </RequireStudent>
          }
        />
        <Route
          path="/:slug/app/ujian/:attemptId"
          element={
            <RequireStudent>
              <ExamRunner />
            </RequireStudent>
          }
        />
        <Route
          path="/:slug/app/hasil/:id"
          element={
            <RequireStudent>
              <ResultPage />
            </RequireStudent>
          }
        />
        <Route
          path="/:slug/app/hasil/:id/review"
          element={
            <RequireStudent>
              <ReviewPage />
            </RequireStudent>
          }
        />
        <Route
          path="/:slug/app/sertifikat/:serial"
          element={
            <RequireStudent>
              <CertificatePage />
            </RequireStudent>
          }
        />
        <Route
          path="/:slug/app/bantuan"
          element={
            <RequireStudent>
              <StudentSupport />
            </RequireStudent>
          }
        />
        <Route
          path="/:slug/app/papan-peringkat"
          element={
            <RequireStudent>
              <StudentLeaderboard />
            </RequireStudent>
          }
        />
        <Route
          path="/:slug/app/latihan"
          element={
            <RequireStudent>
              <PracticePage />
            </RequireStudent>
          }
        />
        <Route
          path="/:slug/app/refund"
          element={
            <RequireStudent>
              <StudentRefund />
            </RequireStudent>
          }
        />

        <Route
          path="/:slug/admin"
          element={
            <RequireStaff>
              <ResellerOverview />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/analitik"
          element={
            <RequireStaff>
              <ResellerAnalytics />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/ujian"
          element={
            <RequireStaff>
              <ResellerExams />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/paket"
          element={
            <RequireStaff>
              <ResellerPackages />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/promo"
          element={
            <RequireStaff>
              <ResellerPromos />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/voucher"
          element={
            <RequireStaff>
              <ResellerVouchers />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/pengumuman"
          element={
            <RequireStaff>
              <ResellerAnnouncements />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/tim"
          element={
            <RequireStaff>
              <ResellerTeam />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/afiliasi"
          element={
            <RequireStaff>
              <ResellerAffiliates />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/siswa"
          element={
            <RequireStaff>
              <ResellerStudents />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/kelas"
          element={
            <RequireStaff>
              <ResellerClasses />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/pesanan"
          element={
            <RequireStaff>
              <ResellerOrders />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/refund"
          element={
            <RequireStaff>
              <ResellerRefunds />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/saldo"
          element={
            <RequireStaff>
              <ResellerLedger />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/attempt"
          element={
            <RequireStaff>
              <ResellerAttempts />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/laporan"
          element={
            <RequireStaff>
              <ResellerResultsReport />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/dokumen"
          element={
            <RequireStaff>
              <ResellerExamDocuments />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/sertifikat"
          element={
            <RequireStaff>
              <ResellerCertificates />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/integrasi"
          element={
            <RequireStaff>
              <ResellerIntegrations />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/dukungan"
          element={
            <RequireStaff>
              <ResellerSupport />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/website"
          element={
            <RequireStaff>
              <Builder />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/pengaturan"
          element={
            <RequireStaff>
              <ResellerSettings />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/langganan"
          element={
            <RequireStaff>
              <ResellerSubscription />
            </RequireStaff>
          }
        />
        <Route
          path="/:slug/admin/blog"
          element={
            <RequireStaff>
              <ResellerBlog />
            </RequireStaff>
          }
        />

        {/* public tenant site — keep last so /:slug does not shadow others */}
        <Route path="/:slug" element={<TenantSite />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
    </ErrorBoundary>
  )
}

function TenantAuth({ mode }: { mode: 'login' | 'register' }) {
  const { slug = '' } = useParams()
  return <AuthPage mode={mode} tenantSlug={slug} />
}
