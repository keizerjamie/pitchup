'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useDict } from '@/lib/i18n-context'
import { CONCEPT_NAV, conceptNavActive } from '@/lib/concept-navigation'
import AppsIcon from '@/components/icons/AppsIcon'

export default function Navigation() {
  const pathname = usePathname()
  const t = useDict()
  if (pathname === '/login' || pathname === '/register') return null

  return (
    <nav aria-label={t.nav.moreTitle} className="anchor-bottom-nav app-nav-dock fixed bottom-0 left-0 right-0 z-[var(--z-nav)] md:hidden"
      style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 10px)' }}>
      <div className="mx-auto max-w-lg flex h-[62px] px-2 py-1 gap-1">
        {CONCEPT_NAV.map(tab => {
          const active = conceptNavActive(pathname, tab.href)
          return (
            <Link key={tab.href} href={tab.href} aria-current={active ? 'page' : undefined}
              className={`app-nav-control flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 px-0.5 ${active ? 'active text-ink' : 'text-muted'}`}>
              {tab.href === '/meer' ? <AppsIcon className="w-6 h-6" /> : <span className="ms text-[23px]" aria-hidden="true">{tab.icon}</span>}
              <span className="max-w-full text-[13px] font-bold leading-tight text-center break-words">{t.nav[tab.labelKey]}</span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
