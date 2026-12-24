'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useDict } from '@/lib/i18n-context'
import { signOut } from '@/app/actions/auth'
import ThemeToggle from '@/components/ThemeToggle'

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

  const alleItems = [
    { href: '/',              label: t.nav.dashboard,     icon: 'space_dashboard' },
    { href: '/players',       label: t.nav.players,       icon: 'groups' },
    { href: '/events',        label: t.nav.calendar,      icon: 'calendar_month' },
    { href: '/oefeningen',    label: t.nav.oefeningen,    icon: 'sports_soccer' },
    { href: '/periodisering', label: t.nav.periodization, icon: 'monitoring' },
    // 'scoreboard' zit in de gesubsette Material Symbols-font — geverifieerd
    // via de GSUB-ligatuurtabel (zie components/dashboard/QuickActions.tsx).
    { href: '/inzichten',     label: t.nav.insights,      icon: 'scoreboard' },
    { href: '/settings',      label: t.nav.settings,      icon: 'settings' },
  ]
  const items = hasTeam ? alleItems : alleItems.filter((item) => item.href === '/settings')

  return (
    <>
      <nav className="flex-1 px-3 py-2 space-y-1 min-h-0 overflow-y-auto">
        {items.map((item) => {
          const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href)
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-semibold transition-colors duration-200 ${
                active
                  ? 'text-brand-accent'
                  : 'text-muted hover:bg-surface-sunken hover:text-ink'
              }`}
              style={active ? { background: 'color-mix(in srgb, var(--primary) 12%, transparent)' } : undefined}
              aria-current={active ? 'page' : undefined}
            >
              <span className={`ms text-[22px] ${active ? 'text-brand-accent' : 'text-faint'}`}>
                {item.icon}
              </span>
              <span className="flex-1">{item.label}</span>
            </Link>
          )
        })}
      </nav>

      {/* User chip + logout */}
      <div className="px-3 pb-5 pt-2">
        <div
          className="flex items-center gap-3 p-2.5 rounded-xl bg-surface-sunken"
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
          <div className="flex items-center flex-shrink-0">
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
