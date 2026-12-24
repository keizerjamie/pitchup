'use client'

import { useState, useMemo, type ReactNode } from 'react'
import Link from 'next/link'
import { Player, POSITION_GROUPS } from '@/lib/types'
import { useDict } from '@/lib/i18n-context'
import { avatarBg, initialsOf } from '@/lib/avatar'
import { LinkButton } from '@/components/ui/Button'
import PageHeader from '@/components/ui/PageHeader'

interface Props {
  active: Player[]
  inactive: Player[]
  canEdit: boolean
  /** Weergaveschakelaar (lijst/aanwezigheid), onder de kop getoond. */
  schakelaar?: ReactNode
}

export default function PlayerList({ active, inactive, canEdit, schakelaar }: Props) {
  const t = useDict()
  const [query, setQuery] = useState('')

  const q = query.trim().toLowerCase()
  const filteredActive = useMemo(
    () => (q ? active.filter((p) => p.name.toLowerCase().includes(q)) : active),
    [active, q],
  )
  const filteredInactive = useMemo(
    () => (q ? inactive.filter((p) => p.name.toLowerCase().includes(q)) : inactive),
    [inactive, q],
  )

  const hasAny = active.length > 0 || inactive.length > 0

  function PlayerRow({ player, dimmed }: { player: Player; dimmed?: boolean }) {
    return (
      <Link
        href={`/players/${player.id}`}
        className={`w-full flex items-center gap-2.5 px-3.5 py-3 text-left transition-colors hover:bg-surface-sunken ${dimmed ? 'bg-surface-sunken' : ''}`}
      >
        <div
          className="w-10 h-10 rounded-xl flex items-center justify-center text-white text-[13px] font-bold font-display flex-shrink-0"
          style={{ background: dimmed ? 'var(--neutral-solid)' : avatarBg(player.name) }}
          aria-hidden="true"
        >
          {initialsOf(player.name)}
        </div>
        <div className="flex-1 min-w-0 flex flex-col leading-tight">
          {/* Designronde 3: labels onder de naam, naast de positie — naast de
              naam kapten ze op mobiel de naam af ("Dani…"). */}
          <span className="text-[15px] font-semibold text-ink break-words">{player.name}</span>
          <span className="flex flex-wrap items-center gap-1.5 min-w-0 mt-0.5">
            <span className="text-[12px] font-semibold text-faint truncate">
              {t.players.positions[player.position] ?? player.position}
            </span>
            {player.injured && (
              <span
                className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full flex items-center gap-1 flex-shrink-0"
                style={{ background: 'rgba(239,68,68,0.14)', color: 'var(--chip-red-fg)' }}
                title={t.players.injuredBadge}
              >
                <span className="ms text-[13px]" aria-hidden="true">healing</span>
                {t.players.injuredBadge}
              </span>
            )}
            {player.type === 'guest' && (
              <span
                className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full flex items-center gap-1 flex-shrink-0"
                style={{ background: 'rgba(245,158,11,0.14)', color: 'var(--chip-amber-fg)' }}
                title={t.players.guestBadge}
              >
                <span className="ms text-[13px]" aria-hidden="true">person_add</span>
                {t.players.guestBadge}
              </span>
            )}
          </span>
        </div>
        {player.rating != null && (
          <span className="text-[11.5px] font-extrabold text-brand-accent px-2 py-0.5 rounded-full flex-shrink-0"
            style={{ background: 'color-mix(in srgb, var(--brand-accent) 14%, transparent)' }}
            title={t.players.rating}
            aria-label={`${t.players.rating}: ${player.rating}`}>
            {player.rating}
          </span>
        )}
        <span className="w-7 text-center font-display text-[15px] font-bold text-muted flex-shrink-0">
          {player.jersey_number ?? '–'}
        </span>
        <span className="ms text-[20px] text-faint flex-shrink-0">chevron_right</span>
      </Link>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header — titel, dan de weergaveschakelaar, dan zoeken + toevoegen
          (designronde 3: de schakelaar stond eerder bóven de titel). */}
      <PageHeader
        title={t.players.title}
        subtitle={<>{active.length} {t.players.activeCount}{inactive.length > 0 && ` · ${inactive.length} ${t.players.inactiveCount}`}</>}
        actions={canEdit ? (
          // Mobiel neemt de contextuele FAB deze actie over (designronde 3).
          <LinkButton href="/players/new" icon="person_add" aria-label={t.players.add} className="max-md:hidden">
            {t.players.add}
          </LinkButton>
        ) : undefined}
      />
      {schakelaar}
      <div className="relative w-full sm:max-w-xs">
        <span className="ms text-[19px] text-faint absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none">search</span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.players.searchPlaceholder}
          className="h-11 w-full rounded-xl bg-surface text-ink text-[13.5px] font-semibold pl-10 pr-4 placeholder:text-faint placeholder:font-semibold focus:outline-none focus:ring-2 focus:ring-brand-accent/40"
          style={{ border: '1px solid var(--border-soft)' }}
        />
      </div>

      {!hasAny ? (
        <div className="surface-card p-10 text-center flex flex-col items-center gap-3">
          <span className="ms text-[40px] text-faint">groups</span>
          <p className="text-ink font-bold">{t.players.noPlayers}</p>
          <p className="text-faint text-sm">{t.players.noPlayersHint}</p>
          {canEdit && (
            <LinkButton href="/players/new" icon="person_add" className="mt-1">{t.players.add}</LinkButton>
          )}
        </div>
      ) : (
        <>
          {/* Active players grouped by position */}
          {POSITION_GROUPS.map((group) => {
            const groupPlayers = filteredActive.filter((p) => group.positions.includes(p.position))
            if (groupPlayers.length === 0) return null
            return (
              <div key={group.label} className="flex flex-col gap-2.5">
                <div className="flex items-center gap-2 px-1">
                  <span className="text-[11.5px] font-extrabold uppercase tracking-wider text-faint">
                    {t.players.groups[group.label] ?? group.label}
                  </span>
                  <span className="text-xs font-bold text-faint">{groupPlayers.length}</span>
                </div>
                <div className="surface-card overflow-hidden">
                  {groupPlayers.map((player, i) => (
                    <div key={player.id} style={i > 0 ? { borderTop: '1px solid var(--border-soft)' } : undefined}>
                      <PlayerRow player={player} />
                    </div>
                  ))}
                </div>
              </div>
            )
          })}

          {/* Inactive players */}
          {filteredInactive.length > 0 && (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center gap-2 px-1">
                <span className="text-[11.5px] font-extrabold uppercase tracking-wider text-faint">{t.players.inactiveLabel}</span>
                <span className="text-xs font-bold text-faint">{filteredInactive.length}</span>
              </div>
              <div className="surface-card overflow-hidden">
                {filteredInactive.map((player, i) => (
                  <div key={player.id} style={i > 0 ? { borderTop: '1px solid var(--border-soft)' } : undefined}>
                    <PlayerRow player={player} dimmed />
                  </div>
                ))}
              </div>
            </div>
          )}

          {q && filteredActive.length === 0 && filteredInactive.length === 0 && (
            <p className="text-center text-faint text-sm py-6">{t.players.noPlayers}</p>
          )}
        </>
      )}
    </div>
  )
}
