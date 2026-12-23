import type { TactischeAnalyse, TactischeVelden } from './types'
export type { TactischeAnalyse, TactischeVelden } from './types'
export const TACTISCHE_VELDEN = ['aanvallen', 'verdedigen', 'omschakelen_av', 'omschakelen_va', 'tegenstander_formatie', 'tegenstander_sterk', 'tegenstander_zwak', 'leerpunten'] as const
export type TactischVeld = typeof TACTISCHE_VELDEN[number]
export const MAX_TACTISCHE_LENGTE = 4000
export const TACTISCHE_ANALYSE_SELECT = 'aanvallen, verdedigen, omschakelen_av, omschakelen_va, tegenstander_formatie, tegenstander_sterk, tegenstander_zwak, leerpunten, revision_token'
export type OpslagResultaat = {ok:true;revision:string} | {ok:false;reason:'conflict'|'invalid'|'future'|'forbidden'|'failed'}
export type LeesResultaat = {ok:true;analyse:TactischeAnalyse|null} | {ok:false;reason:'invalid'|'forbidden'|'failed'}
export function normaliseerTactischeVelden(input: unknown): TactischeVelden | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const obj = input as Record<string, unknown>
  if (Object.keys(obj).length !== TACTISCHE_VELDEN.length || !TACTISCHE_VELDEN.every(k => Object.hasOwn(obj,k))) return null
  const result = {} as TactischeVelden
  for (const k of TACTISCHE_VELDEN) {
    const value = obj[k]
    if (value !== null && (typeof value !== 'string' || Array.from(value).length > MAX_TACTISCHE_LENGTE || value.includes('\0') || /[\uD800-\uDFFF]/u.test(value))) return null
    result[k] = typeof value === 'string' && value.trim() !== '' ? value : null
  }
  return result
}
