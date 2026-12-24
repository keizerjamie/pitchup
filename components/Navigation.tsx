'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useDict } from '@/lib/i18n-context'
import AppLauncher, { LAUNCHER_ITEMS } from '@/components/AppLauncher'
import AppsIcon from '@/components/icons/AppsIcon'

export default function Navigation() {
  const pathname = usePathname()
  const t = useDict()
  const [launcherOpen, setLauncherOpen] = useState(false)

  // Launcher dicht zodra de route wisselt. Aanpassen tijdens de render i.p.v.
  // in een effect — dat laatste is een cascaderende extra render en wordt door
  // react-hooks/set-state-in-effect afgekeurd.
  const [launcherPath, setLauncherPath] = useState(pathname)
  if (launcherPath !== pathname) {
    setLauncherPath(pathname)
    setLauncherOpen(false)
  }

  if (pathname === '/login' || pathname === '/register') return null

  // Alleen de basis staat als eigen tab in de balk; de rest zit achter "Meer".
  const tabs = [
    { href: '/',         label: t.nav.dashboard, icon: 'space_dashboard' },
    { href: '/players',  label: t.nav.players,   icon: 'groups' },
    { href: '/events',   label: t.nav.calendar,  icon: 'calendar_month' },
  ]

  const routeIndex = tabs.findIndex((tab) =>
    tab.href === '/' ? pathname === '/' : pathname.startsWith(tab.href)
  )
  // Sta je op een pagina uit het launcher-paneel (Oefeningen, Periodisering,
  // Inzichten, Instellingen), dan is "Meer" de actieve tab — anders zou de balk
  // op die schermen helemaal niets markeren.
  const onLauncherRoute = LAUNCHER_ITEMS.some((item) => pathname.startsWith(item.href))
  const activeIndex = routeIndex >= 0 ? routeIndex : onLauncherRoute ? tabs.length : -1
  const launcherActive = launcherOpen || onLauncherRoute

  return (
    <>
      <AppLauncher open={launcherOpen} onClose={() => setLauncherOpen(false)} />
      <div
        className="anchor-bottom-nav app-nav-dock fixed bottom-0 left-0 right-0 z-[var(--z-nav)] md:hidden"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 10px)' }}
      >
        <div className="mx-auto max-w-lg">
          <div className="flex h-[62px] px-2">
            {tabs.map((tab, i) => {
              const active = i === activeIndex
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  className={`app-nav-control flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 relative z-10 ${
                    active ? 'active text-brand-accent' : 'text-faint'
                  }`}
                  aria-current={active ? 'page' : undefined}
                >
                  <span className="nav-icon"><span className="ms text-[23px]" aria-hidden="true">{tab.icon}</span></span>
                  <span className={`max-w-full truncate px-0.5 text-[11px] font-bold leading-[1.2]`}>
                    {tab.label}
                  </span>
                </Link>
              )
            })}

            {/* Laatste slot: app-launcher naar de onderdelen die geen eigen tab
                hebben. Een <button>, geen <Link> — hij navigeert niet zelf, maar
                opent het paneel. */}
            <button
              type="button"
              onClick={() => setLauncherOpen((v) => !v)}
              aria-expanded={launcherOpen}
              aria-haspopup="dialog"
              className={`app-nav-control flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 relative z-10 ${
                launcherActive ? 'active text-brand-accent' : 'text-faint'
              }`}
            >
              <span className="nav-icon"><AppsIcon className="w-6 h-6" /></span>
              <span className={`max-w-full truncate px-0.5 text-[11px] font-bold leading-[1.2]`}>
                {t.nav.more}
              </span>
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
