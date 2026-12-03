import { Globe2 } from 'lucide-react'
import { useI18n } from '../lib/i18n'

export function LanguageToggle({ dark = false }: { dark?: boolean }) {
  const { lang, setLang } = useI18n()
  return (
    <button
      onClick={() => setLang(lang === 'id' ? 'en' : 'id')}
      className={
        dark
          ? 'inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-2.5 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10'
          : 'inline-flex items-center gap-1.5 rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-ink-600 hover:bg-ink-50'
      }
      title="Bahasa / Language"
    >
      <Globe2 size={14} />
      {lang === 'id' ? 'ID' : 'EN'}
    </button>
  )
}
