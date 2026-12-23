import { notFound } from 'next/navigation'
import PageHeader from '@/components/ui/PageHeader'
import { createClient } from '@/lib/supabase/server'
import { canEdit, requireTeamContextOrLogin } from '@/lib/team-context'
import { Player, MatchRating, MatchEvent, Tegendoelpunt, Speelminuten, AttendanceStatus } from '@/lib/types'
import MatchAnalysisEditor from '@/components/MatchAnalysisEditor'
import TactischeAnalyseSectie from '@/components/TactischeAnalyseSectie'
import { TACTISCHE_ANALYSE_SELECT, type TactischeAnalyse } from '@/lib/tactische-analyse'
import { vandaagIn, TIJDZONE_STARTSCHERM } from '@/lib/amsterdam-dag'
import WedstrijdStapper from '@/components/wedstrijd/WedstrijdStapper'
import { getDict } from '@/lib/i18n'
import { logError } from '@/lib/errors'
import { todayLocal } from '@/lib/utils'
import { bouwStapperData, telBeschikbaarheid, wedstrijdDatumBereikt } from '@/lib/wedstrijd-stappen'

interface Props {
  params: Promise<{ id: string }>
}

export default async function AnalysisPage({ params }: Props) {
  const { id } = await params
  const [supabase, t] = await Promise.all([createClient(), getDict()])
  const ctx = await requireTeamContextOrLogin()

  const [{ data: event }, { data: attendance }, { data: ratings, error: ratingsError }, { data: matchEvents, error: matchEventsError }, { data: teamNameRow }, { data: tegendoelpunten, error: tegendoelpuntenError }, { data: speelminutenRijen, error: speelminutenError }, { data: squadCheck, error: squadError }, { data: lineup, error: lineupError }] = await Promise.all([
    supabase.from('events').select('*').eq('id', id).eq('team_id', ctx.teamId).single(),
    supabase.from('attendance').select('player_id, status').eq('event_id', id).eq('team_id', ctx.teamId),
    supabase.from('match_ratings').select('id,event_id,player_id,rating,created_at').eq('event_id', id).eq('team_id', ctx.teamId),
    supabase.from('match_events').select('id,event_id,player_id,kind,minute,created_at').eq('event_id', id).eq('team_id', ctx.teamId),
    supabase.from('settings').select('value').eq('team_id', ctx.teamId).eq('key', 'team_name').maybeSingle(),
    supabase.from('tegendoelpunten').select('id,event_id,soort,minute,created_at').eq('event_id', id).eq('team_id', ctx.teamId),
    supabase.from('speelminuten').select('id,event_id,player_id,minuten,wissels,created_at').eq('event_id', id).eq('team_id', ctx.teamId),
    // Statusbronnen voor de wedstrijdstapper: selectie (≥1 rij) en opstelling.
    supabase.from('match_squad').select('id').eq('event_id', id).eq('team_id', ctx.teamId).limit(1),
    supabase.from('lineups').select('formation, positions').eq('event_id', id).eq('team_id', ctx.teamId).maybeSingle(),
  ])

  // Een falende tegendoelpunten-query (bv. migratie nog niet gedraaid) mag de
  // analysepagina niet breken: loggen en met een lege lijst doorgaan.
  if (tegendoelpuntenError) logError('analysis.tegendoelpunten', tegendoelpuntenError)

  // Idem voor speelminuten (migratie fase 2b): de sectie toont dan een melding
  // in plaats van invoer, de rest van de pagina werkt door (AC-A12).
  if (speelminutenError) logError('analysis.speelminuten', speelminutenError)

  if (!event || event.type !== 'match') notFound()

  // De nieuwe leesquery is bewust onafhankelijk van bestaande statistieken.
  const tactisch = await (async () => {
    try {
      const { data, error } = await supabase.from('wedstrijd_tactische_analyses')
        .select(TACTISCHE_ANALYSE_SELECT).eq('team_id', ctx.teamId).eq('event_id', id).maybeSingle()
      if (error) { logError('analysis.tactischeAnalyse', error); return { data: null, error: true } }
      return { data: data as TactischeAnalyse | null, error: false }
    } catch (error) {
      logError('analysis.tactischeAnalyse', error)
      return { data: null, error: true }
    }
  })()

  const teamName = teamNameRow?.value?.trim() || null

  const presentPlayerIds = new Set(
    (attendance ?? []).filter((a) => a.status === 'present').map((a) => a.player_id)
  )

  const { data: allPlayers } = await supabase
    .from('players')
    .select('*')
    .eq('team_id', ctx.teamId)
    .eq('active', true)
    .order('jersey_number', { ascending: true, nullsFirst: false })
    .order('name')

  const players: Player[] = allPlayers ?? []
  const presentPlayers = players.filter((p) => presentPlayerIds.has(p.id))

  // Speelminuten bestaan pas vanaf de wedstrijddag (M5). Stringvergelijking op
  // YYYY-MM-DD, zoals de server-actions (fail-safe op een UTC-klok). Dezelfde
  // regel als de stapper en de eventdetailpagina (wedstrijdDatumBereikt).
  const wedstrijdGespeeld = wedstrijdDatumBereikt(event.date, todayLocal())
  const speelminuten: Speelminuten[] = speelminutenError ? [] : ((speelminutenRijen ?? []) as Speelminuten[])

  // Namen voor rijen van spelers buiten presentPlayers: eerst de actieve
  // spelers, de rest (inactieven) met één extra teamgefilterde query.
  const speelminutenNamen: Record<string, string> = {}
  const ontbrekend: string[] = []
  for (const r of speelminuten) {
    if (presentPlayers.some((p) => p.id === r.player_id)) continue
    const bekend = players.find((p) => p.id === r.player_id)
    if (bekend) speelminutenNamen[r.player_id] = bekend.name
    else ontbrekend.push(r.player_id)
  }
  if (ontbrekend.length > 0) {
    const { data: inactief, error: inactiefError } = await supabase
      .from('players')
      .select('id,name')
      .eq('team_id', ctx.teamId)
      .in('id', ontbrekend)
    if (inactiefError) logError('analysis.speelminutenNamen', inactiefError)
    for (const id of ontbrekend) speelminutenNamen[id] = '—'
    for (const p of (inactief ?? []) as { id: string; name: string }[]) speelminutenNamen[p.id] = p.name
  }

  // Wedstrijdstapper (stap 4 "analyse"). Een gefaalde statusquery geeft
  // 'onbekend', nooit een vals vinkje. De samenvatting telt actieve spelers.
  if (squadError) logError('analysis.stapper.selectie', squadError)
  if (lineupError) logError('analysis.stapper.lineup', lineupError)
  if (ratingsError) logError('analysis.stapper.ratings', ratingsError)
  if (matchEventsError) logError('analysis.stapper.events', matchEventsError)
  const statusMap = new Map<string, AttendanceStatus>()
  for (const a of attendance ?? []) statusMap.set(a.player_id, a.status as AttendanceStatus)
  const stapper = bouwStapperData({
    eventId: id,
    huidig: 'analyse',
    aanwezigheid: telBeschikbaarheid(players, (p) => statusMap.get(p.id) ?? 'unknown'),
    selectieRijen: squadError ? null : (squadCheck?.length ?? 0),
    lineup: lineupError ? undefined : (lineup ?? null),
    uitslag: event,
    ratingCount: ratingsError ? null : (ratings?.length ?? 0),
    eventCount: matchEventsError ? null : (matchEvents?.length ?? 0),
    eventDate: event.date,
    vandaag: todayLocal(),
  })

  return (
    <div className="max-w-2xl mx-auto px-4 lg:px-8 py-6 lg:py-8 flex flex-col gap-5">
      <PageHeader backFallback={`/events/${id}`} title={t.analysis.title} subtitle={`${t.lineup.vsLabel} ${event.opponent}`} />

      <WedstrijdStapper data={stapper} t={t} />

      <MatchAnalysisEditor
        eventId={id}
        presentPlayers={presentPlayers}
        teamName={teamName}
        opponent={event.opponent}
        homeAway={event.home_away}
        initialGoalsFor={event.goals_for}
        initialGoalsAgainst={event.goals_against}
        initialRatings={(ratings ?? []) as MatchRating[]}
        initialEvents={(matchEvents ?? []) as MatchEvent[]}
        canEdit={canEdit(ctx, 'wedstrijd')}
        initialTegendoelpunten={tegendoelpuntenError ? [] : ((tegendoelpunten ?? []) as Tegendoelpunt[])}
        initialSpeelminuten={speelminuten}
        speelminutenNamen={speelminutenNamen}
        wedstrijdGespeeld={wedstrijdGespeeld}
        speelminutenFout={!!speelminutenError}
      />
      <TactischeAnalyseSectie
        key={`${ctx.teamId}:${id}`}
        eventId={id}
        initial={tactisch.data}
        canEdit={canEdit(ctx, 'wedstrijd')}
        wedstrijdDagBereikt={wedstrijdDatumBereikt(event.date, vandaagIn(TIJDZONE_STARTSCHERM))}
        bronFout={tactisch.error}
      />
    </div>
  )
}
