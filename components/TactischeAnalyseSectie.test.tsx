import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { DictProvider } from '@/lib/i18n-context'
import { nl } from '@/messages/nl'
import { en } from '@/messages/en'
import { de } from '@/messages/de'
import { fr } from '@/messages/fr'
import { es } from '@/messages/es'
import TactischeAnalyseSectie from './TactischeAnalyseSectie'
import { TACTISCHE_VELDEN, type TactischeAnalyse, type TactischeVelden } from '@/lib/tactische-analyse'
import { saveTactischeAnalyse, leesTactischeAnalyse } from '@/app/actions/tactische-analyse'

vi.mock('@/app/actions/tactische-analyse', () => ({
  saveTactischeAnalyse: vi.fn(),
  leesTactischeAnalyse: vi.fn(),
}))
const save = vi.mocked(saveTactischeAnalyse)
const lees = vi.mocked(leesTactischeAnalyse)
const t = nl.tactischeAnalyse
const lege = Object.fromEntries(TACTISCHE_VELDEN.map(k => [k, null])) as TactischeVelden
const bestaand: TactischeAnalyse = { ...lege, aanvallen: 'Korte opbouw', revision_token: 'r1' }
const renderSectie = (props: Partial<React.ComponentProps<typeof TactischeAnalyseSectie>> = {}, dict = nl) =>
  render(<DictProvider dict={dict}><TactischeAnalyseSectie eventId="ev1" initial={null} canEdit wedstrijdDagBereikt bronFout={false} {...props} /></DictProvider>)
const veld = (k: keyof TactischeVelden) => screen.getByRole('textbox', { name: t.fields[k] })
const knop = () => screen.getByRole('button', { name: t.save })

beforeEach(() => {
  vi.resetAllMocks()
  save.mockResolvedValue({ ok: true, revision: 'r2' })
  lees.mockResolvedValue({ ok: true, analyse: bestaand })
})

describe('TactischeAnalyseSectie', () => {
  it('toont alle acht optionele velden, zonder nieuw leeg concept op te slaan', () => {
    renderSectie()
    expect(screen.getAllByRole('textbox')).toHaveLength(8)
    expect(knop()).toBeDisabled()
    fireEvent.change(veld('aanvallen'), { target: { value: '  ' } })
    expect(knop()).toBeDisabled()
    expect(save).not.toHaveBeenCalled()
  })
  it('slaat gedeeltelijke gegevens expliciet op en gebruikt nieuwe revisie', async () => {
    renderSectie()
    fireEvent.change(veld('leerpunten'), { target: { value: 'Meer breedte' } })
    expect(save).not.toHaveBeenCalled()
    fireEvent.click(knop())
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(t.saved))
    expect(save).toHaveBeenCalledWith('ev1', null, { ...lege, leerpunten: 'Meer breedte' })
    fireEvent.change(veld('aanvallen'), { target: { value: 'Kaatsen' } })
    fireEvent.click(knop())
    await waitFor(() => expect(save).toHaveBeenCalledWith('ev1', 'r2', { ...lege, leerpunten: 'Meer breedte', aanvallen: 'Kaatsen' }))
  })
  it('kan bestaande velden wissen met null', async () => {
    renderSectie({ initial: bestaand })
    fireEvent.change(veld('aanvallen'), { target: { value: '' } })
    fireEvent.click(knop())
    await waitFor(() => expect(save).toHaveBeenCalledWith('ev1', 'r1', lege))
  })
  it('begrenst 4000 Unicode-codepoints', () => {
    renderSectie()
    fireEvent.change(veld('verdedigen'), { target: { value: '⚽'.repeat(4001) } })
    expect(veld('verdedigen')).toHaveValue('⚽'.repeat(4000))
    fireEvent.change(veld('verdedigen'), { target: { value: '😀'.repeat(4001) } })
    expect(veld('verdedigen')).toHaveValue('😀'.repeat(4000))
  })
  it('houdt de invoer na een mislukte opslag en toont geen succes', async () => {
    save.mockResolvedValue({ ok: false, reason: 'failed' })
    renderSectie()
    fireEvent.change(veld('leerpunten'), { target: { value: 'Concept' } })
    fireEvent.click(knop())
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(t.saveError))
    expect(veld('leerpunten')).toHaveValue('Concept')
    expect(screen.getByRole('status')).not.toHaveTextContent(t.saved)
    expect(knop()).toBeEnabled()
  })
  it('blokkeert dubbelklikken terwijl opslag bezig is', async () => {
    let finish!: (value: Awaited<ReturnType<typeof saveTactischeAnalyse>>) => void
    save.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    renderSectie()
    fireEvent.change(veld('leerpunten'), { target: { value: 'Concept' } })
    const button = knop()
    fireEvent.click(button)
    fireEvent.click(button)
    expect(save).toHaveBeenCalledTimes(1)
    expect(button).toBeDisabled()
    finish({ ok: true, revision: 'r2' })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(t.saved))
  })
  it('houdt lokaal concept bij conflict, toont nieuwste apart, merge ongewijzigde velden en vereist expliciete tweede opslag', async () => {
    save.mockResolvedValueOnce({ ok: false, reason: 'conflict' })
    lees.mockResolvedValue({ ok: true, analyse: { ...bestaand, verdedigen: 'Nieuw van assistent', revision_token: 'r-new' } })
    renderSectie({ initial: bestaand })
    fireEvent.change(veld('aanvallen'), { target: { value: 'Mijn wijziging' } })
    fireEvent.click(knop())
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(t.conflict))
    expect(knop()).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: t.viewLatest }))
    await screen.findByText('Nieuw van assistent')
    expect(veld('aanvallen')).toHaveValue('Mijn wijziging')
    expect(veld('verdedigen')).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: t.keepDraft }))
    expect(save).toHaveBeenCalledTimes(1)
    expect(veld('aanvallen')).toHaveValue('Mijn wijziging')
    expect(veld('verdedigen')).toHaveValue('Nieuw van assistent')
    fireEvent.click(knop())
    await waitFor(() => expect(save).toHaveBeenLastCalledWith('ev1', 'r-new', { ...lege, aanvallen: 'Mijn wijziging', verdedigen: 'Nieuw van assistent' }))
  })
  it('beschermt een concept bij nieuwe serverprops', () => {
    const {rerender} = renderSectie({ initial: bestaand })
    fireEvent.change(veld('aanvallen'), { target: { value: 'Ongeslagen concept' } })
    rerender(<DictProvider dict={nl}><TactischeAnalyseSectie eventId="ev1" initial={{ ...bestaand, aanvallen: 'Versie assistent', revision_token: 'r-new' }} canEdit wedstrijdDagBereikt bronFout={false} /></DictProvider>)
    expect(veld('aanvallen')).toHaveValue('Ongeslagen concept')
  })
  it('neemt nieuwste versie alleen op expliciete keuze over', async () => {
    save.mockResolvedValueOnce({ ok: false, reason: 'conflict' })
    renderSectie()
    fireEvent.change(veld('aanvallen'), { target: { value: 'Concept' } })
    fireEvent.click(knop())
    await screen.findByRole('button', { name: t.viewLatest })
    fireEvent.click(screen.getByRole('button', { name: t.viewLatest }))
    await screen.findByText('Korte opbouw')
    fireEvent.click(screen.getByRole('button', { name: t.useLatest }))
    expect(veld('aanvallen')).toHaveValue('Korte opbouw')
    expect(knop()).toBeDisabled()
  })
  it('toont oudere analyse ook als wedstrijd naar de toekomst wordt verplaatst', () => {
    renderSectie({ wedstrijdDagBereikt: false, initial: bestaand })
    expect(screen.getByText('Korte opbouw')).toBeInTheDocument()
    expect(screen.getByText(t.future)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.save })).not.toBeInTheDocument()
  })
  it('toont alleen opgeslagen informatie zonder wedstrijdrecht', () => {
    renderSectie({ canEdit: false, initial: bestaand })
    expect(screen.getByText(t.readOnly)).toBeInTheDocument()
    expect(screen.getByText('Korte opbouw')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })
  it('kan mislukte leesactie opnieuw proberen', async () => {
    renderSectie({ bronFout: true })
    expect(screen.getByRole('alert')).toHaveTextContent(t.loadError)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: t.retry }))
    await waitFor(() => expect(veld('aanvallen')).toHaveValue('Korte opbouw'))
  })
  it.each([nl, en, de, fr, es])('toont acht labels voor $locale', dict => {
    renderSectie({}, dict)
    const region = screen.getByRole('region', { name: dict.tactischeAnalyse.title })
    for (const k of TACTISCHE_VELDEN) expect(within(region).getByRole('textbox', { name: dict.tactischeAnalyse.fields[k] })).toBeInTheDocument()
  })
})
