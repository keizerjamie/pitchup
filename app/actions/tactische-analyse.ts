'use server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { isUuid } from '@/lib/authz'
import { logError } from '@/lib/errors'
import { canEdit, requireTeamContext } from '@/lib/team-context'
import { TACTISCHE_ANALYSE_SELECT, TACTISCHE_VELDEN, normaliseerTactischeVelden, type TactischeVelden, type TactischeAnalyse, type OpslagResultaat, type LeesResultaat } from '@/lib/tactische-analyse'

export async function saveTactischeAnalyse(eventId: string, expectedRevision: string | null, velden: TactischeVelden): Promise<OpslagResultaat> {
  const invoer = normaliseerTactischeVelden(velden)
  if (!isUuid(eventId) || (expectedRevision !== null && !isUuid(expectedRevision)) || !invoer || (expectedRevision === null && TACTISCHE_VELDEN.every(k => invoer[k] === null))) return {ok:false,reason:'invalid'}
  const ctx = await requireTeamContext().catch(() => null)
  if (!ctx || !canEdit(ctx, 'wedstrijd')) return {ok:false,reason:'forbidden'}
  try {
    const supabase = await createClient()
    const { data, error } = await supabase.rpc('save_wedstrijd_tactische_analyse', {
      p_team_id: ctx.teamId, p_event_id: eventId, p_expected_revision: expectedRevision,
      ...Object.fromEntries(TACTISCHE_VELDEN.map(k => [`p_${k}`,invoer[k]])),
    })
    if (error) { logError('tactischeAnalyse.save', error); return {ok:false,reason:'failed'} }
    if (data?.ok === true && isUuid(data.revision)) {
      revalidatePath(`/events/${eventId}/analysis`)
      return {ok:true,revision:data.revision}
    }
    if (data?.ok === false && ['conflict','invalid','future','forbidden'].includes(data.reason)) return {ok:false,reason:data.reason}
    return {ok:false,reason:'failed'}
  } catch (error) {
    logError('tactischeAnalyse.save',error)
    return {ok:false,reason:'failed'}
  }
}
export async function leesTactischeAnalyse(eventId: string): Promise<LeesResultaat> {
  if (!isUuid(eventId)) return {ok:false,reason:'invalid'}
  const ctx = await requireTeamContext().catch(() => null)
  if (!ctx) return {ok:false,reason:'forbidden'}
  try {
    const supabase = await createClient()
    const {data:event,error:eventError} = await supabase.from('events').select('id,type').eq('id', eventId).eq('team_id',ctx.teamId).maybeSingle()
    if (eventError) {logError('tactischeAnalyse.event',eventError);return {ok:false,reason:'failed'}}
    if (!event || event.type !== 'match') return {ok:false,reason:'forbidden'}
    const {data,error} = await supabase.from('wedstrijd_tactische_analyses').select(TACTISCHE_ANALYSE_SELECT).eq('team_id',ctx.teamId).eq('event_id',eventId).maybeSingle()
    if (error) {logError('tactischeAnalyse.read',error);return {ok:false,reason:'failed'}}
    return {ok:true,analyse:data as TactischeAnalyse|null}
  } catch(error) {
    logError('tactischeAnalyse.read',error)
    return {ok:false,reason:'failed'}
  }
}
