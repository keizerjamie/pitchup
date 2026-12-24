'use client'

import { useId, useRef, useState } from 'react'
import Button from '@/components/ui/Button'
import { useDict } from '@/lib/i18n-context'
import { leesTactischeAnalyse, saveTactischeAnalyse } from '@/app/actions/tactische-analyse'
import { MAX_TACTISCHE_LENGTE, TACTISCHE_VELDEN, normaliseerTactischeVelden, type TactischeAnalyse, type TactischeVelden, type TactischVeld } from '@/lib/tactische-analyse'

type Invoer = Record<TactischVeld, string>
const groepen = [
  { label: 'ownTeam', velden: TACTISCHE_VELDEN.slice(0, 4) },
  { label: 'opponent', velden: TACTISCHE_VELDEN.slice(4, 7) },
  { label: 'learning', velden: TACTISCHE_VELDEN.slice(7) },
] as const
const melding = 'bg-panel-red border border-panel-red-edge text-panel-red-ink text-xs px-4 py-2.5 rounded-xl'
const invoerVan = (analyse: TactischeVelden | null): Invoer =>
  Object.fromEntries(TACTISCHE_VELDEN.map(k => [k, analyse?.[k] ?? ''])) as Invoer

export default function TactischeAnalyseSectie({ eventId, initial, canEdit, wedstrijdDagBereikt, bronFout }: {
  eventId: string
  initial: TactischeAnalyse | null
  canEdit: boolean
  wedstrijdDagBereikt: boolean
  bronFout: boolean
}) {
  const t = useDict().tactischeAnalyse
  const heading = useId()
  const [basis, setBasis] = useState(initial)
  const [draft, setDraft] = useState(() => invoerVan(initial))
  const [gelezen, setGelezen] = useState(!bronFout)
  const [busy, setBusy] = useState(false)
  const bezig = useRef(false)
  const [fout, setFout] = useState(false)
  const [klaar, setKlaar] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [nieuwste, setNieuwste] = useState<TactischeAnalyse | null | undefined>(undefined)
  const [vorigeInitial, setVorigeInitial] = useState(initial)
  const dirty = TACTISCHE_VELDEN.some(k => draft[k] !== (basis?.[k] ?? ''))

  // Een achtergrond-refresh mag een onopgeslagen concept niet overschrijven.
  const revisie = initial?.revision_token ?? null
  if (revisie !== (vorigeInitial?.revision_token ?? null)) {
    setVorigeInitial(initial)
    if (!dirty && !conflict && !busy && !bronFout) {
      setBasis(initial)
      setDraft(invoerVan(initial))
    }
  }

  const genormaliseerd = normaliseerTactischeVelden(draft)
  const magBewerken = canEdit && wedstrijdDagBereikt && gelezen
  const magOpslaan = magBewerken && !conflict && !busy && !!genormaliseerd && dirty &&
    (basis !== null || TACTISCHE_VELDEN.some(k => genormaliseerd[k] !== null))

  async function laad(voorConflict: boolean) {
    if (bezig.current) return
    bezig.current = true
    setBusy(true)
    setFout(false)
    try {
      const antwoord = await leesTactischeAnalyse(eventId)
      if (!antwoord.ok) { setFout(true); return }
      if (voorConflict) {
        setNieuwste(antwoord.analyse)
      } else {
        setBasis(antwoord.analyse)
        setDraft(invoerVan(antwoord.analyse))
        setGelezen(true)
      }
    } catch { setFout(true) }
    finally { bezig.current = false; setBusy(false) }
  }

  async function opslaan() {
    if (!magOpslaan || !genormaliseerd || bezig.current) return
    bezig.current = true
    setBusy(true)
    setFout(false)
    setKlaar(false)
    try {
      const antwoord = await saveTactischeAnalyse(eventId, basis?.revision_token ?? null, genormaliseerd)
      if (!antwoord.ok) {
        if (antwoord.reason === 'conflict') { setConflict(true); setNieuwste(undefined) }
        else setFout(true)
        return
      }
      setBasis({ ...genormaliseerd, revision_token: antwoord.revision })
      setDraft(invoerVan(genormaliseerd))
      setKlaar(true)
    } catch { setFout(true) }
    finally { bezig.current = false; setBusy(false) }
  }

  function kiesNieuwste(behoudConcept: boolean) {
    if (nieuwste === undefined || busy) return
    setBasis(nieuwste)
    if (!behoudConcept) setDraft(invoerVan(nieuwste))
    else {
      const origineel = invoerVan(basis)
      const actueel = invoerVan(nieuwste)
      setDraft(d => Object.fromEntries(TACTISCHE_VELDEN.map(k => [k, d[k] === origineel[k] ? actueel[k] : d[k]])) as Invoer)
    }
    setConflict(false)
    setNieuwste(undefined)
    setKlaar(false)
    setFout(false)
  }

  function overzicht(analyse: TactischeVelden | null) {
    if (!analyse || TACTISCHE_VELDEN.every(k => !analyse[k])) return <p className="text-sm text-faint">{t.empty}</p>
    return <dl className="space-y-3">{TACTISCHE_VELDEN.filter(k => analyse[k]).map(k => (
      <div key={k}><dt className="text-[13.5px] font-bold text-ink">{t.fields[k]}</dt>
        <dd className="text-sm text-muted whitespace-pre-wrap break-words">{analyse[k]}</dd></div>
    ))}</dl>
  }

  return (
    <section className="flex flex-col gap-3 min-w-0" aria-labelledby={heading}>
      <div>
        <h2 id={heading} className="font-display text-xl font-bold text-ink">{t.title}</h2>
        <p className="text-sm text-muted leading-relaxed">{t.description}</p>
      </div>
      <div className="surface-card p-4 sm:p-5 flex flex-col gap-5 min-w-0">
        {!gelezen ? <>
          <p role="alert" className={melding}>{t.loadError}</p>
          <div><Button variant="secondary" loading={busy} onClick={() => laad(false)}>{t.retry}</Button></div>
        </> : !magBewerken ? <>
          <p className="text-sm text-faint">{wedstrijdDagBereikt ? t.readOnly : t.future}</p>
          {overzicht(basis)}
        </> : <>
          {!dirty && TACTISCHE_VELDEN.every(k => !basis?.[k]) && <p className="text-sm text-faint">{t.empty}</p>}
          {groepen.map(groep => (
            <fieldset key={groep.label} className="min-w-0 flex flex-col gap-4 border-t border-border-soft pt-2">
              <legend className="font-display font-bold text-base text-ink pr-3 mb-2">{t[groep.label]}</legend>
              {groep.velden.map(k => {
                const lengte = Array.from(draft[k]).length
                const id = `${heading}-${k}`
                return <div key={k} className="flex flex-col gap-1">
                  <label htmlFor={id} className="text-sm font-semibold text-ink leading-snug">{t.fields[k]}</label>
                  <textarea id={id} rows={3} value={draft[k]} disabled={busy}
                    aria-describedby={`${id}-count`}
                    onChange={ev => {
                      const waarde = Array.from(ev.target.value).slice(0, MAX_TACTISCHE_LENGTE).join('')
                      setDraft(d => ({ ...d, [k]: waarde }))
                      setKlaar(false)
                      setFout(false)
                    }}
                    className="w-full min-w-0 px-3.5 py-3 rounded-lg border border-[var(--border-soft)] bg-surface-sunken focus:outline-none focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/30 text-ink resize-y text-sm disabled:opacity-70"
                  />
                  <span id={`${id}-count`} className="text-right text-[11.5px] text-faint tabular-nums">{lengte} / {MAX_TACTISCHE_LENGTE}</span>
                </div>
              })}
            </fieldset>
          ))}
          {!genormaliseerd && <p role="alert" className={melding}>{t.invalid}</p>}
          {fout && <p role="alert" className={melding}>{t.saveError}</p>}
          {conflict && <div className="border border-[var(--border-soft)] rounded-xl p-3 flex flex-col gap-3">
            <p role="alert" className={melding}>{t.conflict}</p>
            <div><Button variant="secondary" loading={busy} onClick={() => laad(true)}>{t.viewLatest}</Button></div>
            {nieuwste !== undefined && <>
              <h3 className="text-sm font-bold text-ink">{t.latest}</h3>
              {overzicht(nieuwste)}
              <div className="flex flex-col sm:flex-row flex-wrap gap-2">
                <Button variant="secondary" disabled={busy} onClick={() => kiesNieuwste(false)}>{t.useLatest}</Button>
                <Button variant="secondary" disabled={busy} onClick={() => kiesNieuwste(true)}>{t.keepDraft}</Button>
              </div>
              <p className="text-xs text-muted">{t.conflictHint}</p>
            </>}
          </div>}
          <div className="flex items-center flex-wrap gap-3">
            <Button className="w-full sm:w-auto" variant="match" loading={busy} disabled={!magOpslaan} onClick={opslaan}>{busy ? t.loading : t.save}</Button>
            <span role="status" className="text-[12.5px] font-bold text-brand-accent">{klaar ? t.saved : null}</span>
          </div>
        </>}
      </div>
    </section>
  )
}
