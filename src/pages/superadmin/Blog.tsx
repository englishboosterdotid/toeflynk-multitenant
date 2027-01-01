import { BlogAdmin } from '../../components/BlogAdmin'
import { useI18n } from '../../lib/i18n'
import { SuperLayout } from './SuperLayout'

export default function SuperBlog() {
  const { lang } = useI18n()
  const tr = (id: string, en: string) => (lang === 'en' ? en : id)
  return (
    <SuperLayout
      title={tr('Blog platform', 'Platform blog')}
      subtitle={tr(
        'Kelola artikel di toeflynk.com/blog untuk mendatangkan trafik organik.',
        'Manage articles on toeflynk.com/blog to bring in organic traffic.',
      )}
    >
      <BlogAdmin apiBase="/api/admin/blog" uploadUrl="/api/admin/uploads" />
    </SuperLayout>
  )
}
