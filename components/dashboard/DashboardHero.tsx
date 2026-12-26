import Link from 'next/link'
import type { Dict } from '@/messages/nl'
import { FootballEvent } from '@/lib/types'
import { formatDateLong, formatTime } from '@/lib/utils'
import { dagenTussen } from '@/lib/amsterdam-dag'
import type { KaartToon } from '@/components/dashboard/vandaag-teksten'

// Hoofdkaart van het Vandaag-scherm: de belangrijkste open taak (of, als alles
// klaar is, het eerstvolgende event) met aanmeldring. Eyebrow, titel en knop
// komen van de pagina (zie vandaag-teksten.ts). Zonder telling (een gespeeld
// event of een gefaalde aanwezigheidsquery) vervalt de ring en het
// aanmeldblok. Twee layouts: een compacte mobiele kaart en de volle desktopkaart.
export default function DashboardHero({
  event,
  vandaag,
  eyebrow,
  tone,
  title,
  t,
  telling,
  primaryHref,
  primaryLabel,
  primaryIcon,
  secondaryHref,
  secondaryLabel,
}: {
  event: FootballEvent
  vandaag: string
  eyebrow: string
  tone: KaartToon
  title: string
  t: Dict
  telling: { present: number; absent: number; injured: number; squadSize: number } | null
  primaryHref: string
  primaryLabel: string
  primaryIcon: string
  secondaryHref: string
  secondaryLabel: string
}) {
  const diff = dagenTussen(vandaag, event.date)
  const rel = diff === 0 ? t.dashboard.today
    : diff === 1 ? t.dashboard.tomorrow
    : diff === -1 ? t.vandaag.whenYesterdayCap
    : diff > 1 && diff <= 7 ? t.dashboard.inDays.replace('{n}', String(diff))
    : null

  const isMatch = event.type === 'match'
  const present = telling?.present ?? 0
  const squadSize = telling?.squadSize ?? 0
  const noResponse = telling ? Math.max(0, squadSize - present - telling.absent - telling.injured) : 0
  const pct = squadSize > 0 ? Math.round((present / squadSize) * 100) : 0
  const toneColor = tone === 'probleem' ? 'var(--warning-text)' : 'var(--brand-accent)'
  const day = rel ?? formatDateLong(event.date, t.browserLocale)
  const time = event.time ? formatTime(event.time) : null
  const locationText = [event.location, isMatch && event.home_away ? (event.home_away === 'home' ? t.calendar.homeLabel : t.calendar.awayLabel) : null].filter(Boolean).join(' · ')
  const viewLabel = isMatch ? t.home.viewMatch : t.home.viewTraining
  return (
    <section className="relative surface-card p-5 sm:p-6 flex flex-col gap-4 min-w-0">
      <Link href={secondaryHref} aria-label={secondaryLabel} data-testid="hero-tile-link" className="lg:hidden absolute inset-0 z-[1] rounded-[10px]" />
      <div className="flex items-center justify-between flex-wrap gap-2">
        <span className="text-[13px] uppercase tracking-wide font-bold" style={{ color: toneColor }}>
          {tone === 'klaar' && <span className="ms text-[14px] mr-1 align-middle" aria-hidden="true">check</span>}
          {eyebrow}
        </span>
        <span className="text-sm font-semibold text-muted">{day}</span>
      </div>
      <div className="min-w-0">
        <h2 className="text-[20px] font-bold text-ink break-words leading-tight">{title}</h2>
        {time && <p className="font-display font-bold text-[36px] leading-tight tracking-tight tabular-nums text-ink mt-2">{time}</p>}
        {locationText && <p className="text-[15px] text-muted mt-1 break-words">{locationText}</p>}
      </div>
      {telling && (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline flex-wrap gap-x-2 gap-y-1">
            <span className="font-semibold text-ink">{present}/{squadSize} {t.home.present}</span>
            {noResponse > 0 && <span className="text-sm text-muted">· {t.vandaag.unknownCount.replace('{n}', String(noResponse))}</span>}
          </div>
          <div className="h-2 overflow-hidden rounded-sm bg-[var(--track)]" aria-hidden="true">
            <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-muted">
            <span>{present} {t.home.present}</span><span>{telling.absent} {t.home.absent}</span>
            <span><span className="ms text-[14px] mr-1 align-middle" aria-hidden="true">healing</span>{telling.injured} {t.home.injuredLegend}</span>
            <span>{noResponse} {t.home.noResponse}</span>
          </div>
        </div>
      )}
      <Link href={primaryHref} className="relative z-[2] w-full min-h-12 rounded-lg flex items-center justify-center gap-2 px-4 py-2.5 text-[15px] font-semibold text-white bg-primary">
        <span className="ms text-[19px]" aria-hidden="true">{primaryIcon}</span>{primaryLabel}
      </Link>
      {primaryHref !== secondaryHref && (
        <Link href={secondaryHref} aria-label={secondaryLabel} className="relative z-[2] text-center text-sm font-semibold text-brand-accent min-h-11 flex items-center justify-center gap-1">
          {viewLabel}<span className="ms text-[18px]" aria-hidden="true">chevron_right</span>
        </Link>
      )}
    </section>
  )
}
