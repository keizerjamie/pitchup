'use client'

import { useId, useState, useTransition, type ReactNode } from 'react'
import {
  Diagram,
  Oefening,
  OefeningCategorie,
  OefeningTeam,
  Veldzone,
  PERIODIZATION_CATEGORIES,
} from '@/lib/types'
import { VALID_TEAM_SIZES, formatiesVoorTeam, basisFormatieDef, isFormatieGeldigVoorTeam } from '@/lib/formaties'
import type { OefeningInput } from '@/lib/oefening'
import { teamBereikLabel } from '@/lib/oefening-bezetting'
import FormationField from '@/components/FormationField'
import DiagramEditor from '@/components/DiagramEditor'
import DiagramView from '@/components/DiagramView'
import { markerFill } from '@/components/DiagramElements'
import { generateDiagram } from '@/lib/diagram'
import { useDict } from '@/lib/i18n-context'
import ChevronIcon from '@/components/icons/ChevronIcon'
import BottomSheet from '@/components/ui/BottomSheet'

const ALL_CATS = PERIODIZATION_CATEGORIES
const TEAM_SIZES = VALID_TEAM_SIZES
const MAX_TEAMS = 6

// Volgorde-onafhankelijke serialisatie: JSONB bewaart de sleutelvolgorde van
// een object niet, dus een tekening die uit de database terugkomt heeft een
// andere sleutelvolgorde dan wat generateDiagram net heeft gebouwd. `undefined`
// wordt overgeslagen, net als bij JSON.stringify.
function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`
  if (v !== null && typeof v === 'object') {
    const entries = Object.entries(v as Record<string, unknown>)
      .filter(([, val]) => val !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([k, val]) => `${JSON.stringify(k)}:${stableStringify(val)}`).join(',')}}`
  }
  return JSON.stringify(v) ?? 'null'
}

// Vingerafdruk van de invoer waaruit een tekening gegenereerd wordt. Wordt
// vergeleken om te weten of een handmatig aangepaste tekening nog bij de
// huidige teams/neutralen/veldzone hoort.
function diagramSignature(teams: OefeningTeam[], aantalNeutralen: number, veldzone: Veldzone | null): string {
  return stableStringify({ teams, aantalNeutralen, veldzone })
}

// generateDiagram is puur en deterministisch: een opgeslagen tekening die
// exact gelijk is aan wat de generator voor de opgeslagen oefening oplevert,
// is nooit met de hand aangepast en mag de teams dus gewoon blijven volgen.
// (Een tekening van een oudere generator-versie matcht niet en telt dan als
// handmatig — dat is de veilige kant: die wordt nooit stilzwijgend overschreven.)
function isAutoDiagram(oefening: Oefening): boolean {
  if (!oefening.diagram) return false
  return (
    stableStringify(oefening.diagram) ===
    stableStringify(generateDiagram(oefening.teams, oefening.aantal_neutralen, oefening.veldzone))
  )
}

// Teams zoals ze meegaan naar de tekening: alleen rijen met een gekozen
// grootte (zelfde filter als handleSubmit).
function rowsToDiagramTeams(rows: TeamRow[]): OefeningTeam[] {
  return rows
    .filter((tm): tm is TeamRow & { grootte: number } => tm.grootte !== null)
    .map((tm) => ({ grootte: tm.grootte, formaties: tm.formaties, keeperInGrootte: tm.keeperInGrootte }))
}

// Team-rij tijdens het bewerken: grootte mag tijdelijk leeg (null) zijn
// zolang de gebruiker nog geen keuze heeft gemaakt. Alleen rijen met een
// gekozen grootte worden meegenomen in de uiteindelijke OefeningInput.
// keeperInGrootte is (in tegenstelling tot OefeningTeam) NIET optioneel in de
// lokale state — er is altijd een expliciete waarde (default true), zodat elke
// afgeleide berekening (catalogus, filtering) een ondubbelzinnige teamvorm heeft.
interface TeamRow {
  grootte: number | null
  formaties: string[]
  keeperInGrootte: boolean
  // Bovengrens van een flexibel team (bereikVoorTeam, lib/oefening-bezetting.ts).
  // null = vast/exact team. Nooit samen met een gekozen formatie — zie
  // handleTeamSizeChange/selectTeamFormatie/setTeamGrootteMax.
  grootteMax: number | null
}

interface Props {
  /** Aanwezig => bewerk-modus met vooringevulde waarden; afwezig => nieuwe oefening. */
  initial?: Oefening | null
  onCancel: () => void
  /** De aanroeper bepaalt welke server action wordt gebruikt (createOefening / updateOefening / createAndAddOefening). */
  onSubmit: (input: OefeningInput) => Promise<unknown>
  /** Voorinvullen bij het aanmaken vanuit een periodiserings-suggestie (alleen gebruikt als `initial` ontbreekt). */
  presetCategorie?: OefeningCategorie
  presetNaam?: string
  /** Optionele, neutrale hint-regel bovenin (bij de foutbanner-plek). Alleen
   *  meegegeven door aanroepers die bewerken vanaf een plek waar de oefening
   *  ook nog ergens anders live gekoppeld kan zijn (trainingskaart, picker) —
   *  de losstaande bibliotheekpagina geeft dit bewust niet mee. */
  hint?: string
}

// Filtert meegekomen `formaties` alvast op geldigheid tegen de huidige
// categorie: voorkomt dat een inmiddels ongeldige, opgeslagen selectie in de
// state komt — anders geeft een ongerelateerde wijziging bij opslaan een
// serverfout. Reduceert de selectie daarna ook tot maximaal 1 item: legacy
// rijen uit de teruggedraaide multi-select-feature kunnen nog meerdere
// geldige keys bevatten, terwijl de UI overal single-select afdwingt. Bij
// meerdere waarden wint dezelfde alfabetisch-eerste die basisFormatieDef ook
// als "de" basisformatie aanwijst.
function teamsToRows(teams: OefeningTeam[], categorie: OefeningCategorie): TeamRow[] {
  return teams.map((t) => {
    const keeperInGrootte = t.keeperInGrootte ?? true
    const geldig = (t.formaties ?? []).filter((key) =>
      isFormatieGeldigVoorTeam(key, { grootte: t.grootte, keeperInGrootte }, categorie),
    )
    const basis = basisFormatieDef({ grootte: t.grootte, formaties: geldig, keeperInGrootte })
    const formaties = basis ? [basis.key] : []
    // Dit is exact de teamsToRows-valkuil (geheugen.md): de weergave leest
    // grootteMax al genormaliseerd (basisFormatieDef/FormationField), maar
    // zonder deze regel zou de editor-INITIALISATIE het bereik stilzwijgend
    // laten vallen zodra de trainer een bestaande oefening opent en opslaat.
    // Een rij met een (nog geldige) formatie krijgt nooit een bereik.
    const grootteMax = geldig.length > 0 ? null : (t.grootteMax ?? null)
    return { grootte: t.grootte, formaties, keeperInGrootte, grootteMax }
  })
}

// De optionele invoer is op aanvraag beschikbaar, zonder iets aan de invoerstate
// te veranderen. De samenvatting blijft zichtbaar als een onderdeel dicht is.
function EditorSection({ title, summary, open, onToggle, children }: {
  title: string
  summary: string
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const panelId = useId()
  const summaryId = useId()
  return (
    <section className="rounded-xl border border-[var(--border-soft)] bg-surface">
      <button
        type="button"
        aria-label={title}
        aria-expanded={open}
        aria-controls={panelId}
        aria-describedby={summaryId}
        onClick={onToggle}
        className="w-full min-h-14 flex items-center justify-between gap-3 text-left px-4 py-3 rounded-xl hover:bg-surface-sunken transition"
      >
        <span className="min-w-0">
          <span className="block font-semibold text-sm text-ink">{title}</span>
          <span id={summaryId} className="block text-xs text-muted mt-0.5 break-words">{summary}</span>
        </span>
        <ChevronIcon open={open} className="w-5 h-5 shrink-0 text-muted" />
      </button>
      <div id={panelId} hidden={!open} className="border-t border-[var(--border-soft)] p-3 sm:p-4 space-y-4">{open && children}</div>
    </section>
  )
}

export default function OefeningEditor({ initial, onCancel, onSubmit, presetCategorie, presetNaam, hint }: Props) {
  const t = useDict()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const [naam, setNaam] = useState(initial?.naam ?? presetNaam ?? '')
  const [beschrijving, setBeschrijving] = useState(initial?.beschrijving ?? '')
  const initialCategorie = initial?.categorie ?? presetCategorie ?? 'partijen_groot'
  const [categorie, setCategorie] = useState<OefeningCategorie>(initialCategorie)
  const [duurMin, setDuurMin] = useState<number | null>(initial?.duur_min ?? null)
  const [breedteM, setBreedteM] = useState<number | null>(initial?.breedte_m ?? null)
  const [lengteM, setLengteM] = useState<number | null>(initial?.lengte_m ?? null)
  const [veldzone, setVeldzone] = useState<Veldzone | null>(initial?.veldzone ?? null)
  const [teams, setTeams] = useState<TeamRow[]>(() => teamsToRows(initial?.teams ?? [], initialCategorie))
  const [aantalNeutralen, setAantalNeutralen] = useState<number>(initial?.aantal_neutralen ?? 0)
  // Bovengrens van een flexibel aantal neutralen (supabase/oefening-flexibel-
  // aantal.sql). null = vast aantal.
  const [aantalNeutralenMax, setAantalNeutralenMax] = useState<number | null>(initial?.aantal_neutralen_max ?? null)
  const [showDiagramEditor, setShowDiagramEditor] = useState(false)
  const [showPlayers, setShowPlayers] = useState(!!initial)
  const [showField, setShowField] = useState(!!initial)

  // ── Tekening: twee standen ─────────────────────────────────────────────────
  // Automatisch (handmatigDiagram === null): de tekening wordt bij elke render
  //   opnieuw uit de huidige teams/neutralen/veldzone gegenereerd en loopt dus
  //   nooit achter — ook niet als de trainer de sectie opent vóórdat de teams
  //   goed staan (de oude bron van verkeerde tekeningen).
  // Handmatig (handmatigDiagram !== null): de trainer heeft gesleept/geplaatst;
  //   die tekening wordt bewaard. Wijzigen de teams daarna, dan verschijnt een
  //   melding met één knop om terug te vallen op de automatische stand.
  const [initialIsAuto] = useState(() => (initial ? isAutoDiagram(initial) : false))
  const [handmatigDiagram, setHandmatigDiagram] = useState<Diagram | null>(() =>
    initialIsAuto ? null : (initial?.diagram ?? null),
  )
  // Vingerafdruk van de invoer op het moment van de laatste handmatige
  // aanpassing; wijkt de huidige vingerafdruk af, dan loopt de tekening achter.
  const [handmatigBasis, setHandmatigBasis] = useState<string | null>(() =>
    initial?.diagram && !initialIsAuto
      ? diagramSignature(rowsToDiagramTeams(teamsToRows(initial.teams, initialCategorie)), initial.aantal_neutralen, initial.veldzone)
      : null,
  )
  // Heeft deze oefening een tekening? Opgeslagen tekening, of de trainer heeft
  // de sectie geopend. Zonder tekening blijft `diagram` null (de weergaven
  // vallen dan terug op de formatievelden per team, ook bij flexibele aantallen).
  const [tekeningActief, setTekeningActief] = useState(() => !!initial?.diagram)
  // orientatie heeft (net als voorheen) geen eigen invoerveld in deze sheet;
  // bestaande waarde wordt bij bewerken behouden i.p.v. stilzwijgend gereset.
  const orientatie = initial?.orientatie ?? 'vrij'

  const diagramTeams = rowsToDiagramTeams(teams)
  const signature = diagramSignature(diagramTeams, aantalNeutralen, veldzone)
  const isHandmatig = handmatigDiagram !== null
  const tekeningVerouderd = isHandmatig && handmatigBasis !== signature
  // De tekening zoals hij getoond én opgeslagen wordt.
  const effectiefDiagram: Diagram | null = isHandmatig
    ? handmatigDiagram
    : tekeningActief
      ? generateDiagram(diagramTeams, aantalNeutralen, veldzone)
      : null

  // Vingerafdruk van de invoer bij openen; dirty = er is sindsdien iets gewijzigd.
  const [initieleInput] = useState(() => stableStringify(bouwInput()))
  const dirty = stableStringify(bouwInput()) !== initieleInput

  function handleDiagramChange(d: Diagram) {
    setHandmatigDiagram(d)
    // Elke handmatige aanpassing geldt als "past bij de teams van nu".
    setHandmatigBasis(signature)
  }

  function handleDiagramRegenerate() {
    setHandmatigDiagram(null)
    setHandmatigBasis(null)
    setTekeningActief(true)
  }

  function toggleDiagramEditor() {
    setShowDiagramEditor((v) => !v)
    setTekeningActief(true)
  }

  const catLabel = (key: string) => t.periodization.categories[key] ?? key

  function addTeam() {
    setTeams((prev) =>
      prev.length >= MAX_TEAMS ? prev : [...prev, { grootte: null, formaties: [], keeperInGrootte: true, grootteMax: null }],
    )
  }

  function removeTeam(index: number) {
    setTeams((prev) => prev.filter((_, i) => i !== index))
  }

  function handleTeamSizeChange(index: number, newSize: number | null) {
    setTeams((prev) => prev.map((tm, i) => {
      if (i !== index) return tm
      // 11-tal forceert altijd een keeper — geen keuze te tonen/te bewaren.
      const keeperInGrootte = newSize === 11 ? true : tm.keeperInGrootte
      const formaties =
        newSize === null
          ? []
          : tm.formaties.filter((key) => isFormatieGeldigVoorTeam(key, { grootte: newSize, keeperInGrootte }, categorie))
      // Stille-filter-precedent (zelfde als de formatieselectie hierboven):
      // een bovengrens die onder de nieuwe grootte zou komen te liggen
      // vervalt, net als een niet-meer-passende formatie.
      const grootteMax =
        newSize === null ? null : (tm.grootteMax !== null && tm.grootteMax >= newSize ? tm.grootteMax : null)
      return { grootte: newSize, formaties, keeperInGrootte, grootteMax }
    }))
  }

  // Single-select: dezelfde chip nogmaals aanklikken maakt de selectie leeg
  // ("geen formatie"); een andere chip aanklikken vervangt de vorige keuze.
  function selectTeamFormatie(index: number, key: string) {
    setTeams((prev) => prev.map((tm, i) => {
      if (i !== index) return tm
      const formaties = tm.formaties.includes(key) ? [] : [key]
      // Defensief (de UI disabled de chips al zodra grootteMax gezet is, zie
      // de teamrij hieronder): een formatie en een bereik gaan nooit samen.
      return { ...tm, formaties, grootteMax: formaties.length > 0 ? null : tm.grootteMax }
    }))
  }

  // Nieuw select "Tot en met": leeg (`''`) → vast/exact team.
  function setTeamGrootteMax(index: number, value: number | null) {
    setTeams((prev) => prev.map((tm, i) => (i === index ? { ...tm, grootteMax: value } : tm)))
  }

  // Keeper-schakelaar is per team: wijzigen van team A raakt team B niet.
  function setTeamKeeper(index: number, keeperInGrootte: boolean) {
    setTeams((prev) => prev.map((tm, i) => {
      if (i !== index || tm.grootte === null) return tm
      const formaties = tm.formaties.filter((key) =>
        isFormatieGeldigVoorTeam(key, { grootte: tm.grootte as number, keeperInGrootte }, categorie),
      )
      return { ...tm, keeperInGrootte, formaties }
    }))
  }

  // Categorie is oefening-breed: raakt de selectie van ALLE teamrijen tegelijk.
  function handleCategorieChange(newCategorie: OefeningCategorie) {
    setCategorie(newCategorie)
    setTeams((prev) => prev.map((tm) => {
      if (tm.grootte === null) return tm
      const formaties = tm.formaties.filter((key) =>
        isFormatieGeldigVoorTeam(key, { grootte: tm.grootte as number, keeperInGrootte: tm.keeperInGrootte }, newCategorie),
      )
      return { ...tm, formaties }
    }))
  }

  // Eén bron voor wat er opgeslagen wordt: gebruikt door handleSubmit én door
  // de dirty-vergelijking (BottomSheet-waarschuwing bij wegvegen).
  function bouwInput(): OefeningInput {
    return {
      naam: naam.trim(),
      beschrijving: beschrijving || null,
      categorie,
      duur_min: duurMin,
      breedte_m: breedteM,
      lengte_m: lengteM,
      orientatie,
      veldzone,
      teams: teams
        .filter((tm): tm is TeamRow & { grootte: number } => tm.grootte !== null)
        .map((tm) => ({
          grootte: tm.grootte,
          formaties: tm.formaties,
          keeperInGrootte: tm.keeperInGrootte,
          // Spread-vorm (zelfde precedent als normalizeOefeningTeam/validateOefening):
          // een exact team stuurt geen `grootteMax: null`-ruis mee.
          ...(tm.grootteMax !== null ? { grootteMax: tm.grootteMax } : {}),
        })),
      aantal_neutralen: aantalNeutralen,
      aantal_neutralen_max: aantalNeutralenMax,
      diagram: effectiefDiagram,
    }
  }

  function handleSubmit() {
    setError(null)
    const input = bouwInput()
    startTransition(async () => {
      try {
        await onSubmit(input)
      } catch (e) {
        setError(e instanceof Error ? e.message : t.oefeningen.genericError)
      }
    })
  }

  const isEdit = !!initial
  const completedTeams = teams.filter((team): team is TeamRow & { grootte: number } => team.grootte !== null)
  const playersSummary = [
    ...(completedTeams.length ? [completedTeams.map((team) => teamBereikLabel({
      grootte: team.grootte, formaties: team.formaties, keeperInGrootte: team.keeperInGrootte, grootteMax: team.grootteMax,
    })).join(' vs ')] : []),
    ...(aantalNeutralen || aantalNeutralenMax !== null
      ? [t.oefeningen.neutralsBadge.replace('{n}', aantalNeutralenMax !== null ? `${aantalNeutralen}–${aantalNeutralenMax}` : String(aantalNeutralen))]
      : []),
  ].join(' · ')
  const fieldSummary = [
    ...(breedteM !== null ? [`${t.trainingPlan.fieldWidth}: ${breedteM}`] : []),
    ...(lengteM !== null ? [`${t.trainingPlan.fieldLength}: ${lengteM}`] : []),
    ...(veldzone !== null ? [t.trainingPlan.fieldZones[veldzone]] : []),
  ].join(' · ')

  return (
    <BottomSheet
      onClose={onCancel}
      titel={isEdit ? t.oefeningen.editTitle : t.oefeningen.newTitle}
      sluitLabel={t.common.close}
      dirty={dirty}
      ondertitel={!isEdit ? t.oefeningen.editorQuickHint : undefined}
    >
      <div className="p-4 sm:p-5 space-y-3">
        {hint && (
          <p className="text-xs text-faint bg-surface-sunken rounded-lg px-3 py-2">{hint}</p>
        )}

        {/* Naam */}
        <div>
          <label htmlFor="oefening-naam" className="block text-sm font-semibold text-muted mb-1.5">{t.trainingPlan.exerciseName} *</label>
          <input
            id="oefening-naam"
            type="text"
            value={naam}
            onChange={(e) => setNaam(e.target.value)}
            placeholder={t.trainingPlan.exerciseNamePlaceholder}
            className="w-full px-4 py-3 rounded-xl border border-[var(--border-soft)] focus:outline-none focus:border-warning focus:ring-2 focus:ring-warning/30 bg-surface text-ink placeholder:text-faint"
          />
        </div>

        {/* Categorie en duur: naast elkaar op bredere telefoons. */}
        <div className="grid grid-cols-1 min-[360px]:grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)] gap-3">
          <div className="min-w-0">
            <label htmlFor="oefening-categorie" className="block text-sm font-semibold text-muted mb-1.5">{t.trainingPlan.category}</label>
            <select
              id="oefening-categorie"
              value={categorie}
              onChange={(e) => handleCategorieChange(e.target.value as OefeningCategorie)}
              className="w-full px-4 py-3 rounded-xl border border-[var(--border-soft)] focus:outline-none focus:border-warning focus:ring-2 focus:ring-warning/30 text-ink bg-surface"
            >
              {ALL_CATS.map((cat) => (
                <option key={cat.key} value={cat.key}>{catLabel(cat.key)}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="oefening-duur" className="block text-sm font-semibold text-muted mb-1.5">{t.trainingPlan.duration}</label>
            <input
              id="oefening-duur" type="number" min={0} max={120} inputMode="numeric"
              value={duurMin ?? ''}
              onChange={(e) => setDuurMin(e.target.value ? parseInt(e.target.value) : null)}
              placeholder="—"
              className="w-full min-w-0 px-3 py-3 rounded-xl border border-[var(--border-soft)] focus:outline-none focus:border-warning focus:ring-2 focus:ring-warning/30 bg-surface text-ink placeholder:text-faint"
            />
          </div>
        </div>

        {/* Beschrijving */}
        <div>
          <label htmlFor="oefening-beschrijving" className="block text-sm font-semibold text-muted mb-1.5">{t.trainingPlan.exerciseDescription}</label>
          <textarea
            id="oefening-beschrijving"
            rows={2}
            value={beschrijving ?? ''}
            onChange={(e) => setBeschrijving(e.target.value)}
            placeholder={t.trainingPlan.exerciseDescriptionPlaceholder}
            className="w-full px-4 py-3 rounded-xl border border-[var(--border-soft)] focus:outline-none focus:border-warning focus:ring-2 focus:ring-warning/30 bg-surface text-ink placeholder:text-faint resize-y text-base"
          />
        </div>

        <EditorSection
          title={t.oefeningen.editorPlayersTitle}
          summary={playersSummary || t.oefeningen.editorPlayersHint}
          open={showPlayers}
          onToggle={() => setShowPlayers((open) => !open)}
        >
          {/* Teams — dynamische lijst. De toevoegknop staat ONDER de lijst
              (waar het nieuwe team verschijnt) en is groot genoeg om op
              mobiel niet te missen. */}
          <div>
            <h4 className="text-sm font-semibold text-ink mb-2">{t.oefeningen.teamsSection}</h4>

            {teams.length === 0 && (
              <p className="text-xs text-faint">{t.oefeningen.noTeamsHint}</p>
            )}

            <div className="space-y-3">
              {teams.map((team, i) => {
                const formationOptions =
                  team.grootte !== null
                    ? formatiesVoorTeam({ grootte: team.grootte, keeperInGrootte: team.keeperInGrootte }, categorie)
                    : []
                const basis =
                  team.grootte !== null
                    ? basisFormatieDef({ grootte: team.grootte, formaties: team.formaties, keeperInGrootte: team.keeperInGrootte })
                    : null
                return (
                  <div key={i} className="rounded-xl border border-[var(--border-soft)] p-3 space-y-2">
                    {/* Kop: "Team n" met de kleur die dit team in de tekening
                        krijgt (markerFill), zodat team en tekening aan elkaar
                        te koppelen zijn. Verwijderknop rechts in de kop. */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                        <span
                          aria-hidden="true"
                          className="inline-block w-3 h-3 rounded-full border border-[#111827]/40"
                          style={{ background: markerFill('speler', i) }}
                        />
                        {t.oefeningen.teamLabel.replace('{n}', String(i + 1))}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeTeam(i)}
                        aria-label={t.oefeningen.removeTeamAria}
                        className="relative hit-slop flex-shrink-0 w-9 h-9 rounded-lg hover:bg-panel-red flex items-center justify-center text-faint hover:text-panel-red-ink transition-colors"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="flex-1 min-w-0">
                        <label htmlFor={`team-size-${i}`} className="block text-xs font-semibold text-muted mb-1">{t.oefeningen.teamSize}</label>
                        <select
                          id={`team-size-${i}`}
                          value={team.grootte ?? ''}
                          onChange={(e) => handleTeamSizeChange(i, e.target.value ? Number(e.target.value) : null)}
                          className="w-full px-3 py-2 rounded-lg border border-[var(--border-soft)] focus:outline-none focus:border-warning focus:ring-2 focus:ring-warning/30 text-base text-ink bg-surface"
                        >
                          <option value="">{t.oefeningen.noTeamSize}</option>
                          {TEAM_SIZES.map((n) => (
                            <option key={n} value={n}>{n}</option>
                          ))}
                        </select>
                      </div>
                      <div className="flex-1 min-w-0">
                        <label htmlFor={`team-size-max-${i}`} className="block text-xs font-semibold text-muted mb-1">{t.oefeningen.teamSizeMax}</label>
                        <select
                          id={`team-size-max-${i}`}
                          value={team.grootteMax ?? ''}
                          disabled={team.grootte === null || team.formaties.length > 0}
                          onChange={(e) => setTeamGrootteMax(i, e.target.value ? Number(e.target.value) : null)}
                          className="w-full px-3 py-2 rounded-lg border border-[var(--border-soft)] focus:outline-none focus:border-warning focus:ring-2 focus:ring-warning/30 text-base text-ink bg-surface disabled:opacity-50"
                        >
                          <option value="">{t.oefeningen.rangeNone}</option>
                          {team.grootte !== null && TEAM_SIZES.filter((n) => n >= (team.grootte as number)).map((n) => (
                            <option key={n} value={n}>{n}</option>
                          ))}
                        </select>
                        {/* Bereik-hint: legt uit wat dit veld doet, of waarom
                            het (samen met de formatiechips hieronder) disabled
                            staat — nooit de een de ander stilzwijgend wissen. */}
                        <p className="text-[11px] text-faint mt-1">
                          {team.formaties.length > 0 ? t.oefeningen.rangeFormationHint : t.oefeningen.rangeHint}
                        </p>
                      </div>
                    </div>

                    {/* Keeper-schakelaar per team — verborgen bij een 11-tal
                        (die forceert de keeper altijd, geen keuze nodig). */}
                    {team.grootte !== null && team.grootte !== 11 && (
                      <div>
                        <label className="block text-xs font-semibold text-muted mb-1">{t.oefeningen.keeperLabel}</label>
                        <div role="group" aria-label={t.oefeningen.keeperLabel} className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            aria-pressed={team.keeperInGrootte}
                            onClick={() => setTeamKeeper(i, true)}
                            className={`min-h-11 py-2 px-3 rounded-lg text-xs font-semibold border-2 transition ${
                              team.keeperInGrootte
                                ? 'bg-warning text-white border-warning'
                                : 'border-[var(--border-soft)] text-muted hover:border-warning/50'
                            }`}
                          >
                            {t.oefeningen.keeperIncluded}
                          </button>
                          <button
                            type="button"
                            aria-pressed={!team.keeperInGrootte}
                            onClick={() => setTeamKeeper(i, false)}
                            className={`min-h-11 py-2 px-3 rounded-lg text-xs font-semibold border-2 transition ${
                              !team.keeperInGrootte
                                ? 'bg-warning text-white border-warning'
                                : 'border-[var(--border-soft)] text-muted hover:border-warning/50'
                            }`}
                          >
                            {t.oefeningen.keeperExcluded}
                          </button>
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-muted mb-1">{t.oefeningen.formation}</label>
                      {team.grootte !== null && (
                        formationOptions.length > 0 ? (
                          <div role="group" aria-label={t.oefeningen.formation} className="flex flex-wrap gap-2">
                            {formationOptions.map((f) => {
                              const selected = team.formaties.includes(f.key)
                              const bereikActief = team.grootteMax !== null
                              return (
                                <button
                                  key={f.key}
                                  type="button"
                                  aria-pressed={selected}
                                  disabled={bereikActief}
                                  onClick={() => selectTeamFormatie(i, f.key)}
                                  className={`min-h-11 py-2 px-3 rounded-lg text-xs font-semibold border-2 transition disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:border-[var(--border-soft)] ${
                                    selected
                                      ? 'bg-warning text-white border-warning'
                                      : 'border-[var(--border-soft)] text-muted hover:border-warning/50'
                                  }`}
                                >
                                  {f.label}
                                </button>
                              )
                            })}
                          </div>
                        ) : (
                          // AC18 — lege catalogus (bv. grootte 3 + inclusief keeper +
                          // partijen_groot): geen opties om uit te kiezen, disabled-staat.
                          <span
                            data-testid={`geen-formaties-${i}`}
                            aria-disabled="true"
                            className="inline-block py-1.5 px-3 rounded-lg text-xs font-semibold border-2 border-[var(--border-soft)] text-faint opacity-60 cursor-not-allowed"
                          >
                            {t.oefeningen.noFormationsAvailable}
                          </span>
                        )
                      )}
                      {team.grootte !== null && team.grootteMax !== null && (
                        <p className="text-[11px] text-faint mt-1">{t.oefeningen.rangeFormationHint}</p>
                      )}
                    </div>

                    {/* Preview: bij een gekozen formatie de bekende
                        `grootte · label`; bij een bereik (per definitie geen
                        formatie) het bereik-label, zodat de trainer het ook
                        hier terugziet — nu ook zonder formatie getoond zodra
                        er een bereik is. */}
                    {team.grootte !== null && (basis || team.grootteMax !== null) && (
                      <FormationField
                        positions={basis?.positions ?? []}
                        label={`${teamBereikLabel({ grootte: team.grootte, formaties: team.formaties, keeperInGrootte: team.keeperInGrootte, grootteMax: team.grootteMax })}${basis ? ` · ${basis.label}` : ''}`}
                        sizePx={110}
                      />
                    )}
                  </div>
                )
              })}
            </div>

            <button
              type="button"
              onClick={addTeam}
              disabled={teams.length >= MAX_TEAMS}
              className="mt-3 w-full min-h-11 py-3 rounded-lg border border-[var(--border-soft)] text-sm font-semibold text-ink hover:bg-surface-sunken transition disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {t.oefeningen.addTeam}
            </button>
            {teams.length >= MAX_TEAMS && (
              <p className="text-[11px] text-faint mt-1 text-center">{t.oefeningen.maxTeamsHint.replace('{n}', String(MAX_TEAMS))}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="oefening-neutralen" className="block text-sm font-semibold text-muted mb-1.5">{t.oefeningen.neutralsLabel}</label>
              <input
                id="oefening-neutralen"
                type="number" min={0} max={30} inputMode="numeric"
                value={aantalNeutralen}
                onChange={(e) => {
                  const raw = parseInt(e.target.value)
                  const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(30, raw)) : 0
                  setAantalNeutralen(clamped)
                }}
                className="w-full px-4 py-3 rounded-xl border border-[var(--border-soft)] focus:outline-none focus:border-warning focus:ring-2 focus:ring-warning/30 bg-surface text-ink"
              />
            </div>
            <div>
              <label htmlFor="oefening-neutralen-max" className="block text-sm font-semibold text-muted mb-1.5">{t.oefeningen.neutralsMaxLabel}</label>
              <input
                id="oefening-neutralen-max"
                type="number" min={aantalNeutralen} max={30} inputMode="numeric"
                value={aantalNeutralenMax ?? ''}
                // Eerst op '' testen, nooit `|| null` — 0 is een geldige
                // bovengrens bij een basisaantal van 0 (falsy-zero-valkuil).
                onChange={(e) => setAantalNeutralenMax(e.target.value === '' ? null : Number(e.target.value))}
                placeholder={t.oefeningen.rangeNone}
                className="w-full px-4 py-3 rounded-xl border border-[var(--border-soft)] focus:outline-none focus:border-warning focus:ring-2 focus:ring-warning/30 bg-surface text-ink placeholder:text-faint"
              />
            </div>
          </div>

        </EditorSection>

        <EditorSection
          title={t.oefeningen.editorFieldTitle}
          summary={fieldSummary || t.oefeningen.editorFieldHint}
          open={showField}
          onToggle={() => setShowField((open) => !open)}
        >
          {/* Veldgrootte */}
          <div>
            <label className="block text-sm font-semibold text-muted mb-1.5">{t.trainingPlan.fieldSize}</label>
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <label htmlFor="oefening-breedte" className="block text-xs font-semibold text-muted mb-1">{t.trainingPlan.fieldWidth}</label>
                <input
                  type="number" min={0} max={200} step={0.5} inputMode="decimal"
                  id="oefening-breedte"
                  value={breedteM ?? ''}
                  onChange={(e) => setBreedteM(e.target.value ? parseFloat(e.target.value) : null)}
                  placeholder={t.trainingPlan.fieldWidth}
                  className="w-full min-w-0 px-3 py-3 rounded-xl border border-[var(--border-soft)] focus:outline-none focus:border-warning focus:ring-2 focus:ring-warning/30 bg-surface text-ink placeholder:text-faint text-base"
                />
              </div>
              <div className="min-w-0">
                <label htmlFor="oefening-lengte" className="block text-xs font-semibold text-muted mb-1">{t.trainingPlan.fieldLength}</label>
                <input
                  type="number" min={0} max={200} step={0.5} inputMode="decimal"
                  id="oefening-lengte"
                  value={lengteM ?? ''}
                  onChange={(e) => setLengteM(e.target.value ? parseFloat(e.target.value) : null)}
                  placeholder={t.trainingPlan.fieldLength}
                  className="w-full min-w-0 px-3 py-3 rounded-xl border border-[var(--border-soft)] focus:outline-none focus:border-warning focus:ring-2 focus:ring-warning/30 bg-surface text-ink placeholder:text-faint text-base"
                />
              </div>
            </div>
          </div>

          {/* Veldzone */}
          <div>
            <label className="block text-sm font-semibold text-muted mb-1.5">{t.trainingPlan.fieldZone}</label>
            <div className="grid grid-cols-3 gap-2">
              {(['links', 'midden', 'rechts'] as const).map((zone) => (
                <button
                  key={zone}
                  type="button"
                  aria-pressed={veldzone === zone}
                  onClick={() => setVeldzone(veldzone === zone ? null : zone)}
                  className={`min-h-11 py-2 px-2 rounded-lg text-sm font-semibold border-2 transition ${
                    veldzone === zone
                      ? 'bg-warning text-white border-warning'
                      : 'border-[var(--border-soft)] text-muted hover:border-warning/50'
                  }`}
                >
                  {t.trainingPlan.fieldZones[zone]}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 mt-2">
              {(['strafschopgebied_links', 'strafschopgebied_rechts'] as const).map((zone) => (
                <button
                  key={zone}
                  type="button"
                  aria-pressed={veldzone === zone}
                  onClick={() => setVeldzone(veldzone === zone ? null : zone)}
                  className={`min-h-11 py-2 px-2 rounded-lg text-xs font-semibold border-2 transition ${
                    veldzone === zone
                      ? 'bg-warning text-white border-warning'
                      : 'border-[var(--border-soft)] text-muted hover:border-warning/50'
                  }`}
                >
                  {t.trainingPlan.fieldZones[zone]}
                </button>
              ))}
            </div>
          </div>

        </EditorSection>

        {/* Tekening — achter een toggle zodat de sheet op mobiel kort blijft.
            Zie het commentaar bij handmatigDiagram voor de twee standen. */}
        <section className="rounded-xl border border-[var(--border-soft)] bg-surface">
          <div className="flex items-center justify-between gap-2 px-4">
            <button
              type="button"
              onClick={toggleDiagramEditor}
              aria-expanded={showDiagramEditor}
              className="min-w-0 flex-1 min-h-14 flex items-center gap-3 text-left py-3 rounded-xl text-ink"
            >
              <span className="flex-1 min-w-0">
                <span className="block font-semibold text-sm">{t.oefeningen.diagramToggle}</span>
                {!tekeningActief && <span className="block text-xs text-muted mt-0.5">{t.oefeningen.editorDiagramHint}</span>}
              </span>
              <ChevronIcon open={showDiagramEditor} className="w-5 h-5 shrink-0 text-muted" />
            </button>
            {tekeningActief && (
              <span
                data-testid="diagram-mode-badge"
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                  isHandmatig ? 'bg-panel-orange text-panel-orange-ink' : 'bg-surface-sunken text-muted'
                }`}
              >
                {isHandmatig ? t.oefeningen.diagramManualBadge : t.oefeningen.diagramAutoBadge}
              </span>
            )}
          </div>

          {/* Handmatige tekening loopt achter op de teams: altijd zichtbaar,
              ook als de sectie dicht is — anders slaat de trainer een
              verouderde tekening op zonder het te merken. */}
          {tekeningVerouderd && (
            <div role="status" className="mx-3 mb-3 rounded-xl border border-warning/30 bg-panel-orange p-3 space-y-2">
              <p className="text-sm text-panel-orange-ink">{t.oefeningen.diagramStale}</p>
              <div className="flex items-center gap-3 flex-wrap">
                <button
                  type="button"
                  onClick={handleDiagramRegenerate}
                  className="px-3 py-2 rounded-lg text-xs font-semibold text-white transition-opacity hover:opacity-90"
                  style={{ background: 'var(--color-accent-strong)' }}
                >
                  {t.oefeningen.diagramStaleAction}
                </button>
                <span className="text-[11px] text-panel-orange-ink">{t.oefeningen.diagramStaleWarning}</span>
              </div>
            </div>
          )}

          {/* Dichtgeklapt maar wél een tekening: kleine preview, zodat de
              trainer ziet wat er opgeslagen wordt. */}
          {!showDiagramEditor && effectiefDiagram && (
            <button type="button" onClick={toggleDiagramEditor} className="mx-3 mb-3 block rounded-lg" aria-label={t.oefeningen.diagramSection}>
              <DiagramView diagram={effectiefDiagram} sizePx={120} />
            </button>
          )}

          {showDiagramEditor && (
            <div className="border-t border-[var(--border-soft)] p-3">
              <label className="block text-sm font-semibold text-muted mb-1.5">{t.oefeningen.diagramSection}</label>
              <DiagramEditor
                value={effectiefDiagram}
                teams={diagramTeams}
                aantalNeutralen={aantalNeutralen}
                veldzone={veldzone}
                onChange={handleDiagramChange}
                autoSync={!isHandmatig}
                onRegenerate={handleDiagramRegenerate}
              />
            </div>
          )}
        </section>
      </div>

      <div className="sticky bottom-0 bg-surface border-t border-[var(--border-soft)] px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        {error && (
          <div role="alert" className="mb-3 rounded-xl bg-panel-red border border-panel-red-edge text-panel-red-ink text-sm px-4 py-3">
            {error}
          </div>
        )}
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 max-w-[48%] px-4 py-3 rounded-xl border border-[var(--border-soft)] font-semibold text-ink hover:bg-surface-sunken transition"
          >
            {t.trainingPlan.cancel}
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isPending || !naam.trim()}
            className={`flex-1 min-h-11 py-3 rounded-xl font-semibold transition ${isPending || !naam.trim() ? 'bg-surface-sunken text-muted cursor-not-allowed border border-[var(--border-soft)]' : 'btn-primary text-white'}`}
          >
            {isPending ? t.trainingPlan.saving : t.trainingPlan.save}
          </button>
        </div>
      </div>
    </BottomSheet>
  )
}
