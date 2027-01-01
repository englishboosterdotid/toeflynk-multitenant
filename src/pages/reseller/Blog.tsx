import { useParams } from 'react-router-dom'
import { BlogAdmin } from '../../components/BlogAdmin'
import { useI18n } from '../../lib/i18n'
import { ResellerLayout } from './ResellerLayout'

export default function ResellerBlog() {
  const { slug = '' } = useParams()
  const { lang } = useI18n()
  const tr = (id: string, en: string) => (lang === 'en' ? en : id)
  return (
    <ResellerLayout
      slug={slug}
      title={tr('Blog', 'Blog')}
      subtitle={tr(
        'Tulis artikel untuk microsite dan domain tenant Anda.',
        'Write articles for your tenant microsite and domain.',
      )}
    >
      <BlogAdmin apiBase={`/api/t/${slug}/admin/blog`} uploadUrl={`/api/t/${slug}/admin/uploads`} />
    </ResellerLayout>
  )
}
