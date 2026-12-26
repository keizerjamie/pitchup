import Link from 'next/link'
import PageHeader from '@/components/ui/PageHeader'
import { getDict } from '@/lib/i18n'
import { requireTeamContextOrLogin } from '@/lib/team-context'
import { MORE_ITEMS } from '@/lib/concept-navigation'

export default async function MorePage() {
  const [t] = await Promise.all([getDict(), requireTeamContextOrLogin()])
  return (
    <div className="max-w-3xl mx-auto px-5 lg:px-8 py-6 lg:py-8 flex flex-col gap-6">
      <PageHeader title={t.nav.more} />
      <section aria-label={t.nav.moreTitle} className="border-y border-[var(--border-soft)]">
        {MORE_ITEMS.map(item => (
          <Link key={item.href} href={item.href} className="pitchup-row">
            <span className="ms text-[23px] text-muted shrink-0" aria-hidden="true">{item.icon}</span>
            <span className="flex-1 min-w-0 text-base font-semibold">{t.nav[item.labelKey]}</span>
            <span className="ms text-[21px] text-muted shrink-0" aria-hidden="true">chevron_right</span>
          </Link>
        ))}
      </section>
    </div>
  )
}
