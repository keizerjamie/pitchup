export const CONCEPT_NAV = [
  { href: '/', labelKey: 'dashboard', icon: 'space_dashboard' },
  { href: '/events', labelKey: 'calendar', icon: 'calendar_month' },
  { href: '/players', labelKey: 'players', icon: 'groups' },
  { href: '/meer', labelKey: 'more', icon: 'more_horiz' },
] as const

export const MORE_ITEMS = [
  { href: '/oefeningen', icon: 'sports_soccer', labelKey: 'oefeningen' },
  { href: '/periodisering', icon: 'monitoring', labelKey: 'periodization' },
  { href: '/inzichten', icon: 'scoreboard', labelKey: 'insights' },
  { href: '/settings', icon: 'settings', labelKey: 'settings' },
] as const

function isRoute(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(prefix + '/')
}

export function conceptNavActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/'
  if (href === '/meer') return isRoute(pathname, href) || MORE_ITEMS.some(item => isRoute(pathname, item.href))
  return isRoute(pathname, href)
}
