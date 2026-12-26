'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useDict } from '@/lib/i18n-context'
import { signOut } from '@/app/actions/auth'
import ThemeToggle from '@/components/ThemeToggle'
import { CONCEPT_NAV, conceptNavActive } from '@/lib/concept-navigation'
import AppsIcon from '@/components/icons/AppsIcon'

// Prettify the email local-part into a display name + initials for the
// user chip. We only store the email, so this is the best honest label.
function personFromEmail(email: string | null, fallback: string): { name: string; initials: string | null } {
  if (!email) return { name: fallback, initials: null }
  const local = email.split('@')[0]
  const words = local.split(/[.\-_]+/).filter(Boolean)
  const name = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') || local
  const initials = (words.length >= 2
    ? words[0][0] + words[1][0]
    : local.slice(0, 2)).toUpperCase()
  return { name, initials }
}

export default function SidebarNav({
  teamName,
  userEmail,
  hasTeam,
}: {
  teamName: string | null
  userEmail: string | null
  // AC 16/52 + brief §4.2: zonder team verbergt AppShell de navigatie-items
  // op desktop, maar Instellingen (uitloggen, account verwijderen) blijft
  // bereikbaar — vandaar geen lege lijst, maar een lijst met alleen dat ene
  // item.
  hasTeam: boolean
}) {
  const pathname = usePathname()
  const t = useDict()
  const { name, initials } = personFromEmail(userEmail, t.nav.accountFallback)

  const items = hasTeam
    ? CONCEPT_NAV.map(item => ({ ...item, label: t.nav[item.labelKey] }))
    : [{ href: '/settings', label: t.nav.settings, icon: 'settings' }]


  return (
    <>
      <nav className="flex-1 px-3 py-2 space-y-1 min-h-0 overflow-y-auto">
        {items.map((item) => {
          const active = conceptNavActive(pathname, item.href)
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-semibold transition-colors duration-200 ${
                active
                  ? 'text-ink'
                  : 'text-muted hover:bg-surface-sunken hover:text-ink'
              }`}
              style={active ? { background: 'var(--surface-sunken)' } : undefined}
              aria-current={active ? 'page' : undefined}
            >
              <>{item.href === '/meer' ? <AppsIcon className="w-[22px] h-[22px] shrink-0" /> : <span className="ms text-[22px] shrink-0" aria-hidden="true">{item.icon}</span>}</>
              <span className="flex-1">{item.label}</span>
            </Link>
          )
        })}
      </nav>

      {/* User chip + logout */}
      <div className="px-3 pb-5 pt-2">
        <div
          className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg bg-surface-sunken"
          style={{ border: '1px solid var(--border-soft)' }}
        >
          <div
            className="w-9 h-9 rounded-full flex items-center justify-center text-white text-sm font-bold font-display flex-shrink-0"
            style={{ background: 'var(--primary)' }}
            aria-hidden="true"
          >
            {initials ?? <span className="ms text-[18px]">person</span>}
          </div>
          <div className="flex flex-col leading-tight flex-1 min-w-0">
            <span className="text-[13.5px] font-bold text-ink truncate">{name}</span>
            {/* Geen fallback-tekst zonder team: de vorige "Uitloggen"-fallback
                was een bestaande verrassing (geheugen.md) die nu, in de
                nieuwe lege staat, gegarandeerd zichtbaar zou zijn. De lege
                staat zelf legt al uit waarom er geen team is. */}
            {teamName && (
              <span className="text-[11.5px] font-semibold text-faint truncate">
                {teamName}
              </span>
            )}
          </div>
          <div className="flex items-center justify-between basis-full pt-1 border-t border-[var(--border-soft)]">
            <ThemeToggle />
            <form action={signOut}>
              <button
                type="submit"
                title={t.settings.logout}
                aria-label={t.settings.logout}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-faint hover:text-ink hover:bg-surface transition-colors"
              >
                <span className="ms text-[20px]">logout</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </>
  )
}
