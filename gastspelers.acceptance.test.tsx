// Acceptatietests — Gastspelers (user story: als trainer een gastspeler kunnen
// toevoegen via hetzelfde spelerformulier, herkenbaar aan een "Gast"-badge,
// standaard afwezig, en uitgesloten van teambrede statistieken).
//
// ── Scope van dit bestand (zie 03-brief.md §5.2/§5.3/§7.4 en de opdracht
// van de test-verifier-run) ──
// De meeste van de 25 acceptatiecriteria zijn al op unit-niveau bewezen door
// de bouwers (validatie, statusregels, RPC-mocks, server-actionpayloads —
// zie het testverslag voor de volledige kruisverwijzing). Dit bestand dekt
// UITSLUITEND wat van-buitenaf (via de ECHTE pagina's, niet via losse
// component-props) bewezen moet worden en dat nog niet was:
//   AC2/AC20/AC24 — Gast-badge in de ECHTE /players-route (niet alleen
//     component-niveau zoals components/PlayerList.test.tsx al deed)
//   AC8            — backfill op de ECHTE /events/<id>-route
//   AC15           — "Gast" in het printblok via de ECHTE
//     /events/<id>/training-plan-route (niet alleen AttendanceSummary
//     los gerenderd, zoals components/AttendanceSummary.test.tsx al deed)
//   AC23           — tenant-isolatie van gastspelers op de /players-route
//   O1 (brief §8)  — dashboard-opkomst met/zonder gast levert hetzelfde %,
//     via de ECHTE dashboardpagina (app/page.tsx)
//
// Bewust NIET hier gedupliceerd (zie testverslag voor waar het wél staat):
//   AC1,4,17,18,19,21,22 — app/actions/players.test.ts (server action = de
//     publieke API, er is geen aparte REST-laag erboven)
//   AC3      — app/actions/attendance.test.ts
//   AC5-7    — app/actions/{events,settings,events-bulk}.test.ts
//   AC9      — lib/attendance-rows.test.ts (volledige 8-combinatie-matrix)
//   AC10-12  — inzichten.acceptance.test.tsx (apart uitgebreid, zie
//     testverslag: de zes RPC-mock-functies daar misten het gast-filter)
//   AC13/14/16 — wedstrijdselectie.acceptance.test.tsx /
//     wedstrijdselectie-pdf.acceptance.test.tsx (apart uitgebreid)
//   O2 (markRecovered/revokeAbsencePeriod) — al volledig gedekt in
//     app/actions/players.test.ts ("markRecovered — gastspeler") en
//     app/actions/attendance.test.ts ("revokeAbsencePeriod — gastspeler"),
//     inclusief de exacte gevraagde vergelijking (gast blijft absent,
//     reguliere speler gaat naar defaultStatus, in dezelfde soort call).
//
// ── Testmethode ──
// Zelfde precedent als dashboard-vorm.acceptance.test.tsx /
// inzichten.acceptance.test.tsx / wedstrijdselectie.acceptance.test.tsx:
// de ECHTE server components (PlayersPage, EventDetailPage,
// TrainingPlanPage, DashboardPage) worden rechtstreeks aangeroepen en
// gerenderd, tegen een generieke in-memory Supabase-tabel-engine die de
// ECHTE `.eq/.neq/.gt/.gte/.lte/.lt/.in/.order/.limit`-method-chain
// toepast. Een vergeten `.eq('type','regular')` of `.eq('team_id', …)` in
// de productiecode laat deze tests dus net zo hard vallen als tegen een
// echte Postgres-database — geen call-recording-mock die alleen registreert
// dát een filter ooit is aangeroepen.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import { DictProvider } from '@/lib/i18n-context'
import { nl } from '@/messages/nl'

vi.mock('next/navigation', () => ({
  redirect: vi.fn((to: string) => { throw new Error(`__redirect__:${to}`) }),
  notFound: vi.fn(() => { throw new Error('__notFound__') }),
  useRouter: vi.fn(() => ({ back: vi.fn(), push: vi.fn(), refresh: vi.fn(), replace: vi.fn() })),
  // components/dashboard/JoinedBanner.tsx (validatiebevinding 3) — deze
  // story gaat niet over de invite-bevestiging.
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next/headers', () => ({
  cookies: vi.fn().mockResolvedValue({ get: () => undefined }),
  headers: vi.fn().mockResolvedValue({ get: () => null }),
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
// Nooit daadwerkelijk aangeroepen in deze tests (geen enkele test klikt een
// knop) — puur nodig zodat de imports in de gerenderde clientcomponenten
// resolven.
vi.mock('@/app/actions/attendance', () => ({
  updateAttendance: vi.fn().mockResolvedValue(undefined),
  markAllPresent: vi.fn().mockResolvedValue(undefined),
  // Nooit daadwerkelijk aangeroepen (geen enkele test klikt "Opslaan") — puur
  // nodig zodat de import in LineupBuilder (AC4-tests) resolvet. Zelfde
  // precedent als opstelling-vorm.acceptance.test.tsx.
  saveLineup: vi.fn().mockResolvedValue({ legePosities: 0, selectieAutomatischGevuld: false, selectieFout: false }),
}))
vi.mock('@/app/actions/players', () => ({
  markInjured: vi.fn().mockResolvedValue(undefined),
  markRecovered: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/app/actions/events', () => ({
  deleteEvent: vi.fn().mockResolvedValue(undefined),
  updateGatherTime: vi.fn().mockResolvedValue(undefined),
}))

import { createClient } from '@/lib/supabase/server'
import PlayersPage from '@/app/players/page'
import EventDetailPage from '@/app/events/[id]/page'
import TrainingPlanPage from '@/app/events/[id]/training-plan/page'
import LineupPage from '@/app/events/[id]/lineup/page'
import DashboardPage from '@/app/page'
import EventsPage from '@/app/events/page'

// ── team_members: de teamcontext van élke page en server action ──
// lib/team-context.ts (requireTeamContext) leest team_members vóór alles;
// zonder lidmaatschapsrij komt geen enkele pagina of action voorbij zijn
// eerste regel ('Geen team'). Deze ene tabel wordt daarom apart bediend, los
// van de mock hieronder. In fase 1 is elke gebruiker owner van precies één
// team en geldt teams.id === user.id — vanaf fase 2 kan team_id daarvan
// afwijken en is dit de plek om dat na te bootsen.
function teamMembersChain(userId: string | undefined) {
  const rows = userId ? [{ team_id: userId, user_id: userId, rol: 'owner' }] : []
  const chain: Record<string, unknown> = {}
  for (const op of ['select', 'eq', 'neq', 'in', 'is', 'not', 'gt', 'gte', 'lt', 'lte', 'order', 'limit']) {
    chain[op] = () => chain
  }
  chain.maybeSingle = () => Promise.resolve({ data: rows[0] ?? null, error: null })
  chain.single = () => Promise.resolve({ data: rows[0] ?? null, error: null })
  ;(chain as { then: unknown }).then = (resolve: (v: unknown) => unknown) =>
    resolve({ data: rows, error: null, count: rows.length })
  return chain
}


const TEAM = 'team-1'
const OTHER_TEAM = 'team-2'

beforeEach(() => {
  // PlayerList gebruikt useReducedMotion (lib/use-reduced-motion.ts) voor de
  // bottom-sheet-animatie; jsdom kent window.matchMedia niet standaard.
  // Zelfde stub als components/PlayerList.test.tsx.
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
})

type Row = Record<string, unknown>

// ── Generieke Supabase-tabel-engine met ECHTE filtering (kopie, zelfde
// precedent als de andere *.acceptance.test.tsx-bestanden in deze repo —
// elk bestand houdt zijn eigen kopie, er is geen gedeelde test-utils-module).
function tableFactory(rows: Row[]) {
  return () => {
    const filters: ((r: Row) => boolean)[] = []
    const orders: { col: string; ascending: boolean; nullsFirst: boolean }[] = []
    let limitN: number | null = null

    function resolveRows(): Row[] {
      let out = rows.filter((r) => filters.every((f) => f(r)))
      if (orders.length > 0) {
        out = [...out].sort((a, b) => {
          for (const o of orders) {
            const av = a[o.col] as string | number | null | undefined
            const bv = b[o.col] as string | number | null | undefined
            const aNull = av === null || av === undefined
            const bNull = bv === null || bv === undefined
            if (aNull && bNull) continue
            if (aNull) return o.nullsFirst ? -1 : 1
            if (bNull) return o.nullsFirst ? 1 : -1
            if (av! < bv!) return o.ascending ? -1 : 1
            if (av! > bv!) return o.ascending ? 1 : -1
          }
          return 0
        })
      }
      if (limitN !== null) out = out.slice(0, limitN)
      return out
    }

    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (col: string, val: unknown) => { filters.push((r) => r[col] === val); return chain },
      neq: (col: string, val: unknown) => { filters.push((r) => r[col] !== val); return chain },
      gt: (col: string, val: unknown) => { filters.push((r) => (r[col] as string | number) > (val as string | number)); return chain },
      gte: (col: string, val: unknown) => { filters.push((r) => (r[col] as string | number) >= (val as string | number)); return chain },
      lte: (col: string, val: unknown) => { filters.push((r) => (r[col] as string | number) <= (val as string | number)); return chain },
      lt: (col: string, val: unknown) => { filters.push((r) => (r[col] as string | number) < (val as string | number)); return chain },
      in: (col: string, vals: unknown[]) => { filters.push((r) => vals.includes(r[col])); return chain },
      order: (col: string, opts: { ascending?: boolean; nullsFirst?: boolean } = {}) => {
        orders.push({ col, ascending: opts.ascending ?? true, nullsFirst: opts.nullsFirst ?? false })
        return chain
      },
      limit: (n: number) => { limitN = n; return chain },
      maybeSingle: () => Promise.resolve({ data: resolveRows()[0] ?? null, error: null }),
      single: () => Promise.resolve({ data: resolveRows()[0] ?? null, error: null }),
      insert: () => Promise.resolve({ data: null, error: null }),
      // Upsert met de echte UNIQUE-semantiek van de conflictkolommen: zonder
      // ignoreDuplicates is een botsing een 23505-fout (zoals een insert in
      // Postgres), mét ignoreDuplicates wordt de botsende rij overgeslagen en
      // blijft de bestaande staan. De rijen worden echt toegevoegd, zodat een
      // tweede, gelijktijdige backfill dezelfde botsing tegenkomt.
      upsert: (payload: Row | Row[], options: { onConflict?: string; ignoreDuplicates?: boolean } = {}) => {
        const nieuw = Array.isArray(payload) ? payload : [payload]
        const sleutels = (options.onConflict ?? 'id').split(',').map((k) => k.trim())
        const botst = (a: Row, b: Row) => sleutels.every((k) => a[k] === b[k])
        for (const rij of nieuw) {
          if (rows.some((bestaand) => botst(bestaand, rij))) {
            if (options.ignoreDuplicates) continue
            return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } })
          }
          rows.push({ ...rij })
        }
        return Promise.resolve({ data: null, error: null })
      },
      then: (resolve: (v: { data: Row[]; error: null }) => unknown) => resolve({ data: resolveRows(), error: null }),
    }
    return chain
  }
}

// Emulatie van de RPC inzichten_aanwezigheid
// (supabase/inzichten-inactieve-spelers.sql), zelfde precedent als
// rpcAanwezigheid in inzichten.acceptance.test.tsx: attendance × events ×
// players van p_team_id, type <> 'meting', datum binnen [p_start, p_end],
// ALLEEN actieve vaste spelers (p.active = true en p.type = 'regular'),
// 'injured' telt als afwezig. Altijd precies één rij.
function rpcAanwezigheid(tables: Record<string, Row[]>, args: Row) {
  const { p_team_id, p_start, p_end } = args as { p_team_id: string; p_start: string; p_end: string }
  const events = new Map((tables.events ?? []).filter((e) => e.team_id === p_team_id).map((e) => [e.id as string, e]))
  const players = new Map((tables.players ?? []).filter((p) => p.team_id === p_team_id).map((p) => [p.id as string, p]))
  let aanwezig = 0
  let afwezig = 0
  for (const a of tables.attendance ?? []) {
    if (a.team_id !== p_team_id) continue
    const e = events.get(a.event_id as string)
    if (!e || e.type === 'meting') continue
    const datum = e.date as string
    if (datum < p_start || datum > p_end) continue
    const speler = players.get(a.player_id as string)
    if (!speler || speler.active !== true || speler.type !== 'regular') continue
    if (a.status === 'present') aanwezig++
    else if (a.status === 'absent' || a.status === 'injured') afwezig++
  }
  return [{ aanwezig, afwezig }]
}

function makeSupabase(
  user: { id: string } | null,
  tables: Record<string, Row[]>,
  opts: { rpcError?: unknown } = {},
) {
  const rpcCalls: { name: string; args: Row }[] = []
  return {
    rpcCalls,
    auth: { getUser: async () => ({ data: { user } }) },
    from: (t: string) =>
      t === 'team_members' ? teamMembersChain(user?.id) : tableFactory(tables[t] ?? [])(),
    rpc: (name: string, args: Row) => {
      rpcCalls.push({ name, args })
      if (opts.rpcError) return Promise.resolve({ data: null, error: opts.rpcError })
      if (name === 'inzichten_aanwezigheid') return Promise.resolve({ data: rpcAanwezigheid(tables, args), error: null })
      return Promise.resolve({ data: [], error: null })
    },
  }
}

function makePlayer(overrides: Row = {}): Row {
  return {
    id: 'p1',
    team_id: TEAM,
    name: 'Regulier Speler',
    position: 'Spits',
    secondary_positions: [],
    jersey_number: 9,
    active: true,
    injured: false,
    type: 'regular',
    rating: 5,
    created_at: '2024-01-01T00:00:00Z',
    ...overrides,
  }
}

// ═══════════════════════════════════════════════════════════════════════
// AC2/AC20/AC24 — Gast-badge in de ECHTE /players-lijst
// ═══════════════════════════════════════════════════════════════════════
describe('AC2/AC20/AC24 — Gast-badge zichtbaar op de echte /players-route', () => {
  async function renderPlayers(players: Row[]) {
    vi.mocked(createClient).mockResolvedValue(
      makeSupabase({ id: TEAM }, { players }) as unknown as Awaited<ReturnType<typeof createClient>>,
    )
    const el = await PlayersPage()
    return render(<DictProvider dict={nl}>{el}</DictProvider>)
  }

  it('AC2 — een actieve gastspeler krijgt de "Gast"-badge naast zijn naam, een reguliere speler niet', async () => {
    await renderPlayers([
      makePlayer({ id: 'p1', name: 'Gast Speler', type: 'guest' }),
      makePlayer({ id: 'p2', name: 'Vaste Speler', type: 'regular' }),
    ])
    const gastNaam = screen.getByText('Gast Speler')
    expect(within(gastNaam.parentElement as HTMLElement).getByText(nl.players.guestBadge)).toBeInTheDocument()

    const vasteNaam = screen.getByText('Vaste Speler')
    expect(within(vasteNaam.parentElement as HTMLElement).queryByText(nl.players.guestBadge)).not.toBeInTheDocument()
  })

  it('AC24 — een gast die ook geblesseerd is toont BEIDE badges tegelijk ("Gast" én "Geblesseerd")', async () => {
    await renderPlayers([
      makePlayer({ id: 'p1', name: 'Geblesseerde Gast', type: 'guest', injured: true }),
    ])
    const naam = screen.getByText('Geblesseerde Gast')
    const wrap = naam.parentElement as HTMLElement
    expect(within(wrap).getByText(nl.players.guestBadge)).toBeInTheDocument()
    expect(within(wrap).getByText(nl.players.injuredBadge)).toBeInTheDocument()
  })

  it('AC20 — een inactieve gast staat gedimd in de inactieve sectie, mét de "Gast"-badge', async () => {
    await renderPlayers([
      makePlayer({ id: 'p1', name: 'Oude Gast', type: 'guest', active: false }),
    ])
    // De inactief-sectiekop moet er staan (1 inactieve speler).
    expect(screen.getByText(nl.players.inactiveLabel, { selector: 'span' })).toBeInTheDocument()

    const naam = screen.getByText('Oude Gast')
    const badgeWrap = naam.parentElement as HTMLElement
    expect(within(badgeWrap).getByText(nl.players.guestBadge)).toBeInTheDocument()

    // "Gedimd" = de rij-link draagt de subtiele achtergrondklasse die PlayerList voor elke
    // inactieve speler toepast (component-niveau al bewezen voor reguliere
    // spelers; hier bewijzen we dat een GAST hetzelfde gedrag krijgt, geen
    // uitzondering). Sinds AC1 (spelersprofiel-feature) is de rij een <a>
    // i.p.v. een <button> — gemeld door de frontend-engineer.
    const row = naam.closest('a')
    expect(row).not.toBeNull()
    expect(row!.className).toMatch(/bg-surface-sunken/)
  })
})

// ═══════════════════════════════════════════════════════════════════════
// AC23 — Tenant-isolatie: alleen gastspelers van het eigen team
// ═══════════════════════════════════════════════════════════════════════
describe('AC23 — tenant-isolatie op de /players-route', () => {
  it('een trainer van team A ziet geen gastspeler van team B in de spelerslijst', async () => {
    vi.mocked(createClient).mockResolvedValue(
      makeSupabase({ id: TEAM }, {
        players: [
          makePlayer({ id: 'p1', team_id: TEAM, name: 'Eigen Gast', type: 'guest' }),
          makePlayer({ id: 'p2', team_id: OTHER_TEAM, name: 'Andermans Gast', type: 'guest' }),
        ],
      }) as unknown as Awaited<ReturnType<typeof createClient>>,
    )
    const el = await PlayersPage()
    render(<DictProvider dict={nl}>{el}</DictProvider>)

    expect(screen.getByText('Eigen Gast')).toBeInTheDocument()
    expect(screen.queryByText('Andermans Gast')).not.toBeInTheDocument()
  })

  it('niet ingelogd → redirect naar /login, geen enkele spelersrij (ook geen gast) wordt getoond', async () => {
    vi.mocked(createClient).mockResolvedValue(
      makeSupabase(null, {
        players: [makePlayer({ id: 'p1', team_id: TEAM, type: 'guest' })],
      }) as unknown as Awaited<ReturnType<typeof createClient>>,
    )
    await expect(PlayersPage()).rejects.toThrow('__redirect__:/login')
  })
})

// ═══════════════════════════════════════════════════════════════════════
// AC8 — Backfill op de echte /events/<id>-route
// ═══════════════════════════════════════════════════════════════════════
function baseEventRow(overrides: Row = {}): Row {
  return {
    id: 'e1',
    team_id: TEAM,
    type: 'training',
    date: '2026-08-20',
    time: null,
    location: null,
    match_type: null,
    opponent: null,
    home_away: null,
    gather_time: null,
    notes: null,
    doelstelling: null,
    goals_for: null,
    goals_against: null,
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

async function renderEventPage(opts: {
  user?: { id: string } | null
  event?: Row | null
  players?: Row[]
  attendance?: Row[]
  absencePeriods?: Row[]
  id?: string
} = {}) {
  const user = opts.user === undefined ? { id: TEAM } : opts.user
  const eventRows = opts.event === undefined ? [baseEventRow()] : opts.event === null ? [] : [opts.event]
  const tables: Record<string, Row[]> = {
    events: eventRows,
    players: opts.players ?? [],
    attendance: opts.attendance ?? [],
    lineups: [],
    metingen: [],
    training_oefeningen: [],
    match_ratings: [],
    match_events: [],
    match_squad: [],
    absence_periods: opts.absencePeriods ?? [],
  }
  vi.mocked(createClient).mockResolvedValue(
    makeSupabase(user, tables) as unknown as Awaited<ReturnType<typeof createClient>>,
  )
  const el = await EventDetailPage({ params: Promise.resolve({ id: opts.id ?? 'e1' }) })
  return render(<DictProvider dict={nl}>{el}</DictProvider>)
}

// TrainingAttendance (components/TrainingAttendance.tsx) toont per speler
// precies drie statusknoppen (Aanwezig/Afwezig/Geblesseerd, aria-pressed); geen enkele
// knop pressed = 'unknown'. We lezen de rij via de naam en klimmen naar de
// rij-container — gooit een duidelijke fout als de structuur ooit wijzigt,
// i.p.v. stil een verkeerd element te matchen.
function attendanceRowFor(name: string): HTMLElement {
  const nameEl = screen.getByText(name)
  const row = nameEl.parentElement?.parentElement
  if (!row || within(row).queryAllByRole('button').length !== 3) {
    throw new Error(`Aanwezigheidsrij voor "${name}" niet gevonden in TrainingAttendance`)
  }
  return row
}
function statusOf(name: string): 'present' | 'absent' | 'unknown' {
  const row = attendanceRowFor(name)
  const pressed = within(row).queryByRole('button', { pressed: true })
  if (!pressed) return 'unknown'
  return pressed.textContent?.includes(nl.event.absentStat) ? 'absent' : 'present'
}

describe('AC8 — backfill op de eventpagina geeft een gast "absent", niet de teamdefault/"unknown"', () => {
  it('bij ontbrekende attendance-rijen krijgt een gast "absent" en een reguliere speler "unknown" (nooit de teamdefault)', async () => {
    await renderEventPage({
      players: [
        makePlayer({ id: 'p1', team_id: TEAM, name: 'Backfill Gast', type: 'guest', active: true }),
        makePlayer({ id: 'p2', team_id: TEAM, name: 'Backfill Regulier', type: 'regular', active: true }),
      ],
      attendance: [], // geen enkele rij → backfill-pad in app/events/[id]/page.tsx
    })

    expect(statusOf('Backfill Gast')).toBe('absent')
    expect(statusOf('Backfill Regulier')).toBe('unknown')
  })

  it('AC9 (backfill-pad) — een gast die ook geblesseerd is EN binnen een lopende afmeldperiode valt, blijft gewoon "absent" (geen tegenstrijdige uitkomst)', async () => {
    await renderEventPage({
      event: baseEventRow({ date: '2026-08-20' }),
      players: [
        makePlayer({ id: 'p1', team_id: TEAM, name: 'Complexe Gast', type: 'guest', active: true, injured: true }),
      ],
      attendance: [],
      absencePeriods: [
        { id: 'period-1', team_id: TEAM, player_id: 'p1', from_date: '2026-08-01', to_date: '2026-08-31', created_at: '2026-01-01T00:00:00Z' },
      ],
    })

    expect(statusOf('Complexe Gast')).toBe('absent')
  })

  it('een reeds bestaande attendance-rij van een gast wordt door de backfill met rust gelaten (alleen ONTBREKENDE rijen worden ingevuld)', async () => {
    await renderEventPage({
      players: [
        makePlayer({ id: 'p1', team_id: TEAM, name: 'Handmatig Aanwezige Gast', type: 'guest', active: true }),
      ],
      attendance: [
        { event_id: 'e1', team_id: TEAM, player_id: 'p1', status: 'present' },
      ],
    })
    // Bestaat er al een rij (bv. de trainer had de gast handmatig op aanwezig
    // gezet — AC3), dan mag de backfill die niet overschrijven.
    expect(statusOf('Handmatig Aanwezige Gast')).toBe('present')
  })

  // Kloppende cijfers: de backfill is een upsert met ignoreDuplicates. Twee
  // gelijktijdige loads zien allebei dezelfde ontbrekende rijen; de tweede
  // botste met een insert op UNIQUE(event_id, player_id) en gooide een harde
  // paginafout. Nu slaagt hij en blijft er precies één rij per speler.
  it('twee gelijktijdige backfills: geen throw, precies één rij per speler', async () => {
    const tables: Record<string, Row[]> = {
      events: [baseEventRow()],
      players: [
        makePlayer({ id: 'p1', team_id: TEAM, name: 'Gelijktijdig Regulier', type: 'regular', active: true }),
        makePlayer({ id: 'p2', team_id: TEAM, name: 'Gelijktijdig Gast', type: 'guest', active: true }),
      ],
      attendance: [],
      lineups: [], metingen: [], training_oefeningen: [], match_ratings: [], match_events: [],
      match_squad: [], absence_periods: [],
    }
    vi.mocked(createClient).mockResolvedValue(
      makeSupabase({ id: TEAM }, tables) as unknown as Awaited<ReturnType<typeof createClient>>,
    )

    await expect(Promise.all([
      EventDetailPage({ params: Promise.resolve({ id: 'e1' }) }),
      EventDetailPage({ params: Promise.resolve({ id: 'e1' }) }),
    ])).resolves.toHaveLength(2)

    expect(tables.attendance).toHaveLength(2)
    expect(tables.attendance.map((r) => r.player_id).sort()).toEqual(['p1', 'p2'])
  })
})

// ═══════════════════════════════════════════════════════════════════════
// AC15 — "Gast" in het printblok van AttendanceSummary, via de echte
// /events/<id>/training-plan-route (aanwezig- én afwezig-lijst)
// ═══════════════════════════════════════════════════════════════════════
async function renderTrainingPlanPage(opts: {
  user?: { id: string } | null
  event?: Row | null
  players?: Row[]
  attendance?: Row[]
  id?: string
} = {}) {
  const user = opts.user === undefined ? { id: TEAM } : opts.user
  const eventRows = opts.event === undefined
    ? [baseEventRow({ id: 'e1' })]
    : opts.event === null ? [] : [opts.event]
  const tables: Record<string, Row[]> = {
    events: eventRows,
    players: opts.players ?? [],
    attendance: opts.attendance ?? [],
    settings: [],
    metingen: [],
    training_oefeningen: [],
    oefeningen: [],
  }
  vi.mocked(createClient).mockResolvedValue(
    makeSupabase(user, tables) as unknown as Awaited<ReturnType<typeof createClient>>,
  )
  const el = await TrainingPlanPage({ params: Promise.resolve({ id: opts.id ?? 'e1' }) })
  return render(<DictProvider dict={nl}>{el}</DictProvider>)
}

// Sinds de print-verstrakking (2026-08-24) staat het rugnummer in een eigen
// uitlijn-span binnen de <li>; getByText's getNodeText ziet alleen directe
// tekstnodes, dus deze asserties matchen op de volledige li-textContent.
describe('AC15/AC3 — "Gast" op de afdruk van de aanwezig-/afwezigheidslijst (trainingsplan-pagina)', () => {
  it('AC15 — toont "(Gast)" achter de naam van een AANWEZIGE gast in het printblok', async () => {
    await renderTrainingPlanPage({
      players: [
        makePlayer({ id: 'p1', team_id: TEAM, name: 'Aanwezige Gast', type: 'guest', jersey_number: 21 }),
      ],
      attendance: [{ event_id: 'e1', team_id: TEAM, player_id: 'p1', status: 'present' }],
    })
    expect(screen.getByText((_c, el) => el?.tagName === 'LI' && el.textContent?.replace(/\s+/g, ' ').trim() === `21 Aanwezige Gast (${nl.players.guestBadge})`)).toBeInTheDocument()
  })

  // AC3 heft AC15's oorspronkelijke tegenhanger op: een AFWEZIGE gast hoorde
  // vroeger met "(Gast)" in de afwezig-lijst te staan, maar staat sinds deze
  // feature NERGENS meer — niet op scherm, niet in het printblok. Deze test
  // stond hier voorheen omgekeerd (bewees juist wél de "(Gast)"-suffix bij
  // afwezig); zie BRIEF.md, sectie "JOUW SCOPE" punt 2.
  it('AC3 — een AFWEZIGE gast staat NERGENS in het printblok, niet in de aanwezig- en niet in de afwezig-lijst', async () => {
    await renderTrainingPlanPage({
      players: [
        makePlayer({ id: 'p1', team_id: TEAM, name: 'Afwezige Gast', type: 'guest', jersey_number: 22 }),
      ],
      attendance: [], // geen 'present'-rij → zou vóór AC3 in absentPlayers zijn beland
    })
    expect(screen.queryByText((_c, el) => el?.tagName === 'LI' && el.textContent?.replace(/\s+/g, ' ').trim().includes('Afwezige Gast'))).not.toBeInTheDocument()
    // De kop-teller ({present}/{present+absent}) telt de gast dus ook niet mee.
    expect(screen.getByText((_c, el) => el?.tagName === 'P' && /^Aanwezigheid \(0\/0\)$/.test(el.textContent?.replace(/\s+/g, ' ').trim() ?? ''))).toBeInTheDocument()
  })

  it('een reguliere speler krijgt géén "(Gast)"-suffix, aanwezig noch afwezig', async () => {
    await renderTrainingPlanPage({
      players: [
        makePlayer({ id: 'p1', team_id: TEAM, name: 'Reguliere Aanwezige', type: 'regular', jersey_number: 5 }),
        makePlayer({ id: 'p2', team_id: TEAM, name: 'Reguliere Afwezige', type: 'regular', jersey_number: 6 }),
      ],
      attendance: [{ event_id: 'e1', team_id: TEAM, player_id: 'p1', status: 'present' }],
    })
    expect(screen.getByText((_c, el) => el?.tagName === 'LI' && el.textContent?.replace(/\s+/g, ' ').trim() === '5 Reguliere Aanwezige')).toBeInTheDocument()
    expect(screen.getByText((_c, el) => el?.tagName === 'LI' && el.textContent?.replace(/\s+/g, ' ').trim() === '6 Reguliere Afwezige')).toBeInTheDocument()
    expect(screen.queryByText(new RegExp(`Reguliere .* \\(${nl.players.guestBadge}\\)`))).not.toBeInTheDocument()
  })
})

// ═══════════════════════════════════════════════════════════════════════
// AC4 — Opstellingpagina afwezigenlijst, via de ECHTE /events/<id>/lineup-route
// ═══════════════════════════════════════════════════════════════════════
function baseMatchEventRow(overrides: Row = {}): Row {
  return {
    id: 'lineup-e1',
    team_id: TEAM,
    type: 'match',
    date: '2026-08-20',
    time: null,
    location: null,
    match_type: 'league',
    opponent: 'Tegenstander',
    home_away: 'home',
    gather_time: null,
    notes: null,
    doelstelling: null,
    goals_for: null,
    goals_against: null,
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

async function renderLineupPage(opts: {
  user?: { id: string } | null
  event?: Row | null
  players?: Row[]
  attendance?: Row[]
  id?: string
} = {}) {
  const user = opts.user === undefined ? { id: TEAM } : opts.user
  const eventRows = opts.event === undefined ? [baseMatchEventRow()] : opts.event === null ? [] : [opts.event]
  const tables: Record<string, Row[]> = {
    events: eventRows,
    players: opts.players ?? [],
    attendance: opts.attendance ?? [],
    lineups: [],
    match_squad: [],
    settings: [],
    match_ratings: [],
  }
  vi.mocked(createClient).mockResolvedValue(
    makeSupabase(user, tables) as unknown as Awaited<ReturnType<typeof createClient>>,
  )
  const el = await LineupPage({ params: Promise.resolve({ id: opts.id ?? 'lineup-e1' }) })
  return render(<DictProvider dict={nl}>{el}</DictProvider>)
}

function absentLineupCard(): HTMLElement {
  return screen.getByText(nl.event.absentStat).closest('.surface-card') as HTMLElement
}

describe('AC4 — opstellingpagina: afwezige gast niet in de "Afwezig"-kaart, aanwezige gast blijft selecteerbaar', () => {
  it('een afwezige gast staat niet in de "Afwezig"-kaart, een afwezige vaste speler wel', async () => {
    await renderLineupPage({
      players: [
        makePlayer({ id: 'p1', team_id: TEAM, name: 'Blijvende Afwezige', type: 'regular', position: 'Spits', jersey_number: 5 }),
        makePlayer({ id: 'p2', team_id: TEAM, name: 'Afwezige Gast', type: 'guest', position: 'Spits', jersey_number: 6 }),
      ],
      attendance: [
        { event_id: 'lineup-e1', team_id: TEAM, player_id: 'p1', status: 'absent' },
        { event_id: 'lineup-e1', team_id: TEAM, player_id: 'p2', status: 'absent' },
      ],
    })
    const card = absentLineupCard()
    // Beide namen tonen alleen hun eerste woord (p.name.split(' ')[0]) — bewust
    // twee namen gekozen die daarna niet met elkaar botsen.
    expect(within(card).getByText('Blijvende')).toBeInTheDocument()
    expect(within(card).queryByText('Afwezige')).not.toBeInTheDocument()
  })

  it('een aanwezige gast blijft zichtbaar in het positie-overzicht en selecteerbaar in de spelerspopup', async () => {
    await renderLineupPage({
      players: [
        makePlayer({ id: 'p1', team_id: TEAM, name: 'Aanwezige Gast', type: 'guest', position: 'Spits', jersey_number: 7 }),
      ],
      attendance: [
        { event_id: 'lineup-e1', team_id: TEAM, player_id: 'p1', status: 'present' },
      ],
    })
    // Zichtbaar: staat in het positie-overzicht (Aanv-groep, positie Spits),
    // niet in de "Afwezig"-kaart.
    expect(screen.getByText('Aanwezige')).toBeInTheDocument()
    expect(within(absentLineupCard()).queryByText('Aanwezige')).not.toBeInTheDocument()

    // Selecteerbaar: staat als keuze-optie in de spelerspopup van een leeg
    // slot — zelfde openCmSlot-precedent als opstelling-vorm.acceptance.test.tsx.
    fireEvent.click(screen.getByText('CM'))
    const popupButtons = screen.getAllByTestId('popup-speler')
    expect(popupButtons.some((b) => b.textContent?.includes('Aanwezige'))).toBe(true)
  })
})

// ═══════════════════════════════════════════════════════════════════════
// O1 (brief §8) — dashboard-opkomst met en zonder gast levert hetzelfde %
// ═══════════════════════════════════════════════════════════════════════
function dashboardEventRow(overrides: Row = {}): Row {
  return {
    id: 'ev1',
    team_id: TEAM,
    type: 'training',
    date: '2026-08-19',
    time: null,
    location: null,
    opponent: null,
    match_type: null,
    home_away: null,
    notes: null,
    doelstelling: null,
    goals_for: null,
    goals_against: null,
    gather_time: null,
    created_at: '2026-08-01T00:00:00Z',
    ...overrides,
  }
}

// Fout die de spelersquery van de kalender oplevert als hij faalt. `message`/`details` staan er
// bewust in: ze mogen NIET in de log belanden (lib/errors.ts logt alleen het
// statische label plus de waardevrije code).
const GUEST_QUERY_ERROR = {
  code: 'PGRST301',
  message: 'permission denied for table players',
  details: 'geheime-implementatiedetails',
  hint: null,
}

// Laat de spelersquery van de kalender (players) volledig falen. Sinds
// kloppende cijfers is er nog maar één players-query op die pagina.
function withFailingPlayersQuery(supabase: ReturnType<typeof makeSupabase>): ReturnType<typeof makeSupabase> {
  return {
    ...supabase,
    from: (t: string) => {
      const chain = supabase.from(t)
      if (t !== 'players') return chain
      ;(chain as { then: unknown }).then = (resolve: (v: unknown) => unknown) =>
        resolve({ data: null, error: GUEST_QUERY_ERROR })
      return chain
    },
  }
}

// Seizoen rond de vaste testdatum (2026-08-19): de KPI-tegel "Aanwezigheid ·
// laatste 4 weken" komt sinds kloppende cijfers uit de RPC
// inzichten_aanwezigheid over [max(seizoensstart, vandaag-27), gisteren] —
// zonder seizoen toont hij "—" zonder RPC-call.
const SEIZOEN_SETTINGS: Row[] = [
  { team_id: TEAM, key: 'season_start', value: '2026-07-01' },
  { team_id: TEAM, key: 'season_end', value: '2027-06-30' },
]

// Een afgelopen event binnen dat venster. De KPI telt niets van vandaag of
// later mee (verledenSeizoensVenster), dus KPI-scenario's zetten hun
// attendance-rijen op dit event in plaats van op het hero-event ev1.
const VERLEDEN_EVENT = 'ev-verleden'
function verledenEventRow(): Row {
  return dashboardEventRow({ id: VERLEDEN_EVENT, date: '2026-08-12' })
}
function opVerledenEvent(rows: Row[]): Row[] {
  return rows.map((r) => ({ ...r, event_id: VERLEDEN_EVENT }))
}

async function renderDashboard(opts: {
  user?: { id: string } | null
  events?: Row[]
  players?: Row[]
  attendance?: Row[]
  settings?: Row[]
  rpcError?: unknown
} = {}) {
  const user = opts.user === undefined ? { id: TEAM } : opts.user
  const tables: Record<string, Row[]> = {
    events: opts.events ?? [dashboardEventRow(), verledenEventRow()],
    players: opts.players ?? [],
    settings: opts.settings ?? SEIZOEN_SETTINGS,
    attendance: opts.attendance ?? [],
    training_oefeningen: [],
    task_overrides: [],
    trainer_zelfreviews: [],
    lineups: [],
    match_ratings: [],
    match_events: [],
  }
  const supabase = makeSupabase(user, tables, { rpcError: opts.rpcError })
  vi.mocked(createClient).mockResolvedValue(
    supabase as unknown as Awaited<ReturnType<typeof createClient>>,
  )
  const el = await DashboardPage()
  return { ...render(<DictProvider dict={nl}>{el}</DictProvider>), rpcCalls: supabase.rpcCalls }
}

function attendancePercentage(): string {
  const label = screen.getByText(nl.home.statAttendance)
  const card = label.closest('.surface-card') as HTMLElement
  const el = within(card).getByText(/^(\d+%|—)$/)
  return el.textContent ?? ''
}

describe('O1 (brief §8) — dashboard-opkomst met en zonder gast levert hetzelfde percentage', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-19T10:00:00'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('een aanwezige gast erbij verandert het opkomstpercentage niet', async () => {
    const regulars = [
      makePlayer({ id: 'r1', team_id: TEAM, name: 'Reg 1', type: 'regular' }),
      makePlayer({ id: 'r2', team_id: TEAM, name: 'Reg 2', type: 'regular' }),
    ]
    const baseAttendance: Row[] = opVerledenEvent([
      { event_id: 'ev1', team_id: TEAM, player_id: 'r1', status: 'present' },
      { event_id: 'ev1', team_id: TEAM, player_id: 'r2', status: 'absent' },
    ])

    const { unmount } = await renderDashboard({ players: regulars, attendance: baseAttendance })
    const zonderGast = attendancePercentage()
    unmount()

    const guest = makePlayer({ id: 'g1', team_id: TEAM, name: 'Gast 1', type: 'guest' })
    const attendanceMetGast: Row[] = [
      ...baseAttendance,
      { event_id: VERLEDEN_EVENT, team_id: TEAM, player_id: 'g1', status: 'present' },
    ]
    await renderDashboard({ players: [...regulars, guest], attendance: attendanceMetGast })
    const metGast = attendancePercentage()

    expect(zonderGast).not.toBe('—') // sanity: er is daadwerkelijk een percentage berekend
    expect(metGast).toBe(zonderGast)
  })

  it('een afwezige gast erbij verandert het opkomstpercentage evenmin (telt niet mee in de noemer)', async () => {
    const regulars = [makePlayer({ id: 'r1', team_id: TEAM, name: 'Reg 1', type: 'regular' })]
    const baseAttendance: Row[] = opVerledenEvent([
      { event_id: 'ev1', team_id: TEAM, player_id: 'r1', status: 'present' },
    ])

    const { unmount } = await renderDashboard({ players: regulars, attendance: baseAttendance })
    const zonderGast = attendancePercentage()
    unmount()

    const guest = makePlayer({ id: 'g1', team_id: TEAM, name: 'Gast 1', type: 'guest' })
    const attendanceMetGast: Row[] = [
      ...baseAttendance,
      { event_id: VERLEDEN_EVENT, team_id: TEAM, player_id: 'g1', status: 'absent' },
    ]
    await renderDashboard({ players: [...regulars, guest], attendance: attendanceMetGast })
    const metGast = attendancePercentage()

    expect(zonderGast).toBe('100%')
    expect(metGast).toBe(zonderGast)
  })
})

// ═══════════════════════════════════════════════════════════════════════
// Kloppende cijfers (vervangt "opkomsttegel is fail-safe als de gast-query
// faalt"): de dashboard-KPI heeft geen eigen gast-query meer — de gasten
// vallen weg in de RPC zelf. Faalt de RPC, dan toont de tegel "—" (liever geen
// getal dan een fout getal) en logt alleen het statische label plus de code.
// ═══════════════════════════════════════════════════════════════════════
describe('opkomsttegel is fail-safe als de aanwezigheids-RPC faalt', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-19T10:00:00'))
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    errorSpy.mockRestore()
    vi.useRealTimers()
  })

  const regulars = [
    makePlayer({ id: 'r1', team_id: TEAM, name: 'Reg 1', type: 'regular' }),
    makePlayer({ id: 'r2', team_id: TEAM, name: 'Reg 2', type: 'regular' }),
  ]
  const guest = makePlayer({ id: 'g1', team_id: TEAM, name: 'Gast 1', type: 'guest' })
  // 1 aanwezige regulier + 1 afwezige regulier (= 50%) + 1 aanwezige gast.
  // Zou de gast meetellen, dan werd het 67%.
  const attendance: Row[] = opVerledenEvent([
    { event_id: 'ev1', team_id: TEAM, player_id: 'r1', status: 'present' },
    { event_id: 'ev1', team_id: TEAM, player_id: 'r2', status: 'absent' },
    { event_id: 'ev1', team_id: TEAM, player_id: 'g1', status: 'present' },
  ])
  const players = [...regulars, guest]
  const RPC_ERROR = {
    code: 'PGRST301',
    message: 'permission denied for function inzichten_aanwezigheid',
    details: 'geheime-implementatiedetails',
    hint: null,
  }

  it('slaagt de RPC, dan staat er een percentage zonder de gast (sanity)', async () => {
    await renderDashboard({ players, attendance })
    expect(attendancePercentage()).toBe('50%')
  })

  it('faalt de RPC, dan toont de tegel "—", nooit een getal', async () => {
    await renderDashboard({ players, attendance, rpcError: RPC_ERROR })
    expect(attendancePercentage()).toBe('—')
  })

  it('faalt de RPC, dan wordt alleen het statische label plus de code gelogd — geen ruwe Supabase-melding', async () => {
    await renderDashboard({ players, attendance, rpcError: RPC_ERROR })

    expect(errorSpy).toHaveBeenCalledTimes(1)
    const logged = String(errorSpy.mock.calls[0][0])
    expect(logged).toContain('[dashboard.aanwezigheid4w]')
    expect(logged).toContain(RPC_ERROR.code)
    expect(logged).not.toContain(RPC_ERROR.message)
    expect(logged).not.toContain(RPC_ERROR.details)
  })

  it('zonder seizoen: "—" en géén RPC-call', async () => {
    const { rpcCalls } = await renderDashboard({ players, attendance, settings: [] })
    expect(attendancePercentage()).toBe('—')
    expect(rpcCalls).toHaveLength(0)
  })

  it('de RPC krijgt het team uit de context en het venster laatste 4 weken t/m gisteren', async () => {
    const { rpcCalls } = await renderDashboard({ players, attendance })
    expect(rpcCalls).toEqual([{
      name: 'inzichten_aanwezigheid',
      args: { p_team_id: TEAM, p_start: '2026-07-23', p_end: '2026-08-18' },
    }])
  })
})

// ═══════════════════════════════════════════════════════════════════════
// Gastspelers gemarkeerd in de balk van de dashboardtegel "Actieve spelers"
// ═══════════════════════════════════════════════════════════════════════
// Groen = fitte vaste spelers, oranje = fitte gasten, rood = ALLE
// geblesseerden. Een blessure weegt dus zwaarder dan het gast-zijn (bewuste
// keuze van de eigenaar): een geblesseerde gast telt rood, niet oranje, zodat
// de rode balk exact "alle geblesseerden" blijft betekenen zoals voorheen.
// jsdom normaliseert een inline hex-kleur naar rgb(), dus die vorm staat hier.
const SEGMENT_GREEN = 'rgb(22, 163, 74)' // #16a34a
const SEGMENT_AMBER = 'rgb(245, 158, 11)' // #f59e0b
const SEGMENT_RED = 'rgb(239, 68, 68)' // #ef4444

function activePlayersCard(): HTMLElement {
  const label = screen.getByText(nl.home.statActivePlayers)
  return label.closest('.surface-card') as HTMLElement
}

// De balksegmenten in DOM-volgorde, als [kleur, breedte]-paren.
function segments(): [string, string][] {
  const bar = activePlayersCard().querySelector('.flex.overflow-hidden') as HTMLElement
  return Array.from(bar.children).map((el) => {
    const s = (el as HTMLElement).style
    return [s.background || s.backgroundColor, s.width]
  })
}

function activePlayersSubtitle(): string {
  const card = activePlayersCard()
  return (card.querySelector('span.text-\\[11\\.5px\\]') as HTMLElement).textContent ?? ''
}

describe('dashboardtegel "Actieve spelers" — gastspelers krijgen een eigen kleur in de balk', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-19T10:00:00'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  // 3 fitte reguliere + 1 geblesseerde reguliere + 1 fitte gast + 1
  // geblesseerde gast = 6 actieve spelers.
  const gemengd: Row[] = [
    makePlayer({ id: 'r1', team_id: TEAM, name: 'Reg 1', type: 'regular', injured: false }),
    makePlayer({ id: 'r2', team_id: TEAM, name: 'Reg 2', type: 'regular', injured: false }),
    makePlayer({ id: 'r3', team_id: TEAM, name: 'Reg 3', type: 'regular', injured: false }),
    makePlayer({ id: 'r4', team_id: TEAM, name: 'Reg 4', type: 'regular', injured: true }),
    makePlayer({ id: 'g1', team_id: TEAM, name: 'Gast 1', type: 'guest', injured: false }),
    makePlayer({ id: 'g2', team_id: TEAM, name: 'Gast 2', type: 'guest', injured: true }),
  ]

  it('toont drie segmenten: groen fitte vaste spelers, oranje fitte gasten, rood alle geblesseerden', async () => {
    await renderDashboard({ players: gemengd })

    const [groen, oranje, rood] = segments()
    expect(segments()).toHaveLength(3)
    // 3/6 groen, 1/6 oranje, 2/6 rood.
    expect(groen[0]).toBe(SEGMENT_GREEN)
    expect(groen[1]).toBe('50%')
    expect(oranje[0]).toBe(SEGMENT_AMBER)
    expect(Number.parseFloat(oranje[1])).toBeCloseTo(16.667, 2)
    expect(rood[0]).toBe(SEGMENT_RED)
    expect(Number.parseFloat(rood[1])).toBeCloseTo(33.333, 2)
  })

  it('noemt de gasten apart in het bijschrift, met de geblesseerde gast onder Geblesseerd', async () => {
    await renderDashboard({ players: gemengd })

    expect(activePlayersSubtitle()).toBe(
      `3 ${nl.home.fit} · 1 ${nl.home.guest} · 2 ${nl.home.injured} (33%)`,
    )
  })

  it('zonder gasten blijft de balk twee segmenten en verdwijnt het gast-deel uit het bijschrift', async () => {
    await renderDashboard({
      players: [
        makePlayer({ id: 'r1', team_id: TEAM, name: 'Reg 1', type: 'regular', injured: false }),
        makePlayer({ id: 'r2', team_id: TEAM, name: 'Reg 2', type: 'regular', injured: true }),
      ],
    })

    expect(segments().map((s) => s[0])).toEqual([SEGMENT_GREEN, SEGMENT_RED])
    expect(activePlayersSubtitle()).toBe(`1 ${nl.home.fit} · 1 ${nl.home.injured} (50%)`)
  })

  it('een inactieve gast telt niet mee — de balk gaat alleen over de actieve selectie', async () => {
    await renderDashboard({
      players: [
        makePlayer({ id: 'r1', team_id: TEAM, name: 'Reg 1', type: 'regular', injured: false }),
        makePlayer({ id: 'g1', team_id: TEAM, name: 'Gast 1', type: 'guest', injured: false, active: false }),
      ],
    })

    expect(segments().map((s) => s[0])).toEqual([SEGMENT_GREEN])
    expect(activePlayersSubtitle()).toBe(`1 ${nl.home.fit} · 0 ${nl.home.injured} (0%)`)
  })
})

// ═══════════════════════════════════════════════════════════════════════
// AC1 — Dashboard hero-tegel: afwezige/onbekende gasten tellen niet mee in
// het "afwezig"-segment noch in "geen reactie" van de ring
// ═══════════════════════════════════════════════════════════════════════
// De desktop-legendarij (LegendRow in components/dashboard/DashboardHero.tsx)
// rendert exact "<n> <label>" als eigen tekstnode (de kleurstip ernaast is een
// lege <span>); de mobiele compacte tekst gebruikt het afwijkende formaat
// "<n>/<squadSize> <label>" en botst dus niet met dit exacte-match-patroon.
function heroLegendText(label: string): string {
  // Alleen de eigen tekstnode: de geblesseerd-regel heeft ook een decoratief
  // healing-icoon (aria-hidden) waarvan de ligatuurtekst in textContent staat.
  return Array.from(screen.getByText(new RegExp(`^\\d+ ${label}$`)).childNodes)
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => n.textContent)
    .join('')
}

describe('AC1 — hero-tegel: afwezige/onbekende gasten tellen niet mee in "afwezig"/"geen reactie"', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-19T10:00:00'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const regulars = [
    makePlayer({ id: 'hr1', team_id: TEAM, name: 'Hero Reg 1', type: 'regular' }),
    makePlayer({ id: 'hr2', team_id: TEAM, name: 'Hero Reg 2', type: 'regular' }),
    makePlayer({ id: 'hr3', team_id: TEAM, name: 'Hero Reg 3', type: 'regular' }),
    makePlayer({ id: 'hr4', team_id: TEAM, name: 'Hero Reg 4', type: 'regular' }),
    makePlayer({ id: 'hr5', team_id: TEAM, name: 'Hero Reg 5', type: 'regular' }),
  ]
  const guests = Array.from({ length: 6 }, (_, i) =>
    makePlayer({ id: `hg${i + 1}`, team_id: TEAM, name: `Hero Gast ${i + 1}`, type: 'guest' }))

  it('6 afwezige gasten: "afwezig" telt alleen de vaste afwezigen, "geen reactie" blijft 0', async () => {
    const attendance: Row[] = [
      { event_id: 'ev1', team_id: TEAM, player_id: 'hr1', status: 'present' },
      { event_id: 'ev1', team_id: TEAM, player_id: 'hr2', status: 'present' },
      { event_id: 'ev1', team_id: TEAM, player_id: 'hr3', status: 'present' },
      { event_id: 'ev1', team_id: TEAM, player_id: 'hr4', status: 'absent' },
      { event_id: 'ev1', team_id: TEAM, player_id: 'hr5', status: 'absent' },
      ...guests.map((g) => ({ event_id: 'ev1', team_id: TEAM, player_id: g.id as string, status: 'absent' })),
    ]
    await renderDashboard({ players: [...regulars, ...guests], attendance })

    expect(heroLegendText(nl.home.absent)).toBe(`2 ${nl.home.absent}`)
    expect(heroLegendText(nl.home.noResponse)).toBe(`0 ${nl.home.noResponse}`)
  })

  // Kloppende cijfers (besluit V2, AC1.4): bewust omgedraaid t.o.v. het
  // eerdere besluit. Teller en noemer van de hero gaan UITSLUITEND over vaste
  // spelers, zodat "x/y" en het opkomstpercentage bij elkaar horen.
  it('6 aanwezige gasten: tellen NIET mee bij "aanwezig" en de "van {n}"-noemer blijft het aantal vaste spelers', async () => {
    const attendance: Row[] = [
      { event_id: 'ev1', team_id: TEAM, player_id: 'hr1', status: 'present' },
      { event_id: 'ev1', team_id: TEAM, player_id: 'hr2', status: 'present' },
      { event_id: 'ev1', team_id: TEAM, player_id: 'hr3', status: 'present' },
      { event_id: 'ev1', team_id: TEAM, player_id: 'hr4', status: 'absent' },
      { event_id: 'ev1', team_id: TEAM, player_id: 'hr5', status: 'absent' },
      ...guests.map((g) => ({ event_id: 'ev1', team_id: TEAM, player_id: g.id as string, status: 'present' })),
    ]
    await renderDashboard({ players: [...regulars, ...guests], attendance })

    // present = 3 vast (gasten tellen niet); squadSize = 5 vaste spelers →
    // "van 5" in de ring, noResponse blijft 0.
    expect(heroLegendText(nl.home.present)).toBe(`3 ${nl.home.present}`)
    expect(screen.getByText(`3/5 ${nl.home.present}`)).toBeInTheDocument()
    expect(heroLegendText(nl.home.noResponse)).toBe(`0 ${nl.home.noResponse}`)
  })
})

// ═══════════════════════════════════════════════════════════════════════
// AC6 — Dashboardtegel "Beschikbaarheid": afwezige gast niet tussen de
// eerste 6 spelers op rugnummer
// ═══════════════════════════════════════════════════════════════════════
function availabilityCard(): HTMLElement {
  return screen.getByText(nl.home.availability).closest('.surface-card') as HTMLElement
}

describe('AC6 — Beschikbaarheid-tegel: afwezige gast met laag rugnummer bezet geen plek in de top 6', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-19T10:00:00'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function buildPlayers() {
    const guest = makePlayer({ id: 'ag1', team_id: TEAM, name: 'Lage Gast', type: 'guest', jersey_number: 1 })
    const regulars = Array.from({ length: 6 }, (_, i) =>
      makePlayer({ id: `av${i + 1}`, team_id: TEAM, name: `Beschikbaar ${i + 1}`, jersey_number: i + 2, type: 'regular' }))
    return { guest, regulars }
  }

  it('een AFWEZIGE gast met het laagste rugnummer staat niet tussen de eerste 6', async () => {
    const { guest, regulars } = buildPlayers()
    await renderDashboard({
      players: [guest, ...regulars],
      attendance: [{ event_id: 'ev1', team_id: TEAM, player_id: guest.id as string, status: 'absent' }],
    })
    const card = availabilityCard()
    expect(within(card).queryByText('Lage Gast')).not.toBeInTheDocument()
    for (const r of regulars) expect(within(card).getByText(r.name as string)).toBeInTheDocument()
  })

  it('een AANWEZIGE gast met het laagste rugnummer staat wél tussen de eerste 6 (en verdringt de zesde)', async () => {
    const { guest, regulars } = buildPlayers()
    await renderDashboard({
      players: [guest, ...regulars],
      attendance: [{ event_id: 'ev1', team_id: TEAM, player_id: guest.id as string, status: 'present' }],
    })
    const card = availabilityCard()
    expect(within(card).getByText('Lage Gast')).toBeInTheDocument()
    // Met de gast erbij zijn er 7 kandidaten; de zesde vaste speler (het
    // hoogste rugnummer) valt nu net buiten de top 6.
    expect(within(card).queryByText('Beschikbaar 6')).not.toBeInTheDocument()
    for (const r of regulars.slice(0, 5)) expect(within(card).getByText(r.name as string)).toBeInTheDocument()
  })
})

// ═══════════════════════════════════════════════════════════════════════
// Edge case (BRIEF.md §"EDGE CASES") — een event waarin ALLE spelers gast
// zijn: geen crash, opkomst "—" (nooit "0%")
// ═══════════════════════════════════════════════════════════════════════
describe('Edge — event waarin alle spelers gast zijn', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-19T10:00:00'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('dashboard rendert zonder crash en toont "—" als opkomstpercentage', async () => {
    const guests = [
      makePlayer({ id: 'eg1', team_id: TEAM, name: 'Enige Gast 1', type: 'guest' }),
      makePlayer({ id: 'eg2', team_id: TEAM, name: 'Enige Gast 2', type: 'guest' }),
    ]
    await renderDashboard({
      players: guests,
      attendance: [
        { event_id: 'ev1', team_id: TEAM, player_id: 'eg1', status: 'present' },
        { event_id: 'ev1', team_id: TEAM, player_id: 'eg2', status: 'absent' },
      ],
    })
    expect(attendancePercentage()).toBe('—')
    expect(attendancePercentage()).not.toBe('0%')
  })

  it('trainingsplan-pagina rendert zonder crash met uitsluitend gastspelers', async () => {
    await renderTrainingPlanPage({
      players: [
        makePlayer({ id: 'eg1', team_id: TEAM, name: 'Plan Gast', type: 'guest' }),
      ],
      attendance: [],
    })
    expect(screen.getByRole('heading', { name: nl.event.trainingPlan })).toBeInTheDocument()
  })
})

// ═══════════════════════════════════════════════════════════════════════
// AC7 — Agendapagina (/events): de rij-teller "{present}/{total}" sluit
// afwezige/onbekende gasten uit de noemer; een aanwezige gast telt wel mee.
// Faalt de players-query (het gast-filter), dan crasht de pagina niet en
// valt de noemer terug op de ongefilterde telling (de `total`-tak in de
// `attendanceMap`-berekening van `app/events/page.tsx`), en wordt
// uitsluitend het statische label
// hierboven ("opkomsttegel is fail-safe als de gast-query faalt").
// ═══════════════════════════════════════════════════════════════════════
function agendaEventRow(overrides: Row = {}): Row {
  return {
    id: 'agenda-e1',
    team_id: TEAM,
    type: 'training',
    date: '2026-08-19',
    time: '19:00',
    location: null,
    match_type: null,
    opponent: null,
    home_away: null,
    gather_time: null,
    notes: null,
    doelstelling: null,
    goals_for: null,
    goals_against: null,
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

async function renderEventsPage(opts: {
  user?: { id: string } | null
  events?: Row[]
  attendance?: Row[]
  players?: Row[]
  failPlayersQuery?: boolean
} = {}) {
  const user = opts.user === undefined ? { id: TEAM } : opts.user
  const tables: Record<string, Row[]> = {
    events: opts.events ?? [agendaEventRow()],
    attendance: opts.attendance ?? [],
    players: opts.players ?? [],
  }
  const supabase = opts.failPlayersQuery
    ? withFailingPlayersQuery(makeSupabase(user, tables))
    : makeSupabase(user, tables)
  vi.mocked(createClient).mockResolvedValue(
    supabase as unknown as Awaited<ReturnType<typeof createClient>>,
  )
  const el = await EventsPage()
  return render(<DictProvider dict={nl}>{el}</DictProvider>)
}

// Elk test-scenario in dit blok rendert precies één event met stats>0, dus
// de ene "<present>/<total>"-tekst op de pagina is ondubbelzinnig.
function agendaRowStat(): string {
  return screen.getByText(/^\d+\/\d+$/).textContent ?? ''
}

describe('AC7 — agendapagina (/events): rijteller sluit afwezige/onbekende gasten uit de noemer', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-19T10:00:00'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const regulars20 = Array.from({ length: 20 }, (_, i) =>
    makePlayer({ id: `ar${i + 1}`, team_id: TEAM, name: `Agenda Reg ${i + 1}`, type: 'regular' }))
  const guests6 = Array.from({ length: 6 }, (_, i) =>
    makePlayer({ id: `ag${i + 1}`, team_id: TEAM, name: `Agenda Gast ${i + 1}`, type: 'guest' }))

  it('(a) 20 vast (15 present/5 absent) + 6 gasten absent => rij toont 15/20, niet 15/26', async () => {
    const attendance: Row[] = [
      ...regulars20.map((p, i) => ({ event_id: 'agenda-e1', team_id: TEAM, player_id: p.id as string, status: i < 15 ? 'present' : 'absent' })),
      ...guests6.map((p) => ({ event_id: 'agenda-e1', team_id: TEAM, player_id: p.id as string, status: 'absent' })),
    ]
    await renderEventsPage({ players: [...regulars20, ...guests6], attendance })
    expect(agendaRowStat()).toBe('15/20')
  })

  // Kloppende cijfers (besluit V2, AC1.4): bewust aangepast van 21/26 naar
  // 15/20 — een aanwezige gast telt niet meer mee in teller of noemer.
  it('(b) diezelfde 6 gasten op present => rij toont 15/20, niet 21/26', async () => {
    const attendance: Row[] = [
      ...regulars20.map((p, i) => ({ event_id: 'agenda-e1', team_id: TEAM, player_id: p.id as string, status: i < 15 ? 'present' : 'absent' })),
      ...guests6.map((p) => ({ event_id: 'agenda-e1', team_id: TEAM, player_id: p.id as string, status: 'present' })),
    ]
    await renderEventsPage({ players: [...regulars20, ...guests6], attendance })
    expect(agendaRowStat()).toBe('15/20')
  })

  it('(c) een gast met status "unknown" telt niet mee in de noemer', async () => {
    const players = [
      makePlayer({ id: 'cr1', team_id: TEAM, name: 'C Reg 1', type: 'regular' }),
      makePlayer({ id: 'cg1', team_id: TEAM, name: 'C Gast 1', type: 'guest' }),
    ]
    const attendance: Row[] = [
      { event_id: 'agenda-e1', team_id: TEAM, player_id: 'cr1', status: 'present' },
      { event_id: 'agenda-e1', team_id: TEAM, player_id: 'cg1', status: 'unknown' },
    ]
    await renderEventsPage({ players, attendance })
    // Noemer telt alleen de vaste speler (1); de 'unknown' gast bestaat voor
    // deze teller niet — noch teller noch noemer.
    expect(agendaRowStat()).toBe('1/1')
  })

  // Kloppende cijfers: de kalender heeft één spelersquery (id, type, active)
  // i.p.v. aparte gast- en inactief-query's. Faalt die (AC1.7), dan valt de
  // teller terug op de ongefilterde records-telling.
  it('(d) faalt de players-query, dan crasht de pagina niet, toont de ongefilterde noemer en logt uitsluitend het statische label', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const players = [
      makePlayer({ id: 'dr1', team_id: TEAM, name: 'D Reg 1', type: 'regular' }),
      makePlayer({ id: 'dr2', team_id: TEAM, name: 'D Reg 2', type: 'regular' }),
      ...Array.from({ length: 6 }, (_, i) => makePlayer({ id: `dg${i + 1}`, team_id: TEAM, name: `D Gast ${i + 1}`, type: 'guest' })),
    ]
    const attendance: Row[] = [
      { event_id: 'agenda-e1', team_id: TEAM, player_id: 'dr1', status: 'present' },
      { event_id: 'agenda-e1', team_id: TEAM, player_id: 'dr2', status: 'present' },
      ...Array.from({ length: 6 }, (_, i) => ({ event_id: 'agenda-e1', team_id: TEAM, player_id: `dg${i + 1}`, status: 'absent' })),
    ]

    await renderEventsPage({ players, attendance, failPlayersQuery: true })

    // Ongefilterde noemer (records.length): 2 present regulars + 6 absent
    // gasten = 8 records, present blijft 2 — géén crash.
    expect(agendaRowStat()).toBe('2/8')

    expect(errorSpy).toHaveBeenCalledTimes(1)
    const logged = String(errorSpy.mock.calls[0][0])
    expect(logged).toContain('[events.players]')
    expect(logged).toContain(GUEST_QUERY_ERROR.code)
    expect(logged).not.toContain(GUEST_QUERY_ERROR.message)
    expect(logged).not.toContain(GUEST_QUERY_ERROR.details)

    errorSpy.mockRestore()
  })

  // Validator-punt 2 — tenant-isolatie van de NIEUWE gast-query in
  // app/events/page.tsx. Zonder de team_id-scoping op die query zou een
  // gastspeler van een ANDER team met hetzelfde speler-id de eigen
  // (reguliere) speler ten onrechte als "gast" classificeren, en een
  // afwezige "gast" telt niet mee in de noemer (teltMee, lib/
  // aanwezigheid-telling.ts). Dat effect is alleen zichtbaar te maken via
  // een id-botsing tussen teams: de database garandeert normaal unieke
  // ids, maar de team_id-filter moet die botsing al onmogelijk maken
  // vóórdat het id ooit relevant wordt — precies wat deze test bewijst.
  it('(e) een gastspeler van een ANDER team met hetzelfde speler-id verlaagt de noemer van de agendateller niet', async () => {
    const players = [
      makePlayer({ id: 'iso-r1', team_id: TEAM, name: 'Iso Reg 1', type: 'regular' }),
      makePlayer({ id: 'iso-shared', team_id: TEAM, name: 'Iso Shared', type: 'regular' }),
      makePlayer({ id: 'iso-shared', team_id: OTHER_TEAM, name: 'Andermans Gast', type: 'guest' }),
    ]
    const attendance: Row[] = [
      { event_id: 'agenda-e1', team_id: TEAM, player_id: 'iso-r1', status: 'present' },
      { event_id: 'agenda-e1', team_id: TEAM, player_id: 'iso-shared', status: 'absent' },
    ]
    await renderEventsPage({ players, attendance })
    // Blijft 'iso-shared' terecht als reguliere speler van het EIGEN team
    // geteld (geen lek uit OTHER_TEAM via het gedeelde id), dan telt de
    // afwezige gewoon mee in de noemer: 1 present / 2 total. Lekt de
    // OTHER_TEAM-gast toch mee, dan verdwijnt 'iso-shared' uit de noemer
    // en wordt het ten onrechte 1/1.
    expect(agendaRowStat()).toBe('1/2')
  })

  // Validator-punt 3 — een agenda-event waarvan ALLE attendance-rijen
  // afwezige gasten zijn: total wordt dan 0 en de teller verdwijnt volledig
  // uit de agendarij (AgendaRow in components/CalendarView.tsx rendert de
  // "{present}/{total}"-tekst alleen als total>0). Dat volgt logisch uit de
  // vastgestelde regel, maar was tot nu toe niet vastgelegd — zodat een
  // volgende sessie ziet dat dit bedoeld gedrag is en niet per ongeluk
  // "gerepareerd" wordt naar bijvoorbeeld "0/0".
  it('(f) een event waarvan alle attendance-rijen afwezige gasten zijn toont GEEN teller meer op de agendarij', async () => {
    const onlyGuests = Array.from({ length: 3 }, (_, i) =>
      makePlayer({ id: `only-g${i + 1}`, team_id: TEAM, name: `Only Gast ${i + 1}`, type: 'guest' }))
    const attendance: Row[] = onlyGuests.map((p) => ({
      event_id: 'agenda-e1', team_id: TEAM, player_id: p.id as string, status: 'absent',
    }))
    await renderEventsPage({ players: onlyGuests, attendance })
    expect(screen.queryByText(/^\d+\/\d+$/)).not.toBeInTheDocument()
  })
})

// ═══════════════════════════════════════════════════════════════════════
// Validator-punt 3 (kloppende cijfers: bewust aangepast) — de hero had een
// degradatiepad voor een gefaalde gast-query. Die query bestaat niet meer:
// de hero leest het type uit de al opgehaalde actieve spelers
// (telAanwezigheid). Een afwezige gast telt daardoor nooit mee in "afwezig".
// ═══════════════════════════════════════════════════════════════════════
describe('Validator-punt 3 — hero telt een afwezige gast niet mee (type uit de actieve spelers)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-19T10:00:00'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('staat een gast op afwezig, dan telt "afwezig" in de hero-legenda die gast niet mee', async () => {
    const regulars = [
      makePlayer({ id: 'vr1', team_id: TEAM, name: 'Val Reg 1', type: 'regular' }),
      makePlayer({ id: 'vr2', team_id: TEAM, name: 'Val Reg 2', type: 'regular' }),
    ]
    const guest = makePlayer({ id: 'vg1', team_id: TEAM, name: 'Val Gast 1', type: 'guest' })
    const attendance: Row[] = [
      { event_id: 'ev1', team_id: TEAM, player_id: 'vr1', status: 'present' },
      { event_id: 'ev1', team_id: TEAM, player_id: 'vr2', status: 'absent' },
      { event_id: 'ev1', team_id: TEAM, player_id: 'vg1', status: 'absent' },
    ]

    await renderDashboard({ players: [...regulars, guest], attendance })

    // Telde de gast mee, dan stond er "2 afwezig" i.p.v. "1 afwezig".
    expect(heroLegendText(nl.home.absent)).toBe(`1 ${nl.home.absent}`)
  })
})

// ═══════════════════════════════════════════════════════════════════════
// Blessure-status (story AC19, besluit 5) — de opkomsttegel (KPI via de RPC)
// telt een 'injured'-rij als afwezig; de hero-legenda toont geblesseerden
// sinds "kloppende cijfers" apart (eigen regel met healing-icoon). Een
// geblesseerde gast telt, net als een afwezige gast, nergens mee.
// ═══════════════════════════════════════════════════════════════════════
describe('Blessure-status — dashboard telt injured als afwezig (AC19, besluit 5)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-19T10:00:00'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const regulars = [
    makePlayer({ id: 'b1', team_id: TEAM, name: 'Blessure Reg 1', type: 'regular' }),
    makePlayer({ id: 'b2', team_id: TEAM, name: 'Blessure Reg 2', type: 'regular' }),
    makePlayer({ id: 'b3', team_id: TEAM, name: 'Blessure Reg 3', type: 'regular' }),
  ]
  const attendanceMet = (status: string): Row[] => [
    { event_id: 'ev1', team_id: TEAM, player_id: 'b1', status: 'present' },
    { event_id: 'ev1', team_id: TEAM, player_id: 'b2', status },
    { event_id: 'ev1', team_id: TEAM, player_id: 'b3', status: 'absent' },
  ]

  // De KPI komt uit de RPC over afgelopen events: de rijen staan daarom op
  // het verleden-event (opVerledenEvent), niet op het hero-event van vandaag.
  it('opkomsttegel: 1 aanwezig + 1 geblesseerd + 1 afwezig = 33%, gelijk aan de situatie met twee afwezigen', async () => {
    const { unmount } = await renderDashboard({ players: regulars, attendance: opVerledenEvent(attendanceMet('absent')) })
    const metAbsent = attendancePercentage()
    unmount()
    await renderDashboard({ players: regulars, attendance: opVerledenEvent(attendanceMet('injured')) })
    expect(attendancePercentage()).toBe(metAbsent)
    expect(metAbsent).toBe('33%')
  })

  it('hero-legenda: geblesseerd staat apart (1) en telt niet bij "afwezig" (1) of "geen reactie" (0)', async () => {
    await renderDashboard({ players: regulars, attendance: attendanceMet('injured') })
    expect(heroLegendText(nl.home.present)).toBe(`1 ${nl.home.present}`)
    expect(heroLegendText(nl.home.absent)).toBe(`1 ${nl.home.absent}`)
    expect(heroLegendText(nl.home.injuredLegend)).toBe(`1 ${nl.home.injuredLegend}`)
    expect(heroLegendText(nl.home.noResponse)).toBe(`0 ${nl.home.noResponse}`)
  })

  it('een geblesseerde GAST verandert opkomst en hero niet (telt nergens mee)', async () => {
    const gast = makePlayer({ id: 'bg', team_id: TEAM, name: 'Blessure Gast', type: 'guest' })
    const rijen: Row[] = [...attendanceMet('injured'), { event_id: 'ev1', team_id: TEAM, player_id: 'bg', status: 'injured' }]
    // Hero (vandaag) én KPI (verleden-event) met dezelfde situatie.
    await renderDashboard({
      players: [...regulars, gast],
      attendance: [...rijen, ...opVerledenEvent(rijen)],
    })
    expect(attendancePercentage()).toBe('33%')
    expect(heroLegendText(nl.home.absent)).toBe(`1 ${nl.home.absent}`)
    expect(heroLegendText(nl.home.injuredLegend)).toBe(`1 ${nl.home.injuredLegend}`)
  })

  it('Beschikbaarheid-tegel rendert een geblesseerde speler met het label "Geblesseerd" (geen crash)', async () => {
    await renderDashboard({ players: regulars, attendance: attendanceMet('injured') })
    const card = availabilityCard()
    expect(within(card).getByText('Blessure Reg 2')).toBeInTheDocument()
    expect(within(card).getByText(nl.home.injuredStatus)).toBeInTheDocument()
  })
})
