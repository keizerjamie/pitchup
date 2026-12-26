import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { DictProvider } from '@/lib/i18n-context'
import { nl } from '@/messages/nl'
import type { Player } from '@/lib/types'
import PlayerList from '@/components/PlayerList'

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    id: 'p1',
    name: 'Piet Peters',
    position: 'Spits',
    secondary_positions: [],
    jersey_number: 9,
    active: true,
    injured: false,
    type: 'regular',
    rating: null,
    created_at: '2024-01-01T00:00:00Z',
    ...overrides,
  }
}

function renderList(active: Player[], inactive: Player[] = [], canEdit = true) {
  return render(
    <DictProvider dict={nl}>
      <PlayerList active={active} inactive={inactive} canEdit={canEdit} />
    </DictProvider>,
  )
}

describe('Gast-badge', () => {
  it('toont geen Gast-badge bij een reguliere speler', () => {
    renderList([makePlayer({ type: 'regular' })])
    expect(screen.queryByText(nl.players.guestBadge)).not.toBeInTheDocument()
  })

  it('toont de Gast-badge bij een gastspeler', () => {
    renderList([makePlayer({ type: 'guest' })])
    expect(screen.getByText(nl.players.guestBadge)).toBeInTheDocument()
  })

  it('toont BEIDE badges (Gast + Geblesseerd) als een gast ook geblesseerd is', () => {
    renderList([makePlayer({ type: 'guest', injured: true })])
    expect(screen.getByText(nl.players.guestBadge)).toBeInTheDocument()
    expect(screen.getByText(nl.players.injuredBadge, { selector: 'span' })).toBeInTheDocument()
  })

  it('een inactieve gast staat gedimd in de inactief-sectie mét de Gast-badge', () => {
    renderList([], [makePlayer({ id: 'p2', name: 'Oud Gediende', type: 'guest', active: false })])
    expect(screen.getByText(nl.players.inactiveLabel, { selector: 'span' })).toBeInTheDocument()
    const row = screen.getByText('Oud Gediende').closest('a') as HTMLElement
    expect(within(row).getByText(nl.players.guestBadge)).toBeInTheDocument()
    expect(row.className).toContain('bg-surface-sunken')
  })
})

describe('Navigatie naar het profiel (AC1)', () => {
  it('elke rij is een link naar /players/<id>', () => {
    renderList([makePlayer({ id: 'p1', name: 'Piet Peters' })])
    const row = screen.getByText('Piet Peters').closest('a') as HTMLAnchorElement
    expect(row).toHaveAttribute('href', '/players/p1')
  })

  it('regressie: er verschijnt geen bottom-sheet meer na een tik op een rij', () => {
    renderList([makePlayer({ id: 'p1', name: 'Piet Peters' })])
    // Er is geen sheet-actie meer in de DOM — de rij is nu een gewone link,
    // geen knop die een menu opent.
    expect(screen.queryByText(nl.players.reportInjury)).not.toBeInTheDocument()
    expect(screen.queryByText(nl.players.signOff)).not.toBeInTheDocument()
  })
})

describe('canEdit (assistent-trainers fase 2, brief §4.5)', () => {
  it('canEdit=false verbergt "Speler toevoegen", zowel met als zonder spelers', () => {
    renderList([makePlayer()], [], false)
    expect(screen.queryByLabelText(nl.players.add)).not.toBeInTheDocument()

    renderList([], [], false)
    expect(screen.queryByText(nl.players.add)).not.toBeInTheDocument()
  })

  it('canEdit=true toont "Speler toevoegen"', () => {
    renderList([makePlayer()], [], true)
    expect(screen.getByLabelText(nl.players.add)).toBeInTheDocument()
  })
})
