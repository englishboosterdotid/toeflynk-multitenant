import {
  BookOpen,
  Building2,
  CreditCard,
  LayoutDashboard,
  ListChecks,
  Newspaper,
  Radio,
  Sparkles,
  ScrollText,
  Target,
  Wallet,
  Webhook,
} from 'lucide-react'
import { AppShell, type NavItem } from '../../layouts/AppShell'
import { useI18n } from '../../lib/i18n'

export function SuperLayout({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle?: string
  children: React.ReactNode
}) {
  const { t } = useI18n()

  const nav: NavItem[] = [
    { to: '/admin', label: t('nav.overview'), icon: <LayoutDashboard size={17} />, end: true },
    { to: '/admin/tenant', label: t('nav.tenants'), icon: <Building2 size={17} /> },
    { to: '/admin/template', label: t('nav.templates'), icon: <ListChecks size={17} /> },
    { to: '/admin/bank', label: t('nav.bank'), icon: <BookOpen size={17} /> },
    { to: '/admin/skoring', label: t('nav.scoring'), icon: <Target size={17} /> },
    { to: '/admin/pesanan', label: t('nav.orders'), icon: <CreditCard size={17} /> },
    { to: '/admin/payout', label: t('nav.payouts'), icon: <Wallet size={17} /> },
    { to: '/admin/monitoring', label: t('nav.monitoring'), icon: <Radio size={17} /> },
    { to: '/admin/webhook', label: t('nav.webhooks'), icon: <Webhook size={17} /> },
    { to: '/admin/langganan', label: t('nav.plans'), icon: <Sparkles size={17} /> },
    { to: '/admin/blog', label: 'Blog', icon: <Newspaper size={17} /> },
    { to: '/admin/audit', label: t('nav.audit'), icon: <ScrollText size={17} /> },
  ]

  return (
    <AppShell nav={nav} title={title} subtitle={subtitle} brand="Toeflynk" brandHref="/">
      {children}
    </AppShell>
  )
}
