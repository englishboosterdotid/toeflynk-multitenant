import {
  BarChart3,
  BookOpenCheck,
  CreditCard,
  Crown,
  FileBadge,
  Globe,
  GraduationCap,
  LayoutDashboard,
  LifeBuoy,
  Megaphone,
  Newspaper,
  Package,
  RotateCcw,
  School,
  Settings,
  Ticket,
  TicketPercent,
  UserCog,
  UsersRound,
  Webhook,
  Users,
  Wallet,
} from 'lucide-react'
import { AppShell, type NavItem } from '../../layouts/AppShell'
import { useI18n } from '../../lib/i18n'

export function ResellerLayout({
  slug,
  title,
  subtitle,
  children,
}: {
  slug: string
  title: string
  subtitle?: string
  children: React.ReactNode
}) {
  const { t } = useI18n()
  const base = `/${slug}/admin`
  const nav: NavItem[] = [
    { to: base, label: t('nav.overview'), icon: <LayoutDashboard size={17} />, end: true },
    { to: `${base}/analitik`, label: 'Analitik', icon: <BarChart3 size={17} /> },
    { to: `${base}/ujian`, label: t('nav.exams'), icon: <BookOpenCheck size={17} /> },
    { to: `${base}/paket`, label: t('nav.packages'), icon: <Package size={17} /> },
    { to: `${base}/promo`, label: 'Kode promo', icon: <TicketPercent size={17} /> },
    { to: `${base}/voucher`, label: 'Voucher akses', icon: <Ticket size={17} /> },
    { to: `${base}/pengumuman`, label: 'Pengumuman', icon: <Megaphone size={17} /> },
    { to: `${base}/tim`, label: 'Tim & staf', icon: <UserCog size={17} /> },
    { to: `${base}/afiliasi`, label: 'Afiliasi', icon: <UsersRound size={17} /> },
    { to: `${base}/siswa`, label: t('nav.students'), icon: <Users size={17} /> },
    { to: `${base}/kelas`, label: 'Kelas', icon: <School size={17} /> },
    { to: `${base}/pesanan`, label: t('nav.orders'), icon: <CreditCard size={17} /> },
    { to: `${base}/refund`, label: t('nav.refunds'), icon: <RotateCcw size={17} /> },
    { to: `${base}/saldo`, label: t('nav.ledger'), icon: <Wallet size={17} /> },
    { to: `${base}/attempt`, label: t('reseller.attempts'), icon: <BarChart3 size={17} /> },
    { to: `${base}/sertifikat`, label: t('reseller.certificates'), icon: <FileBadge size={17} /> },
    { to: `${base}/integrasi`, label: 'Integrasi API', icon: <Webhook size={17} /> },
    { to: `${base}/dukungan`, label: 'Dukungan', icon: <LifeBuoy size={17} /> },
    { to: `${base}/langganan`, label: 'Langganan', icon: <Crown size={17} /> },
    { to: `${base}/website`, label: t('nav.builder'), icon: <Globe size={17} /> },
    { to: `${base}/blog`, label: 'Blog', icon: <Newspaper size={17} /> },
    { to: `${base}/pengaturan`, label: t('nav.settings'), icon: <Settings size={17} /> },
  ]

  return (
    <AppShell
      nav={nav}
      title={title}
      subtitle={subtitle}
      brand={title.split('·')[0] || 'Reseller'}
      brandHref={`/${slug}`}
      slug={slug}
      notificationScope="admin"
    >
      {children}
    </AppShell>
  )
}

export const examLabel = (type: string) =>
  type === 'toefl_itp'
    ? 'TOEFL ITP'
    : type === 'toeic_lr'
      ? 'TOEIC L&R'
      : type === 'marlins'
        ? 'Marlins'
        : 'IELTS Academic'

export const ExamIcon = GraduationCap
