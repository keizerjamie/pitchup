'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import type { Dict } from '@/messages/nl'
import { FootballEvent } from '@/lib/types'
import { cn, formatTime, todayLocal, addDays } from '@/lib/utils'
import { monthMatrix, sameMonth } from '@/lib/calendar.mjs'
import { useDict } from '@/lib/i18n-context'
import UploadIcon from '@/components/icons/UploadIcon'
import { buttonClasses } from '@/components/ui/Button'

interface Props {
  events: FootballEvent[]
  attendanceMap: Record<string, { present: number; total: number }>
  canEdit: boolean
}

// Type-accentkleuren als thema-tokens, zodat ze in licht én donker leesbaar
// zijn (ze dienen ook als tekstkleur voor de tijd). Designronde 3: training
// groen en wedstrijd blauw, gelijk aan de typekeuze in "Nieuw event" — eerder
// waren het teal en groen en dus nauwelijks uit elkaar te houden.
const TRAINING = 'var(--brand-accent)'  // groen: #107b38 licht / #4ade80 donker
const MATCH = 'var(--panel-blue-fg)'    // blauw: #2563eb licht / #93b4fb donker
const colorFor = (e: FootballEvent) => (e.type === 'match' ? MATCH : TRAINING)

function eventTitle(event: FootballEvent, t: Dict): string {
  if (event.type === 'match') return event.opponent ? `vs ${event.opponent}` : t.event.match
  return t.calendar.trainingLabel
}

export default function CalendarView({ events, attendanceMap, canEdit }: Props) {
  const t = useDict()
  const locale = t.browserLocale
  const today = todayLocal()

  const [ym, setYm] = useState(() => {
    const [year, month] = today.split('-').map(Number)
    return { year, month }
  })

  const eventsByDate = useMemo(() => {
    const map: Record<string, FootballEvent[]> = {}
    for (const e of events) (map[e.date] ??= []).push(e)
    for (const key in map) map[key].sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''))
    return map
  }, [events])

  const [mode, setMode] = useState<'week' | 'month'>('week')
  const [anchor, setAnchor] = useState(today)
  const [selected, setSelected] = useState<string | null>(null)
  const weekStart = addDays(anchor, -((new Date(anchor + 'T12:00:00').getDay() + 6) % 7))
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const weeks = useMemo(() => monthMatrix(ym.year, ym.month), [ym])
  const monthLabel = new Date(ym.year, ym.month - 1, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' })
  const weekLabel = new Date(weekStart + 'T12:00:00').toLocaleDateString(locale, { day: 'numeric', month: 'short' }) + ' – ' +
    new Date(weekDays[6] + 'T12:00:00').toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  const allDays = mode === 'week' ? weekDays : weeks.flat().filter(d => sameMonth(d, ym.year, ym.month))
  const eventDays = allDays.filter(d => (!selected || d === selected) && eventsByDate[d]?.length)

  function shift(delta: number) {
    setSelected(null)
    if (mode === 'week') setAnchor(a => addDays(a, delta * 7))
    else setYm(({ year, month }) => {
      const m = month + delta
      return m < 1 ? { year: year - 1, month: 12 } : m > 12 ? { year: year + 1, month: 1 } : { year, month: m }
    })
  }
  function goToday() {
    const [year, month] = today.split('-').map(Number)
    setYm({ year, month })
    setAnchor(today)
    setSelected(null)
  }
  function changeMode(next: 'week' | 'month') {
    if (next === 'month') {
      const [year, month] = anchor.split('-').map(Number)
      setYm({ year, month })
    } else {
      const [year, month] = anchor.split('-').map(Number)
      if (year !== ym.year || month !== ym.month) setAnchor(`${ym.year}-${String(ym.month).padStart(2, '0')}-01`)
    }
    setMode(next)
    setSelected(null)
  }

  return (
    <div className="max-w-[920px] mx-auto flex flex-col gap-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <h1 className="page-title">{t.calendar.title}</h1>
        {canEdit && <div className="flex gap-2 flex-wrap">
          <Link href="/events/bulk" className={buttonClasses({ variant:'secondary' })}>
            <UploadIcon className="w-[19px] h-[19px]" />{t.event.bulk.fabLabel}
          </Link>
          <Link href="/events/new" className={buttonClasses()}><span className="ms text-[19px]" aria-hidden="true">add</span>{t.home.newEvent}</Link>
        </div>}
      </div>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex gap-1 border border-[var(--border-soft)] rounded-lg p-1 bg-surface">
          {(['week','month'] as const).map(m => <button key={m} type="button" onClick={() => changeMode(m)} aria-pressed={mode===m}
            className={cn('min-h-10 rounded-md px-3 text-sm font-semibold', mode===m ? 'bg-surface-sunken text-ink' : 'text-muted')}>{t.calendar[m]}</button>)}
        </div>
        <button type="button" onClick={goToday} className="min-h-11 px-2 text-sm text-brand-accent font-semibold">{t.calendar.today}</button>
      </div>
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-soft)] pb-2">
        <button type="button" onClick={() => shift(-1)} aria-label={mode === 'week' ? t.calendar.prevWeek : t.calendar.prevMonth} className="w-11 h-11 flex items-center justify-center rounded-lg border border-[var(--border-soft)] text-ink"><span className="ms text-[21px]">chevron_left</span></button>
        <h2 className="text-[17px] font-bold text-ink text-center capitalize">{mode === 'week' ? weekLabel : monthLabel}</h2>
        <button type="button" onClick={() => shift(1)} aria-label={mode === 'week' ? t.calendar.nextWeek : t.calendar.nextMonth} className="w-11 h-11 flex items-center justify-center rounded-lg border border-[var(--border-soft)] text-ink"><span className="ms text-[21px]">chevron_right</span></button>
      </div>
      {mode === 'month' && <div className="grid grid-cols-7 gap-1 text-center text-sm text-muted">
        {weeks[0].map(d => <span key={d}>{new Date(d + 'T12:00:00').toLocaleDateString(locale,{weekday:'short'})}</span>)}
        {weeks.flat().map(d => {
          const inMonth = sameMonth(d,ym.year,ym.month)
          return <button key={d} disabled={!inMonth} aria-label={new Date(d + 'T12:00:00').toLocaleDateString(locale,{dateStyle:'full'})}
            aria-pressed={selected===d} onClick={() => setSelected(selected===d?null:d)}
            className={cn('min-h-11 min-w-0 flex flex-col items-center justify-center rounded-md border border-[var(--border-soft)]',selected===d ? 'bg-primary text-white' : 'text-ink',!inMonth && 'border-transparent')}>
            <span className="font-semibold">{Number(d.slice(-2))}</span>{eventsByDate[d]?.length > 0 && <span className={cn('w-1.5 h-1.5 rounded-full',selected===d?'bg-white':'bg-brand-accent')} />}
          </button>
        })}
      </div>}
      {mode === 'week' && <div className="grid grid-cols-7 gap-1">
        {weekDays.map(d => <button key={d} type="button" aria-label={new Date(d + 'T12:00:00').toLocaleDateString(locale,{dateStyle:'full'})} aria-pressed={selected===d}
          onClick={() => setSelected(selected===d?null:d)} className={cn('flex flex-col items-center justify-center py-2 min-w-0 min-h-16 rounded-lg',selected===d?'bg-primary text-white':d===today?'bg-surface-sunken text-ink font-bold':'text-muted')}>
          <span className="text-[13px]">{new Date(d+'T12:00:00').toLocaleDateString(locale,{weekday:'short'})}</span>
          <span className="text-lg font-bold">{Number(d.slice(-2))}</span>
          <span className={cn('w-1.5 h-1.5 rounded-full',eventsByDate[d]?.length ? (selected===d?'bg-white':'bg-brand-accent') : 'bg-transparent')} />
        </button>)}
      </div>}
      {selected && <button className="self-start text-sm min-h-11 text-brand-accent font-semibold" onClick={() => setSelected(null)}>{t.home.seeAll}</button>}
      {eventDays.length === 0 ? <div className="py-6 border-t border-[var(--border-soft)]">
        <p className="font-semibold text-ink">{t.calendar.noEvents}</p>
        <p className="text-sm text-muted mt-1">{t.calendar.noEventsHint}</p>
      </div> : <div className="flex flex-col gap-6">
        {eventDays.map(d => <section key={d}>
          <h3 className="text-sm font-bold text-ink capitalize border-b border-[var(--border-soft)] pb-2">{new Date(d+'T12:00:00').toLocaleDateString(locale,{weekday:'long',day:'numeric',month:'long'})}{d === today && ` · ${t.calendar.today}`}</h3>
          {eventsByDate[d].map(e => <AgendaRow key={e.id} event={e} t={t} stats={attendanceMap[e.id]} />)}
        </section>)}
      </div>}
    </div>
  )
}

function AgendaRow({ event, t, stats }: { event: FootballEvent; t: Dict; stats?: { present: number; total: number } }) {
  const s = stats ?? { present: 0, total: 0 }
  return (
    <Link href={`/events/${event.id}`} className="block">
      <div className="pitchup-row">
        <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0" style={{ background: colorFor(event) }} />
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-ink text-base break-words">{eventTitle(event, t)}</div>
          <div className="text-sm text-muted flex items-center gap-2 flex-wrap">
            {event.time && <span>{formatTime(event.time)}</span>}
            {event.location && <span className="truncate">{event.location}</span>}
            {event.type === 'match' && event.home_away && (
              <span>{event.home_away === 'home' ? t.calendar.homeLabel : t.calendar.awayLabel}</span>
            )}
          </div>
        </div>
        {s.total > 0 && <span className="text-sm font-semibold text-muted flex-shrink-0">{s.present}/{s.total}</span>}
      </div>
    </Link>
  )
}
