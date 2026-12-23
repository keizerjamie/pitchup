import { beforeEach,describe,it,expect,vi } from 'vitest'
import { saveTactischeAnalyse, leesTactischeAnalyse } from './tactische-analyse'
import { TACTISCHE_VELDEN,type TactischeVelden } from '@/lib/tactische-analyse'
const m=vi.hoisted(()=>({ctx:vi.fn(), canEdit:vi.fn(), createClient:vi.fn(), revalidate:vi.fn(), rpc:vi.fn(), from:vi.fn()}))
vi.mock('@/lib/team-context',()=>({requireTeamContext:m.ctx,canEdit:m.canEdit}))
vi.mock('@/lib/supabase/server',()=>({createClient:m.createClient}))
vi.mock('next/cache',()=>({revalidatePath:m.revalidate}))
const TEAM='11111111-1111-4111-8111-111111111111', EVENT='22222222-2222-4222-8222-222222222222', REV='33333333-3333-4333-8333-333333333333'
const leeg=()=>Object.fromEntries(TACTISCHE_VELDEN.map(k=>[k,null])) as TactischeVelden
beforeEach(()=>{
  vi.resetAllMocks()
  m.ctx.mockResolvedValue({teamId:TEAM})
  m.canEdit.mockReturnValue(true)
  m.createClient.mockResolvedValue({rpc:m.rpc,from:m.from})
  m.rpc.mockResolvedValue({data:{ok:true,revision:REV},error:null})
})
describe('tactische analyse server action',()=>{
  it('opslag gebruikt eigen team en ververst alleen de analysepagina',async()=>{
    expect(await saveTactischeAnalyse(EVENT,null,{...leeg(),aanvallen:'Bal'})).toEqual({ok:true,revision:REV})
    expect(m.rpc).toHaveBeenCalledWith('save_wedstrijd_tactische_analyse',{p_team_id:TEAM,p_event_id:EVENT,p_expected_revision:null,...Object.fromEntries(TACTISCHE_VELDEN.map(k=>['p_'+k,k==='aanvallen'?'Bal':null]))})
    expect(m.revalidate).toHaveBeenCalledWith('/events/'+EVENT+'/analysis')
  })
  it('lege nieuwe, kapotte IDs en onvolledige invoer schrijven niets', async()=>{
    expect(await saveTactischeAnalyse(EVENT,null,leeg())).toEqual({ok:false,reason:'invalid'})
    expect(await saveTactischeAnalyse('niet-uuid',REV,leeg())).toEqual({ok:false,reason:'invalid'})
    expect(await saveTactischeAnalyse(EVENT,'kapot',leeg())).toEqual({ok:false,reason:'invalid'})
    expect(await saveTactischeAnalyse(EVENT,REV,{} as TactischeVelden)).toEqual({ok:false,reason:'invalid'})
    expect(m.rpc).not.toHaveBeenCalled()
  })
  it('bestaande tekst mag geheel gewist',async()=>{
    expect(await saveTactischeAnalyse(EVENT,REV,leeg())).toEqual({ok:true,revision:REV})
    expect(m.rpc).toHaveBeenCalledWith('save_wedstrijd_tactische_analyse',expect.objectContaining({p_expected_revision:REV,p_aanvallen:null}))
  })
  it('weigert zonder sessie of wedstrijdrecht',async()=>{
    m.canEdit.mockReturnValue(false)
    expect(await saveTactischeAnalyse(EVENT,REV,leeg())).toEqual({ok:false,reason:'forbidden'})
    m.ctx.mockRejectedValue(new Error('Geen team'))
    expect(await saveTactischeAnalyse(EVENT,REV,leeg())).toEqual({ok:false,reason:'forbidden'})
    expect(m.rpc).not.toHaveBeenCalled()
  })
  it.each(['conflict','future','forbidden','invalid'] as const)('geeft %s terug zonder te verversen',async(reason)=>{
    m.rpc.mockResolvedValue({data:{ok:false,reason},error:null})
    expect(await saveTactischeAnalyse(EVENT,REV,leeg())).toEqual({ok:false,reason})
    expect(m.revalidate).not.toHaveBeenCalled()
  })
  it('ruwe fouten worden niet geretourneerd',async()=>{
    m.rpc.mockResolvedValue({data:null,error:{message:'geheime gegevens'}})
    expect(await saveTactischeAnalyse(EVENT,REV,leeg())).toEqual({ok:false,reason:'failed'})
    expect(m.revalidate).not.toHaveBeenCalled()
  })
})
function chain(data:unknown,error:unknown=null) {
  const c={select:vi.fn(),eq:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data,error})}
  c.select.mockReturnValue(c);c.eq.mockReturnValue(c)
  return c
}
describe('nieuwste versie lezen',()=>{
  it('teamleden met alleen leesrecht krijgen hun eigen analyse',async()=>{
    m.canEdit.mockReturnValue(false)
    const event=chain({id:EVENT,type:'match'}), analyse=chain({...leeg(),revision_token:REV})
    m.from.mockReturnValueOnce(event).mockReturnValueOnce(analyse)
    expect(await leesTactischeAnalyse(EVENT)).toEqual({ok:true,analyse:{...leeg(),revision_token:REV}})
    expect(event.eq).toHaveBeenCalledWith('team_id',TEAM)
    expect(analyse.eq).toHaveBeenCalledWith('team_id',TEAM)
    expect(analyse.eq).toHaveBeenCalledWith('event_id',EVENT)
  })
  it('verkeerd event wordt niet onthuld of opgezocht in analysetabel',async()=>{
    m.from.mockReturnValue(chain({id:EVENT,type:'training'}))
    expect(await leesTactischeAnalyse(EVENT)).toEqual({ok:false,reason:'forbidden'})
    expect(m.from).toHaveBeenCalledTimes(1)
  })
  it('onderscheidt geen rij en leesfout',async()=>{
    m.from.mockReturnValueOnce(chain({id:EVENT,type:'match'})).mockReturnValueOnce(chain(null))
    expect(await leesTactischeAnalyse(EVENT)).toEqual({ok:true,analyse:null})
    m.from.mockReturnValueOnce(chain({id:EVENT,type:'match'})).mockReturnValueOnce(chain(null,{code:'42P01'}))
    expect(await leesTactischeAnalyse(EVENT)).toEqual({ok:false,reason:'failed'})
  })
})
