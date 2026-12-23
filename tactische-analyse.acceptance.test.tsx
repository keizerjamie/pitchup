// Acceptatie: echte analysepagina + echte UI + echte server-actions.
// Alleen de Next/session- en databasegrens is gemockt; SQL/RLS is niet uitgevoerd.
// De fictieve RPC simuleert persistente opslag en compare-and-swap; dit bewijst
// koppeling tussen UI en API, niet dat Postgres de wedstrijdrechten afdwingt.
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { DictProvider } from '@/lib/i18n-context'
import { ToastProvider } from '@/components/ui/Toast'
import { nl } from '@/messages/nl'
import { de } from '@/messages/de'
import { en } from '@/messages/en'
import { es } from '@/messages/es'
import { fr } from '@/messages/fr'
import type { Dict } from '@/messages/nl'
import AnalysisPage from '@/app/events/[id]/analysis/page'
import { saveTactischeAnalyse } from '@/app/actions/tactische-analyse'
import { readFileSync } from 'node:fs'

const TEAM='11111111-1111-4111-8111-111111111111', OTHER='22222222-2222-4222-8222-222222222222'
const EVENT='33333333-3333-4333-8333-333333333333', FOREIGN='44444444-4444-4444-8444-444444444444'
const TRAIN='55555555-5555-4555-8555-555555555555'
const FIELDS=['aanvallen','verdedigen','omschakelen_av','omschakelen_va','tegenstander_formatie','tegenstander_sterk','tegenstander_zwak','leerpunten'] as const
const t=nl.tactischeAnalyse
const state=vi.hoisted(()=>({team:'',editable:true,dict:null as unknown,client:null as unknown}))
vi.mock('@/lib/team-context',()=>({
  requireTeamContext:async()=>({teamId:state.team}),
  requireTeamContextOrLogin:async()=>({teamId:state.team}),
  canEdit:()=>state.editable,
}))
vi.mock('@/lib/i18n',()=>({getDict:async()=>state.dict}))
vi.mock('@/lib/supabase/server',()=>({createClient:async()=>state.client}))
vi.mock('next/cache',()=>({revalidatePath:vi.fn()}))
vi.mock('next/navigation',()=>({
  notFound:()=>{throw new Error('notFound')},
  useRouter:()=>({push:vi.fn(),replace:vi.fn(),back:vi.fn(),refresh:vi.fn(),prefetch:vi.fn()}),
  usePathname:()=>'/events/example/analysis',useSearchParams:()=>new URLSearchParams(),
}))
type Row=Record<string,unknown>
let rows: Record<string,Row[]>, calls: Row[], reads: {table:string;filters:Row}[], failure:boolean, readFailure:boolean, n:number
const blank=()=>Object.fromEntries(FIELDS.map(k=>[k,null]))
function makeClient(){
  return {
    from(table:string){
      const filters:Row={}
      const run=()=>{
        reads.push({table,filters:{...filters}})
        if(readFailure && table==='wedstrijd_tactische_analyses')return {data:null,error:{code:'42P01'}}
        return {data:(rows[table]??[]).filter(r=>Object.entries(filters).every(([k,v])=>r[k]===v)).map(r=>({...r})),error:null}
      }
      const q={
        select:()=>q, eq:(k:string,v:unknown)=>{filters[k]=v;return q},
        in:()=>q, order:()=>q, limit:()=>q,
        single:()=>{const r=run();return Promise.resolve({data:r.data?.[0]??null,error:r.error})},
        maybeSingle:()=>q.single(),
        then:(resolve:(r:ReturnType<typeof run>)=>unknown)=>Promise.resolve(run()).then(resolve),
      }
      return q
    },
    rpc(name:string,args:Row){
      calls.push({name,...args})
      if(failure)return Promise.resolve({data:null,error:{code:'test-failure'}})
      const list=rows.wedstrijd_tactische_analyses
      const old=list.find(r=>r.event_id===args.p_event_id)
      if((old?.revision_token??null)!==args.p_expected_revision)return Promise.resolve({data:{ok:false,reason:'conflict'},error:null})
      const revision='aaaaaaa'+(++n)+'-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      const next={team_id:args.p_team_id,event_id:args.p_event_id,revision_token:revision,...Object.fromEntries(FIELDS.map(k=>[k,args['p_'+k]]))}
      if(old)Object.assign(old,next);else list.push(next)
      return Promise.resolve({data:{ok:true,revision},error:null})
    },
  }
}
beforeEach(()=>{
  state.team=TEAM;state.editable=true;state.dict=nl
  n=0;calls=[];reads=[];failure=false;readFailure=false
  rows={events:[
    {id:EVENT,team_id:TEAM,type:'match',date:'2026-10-25',opponent:'Ajax',home_away:'home',goals_for:2,goals_against:1},
    {id:FOREIGN,team_id:OTHER,type:'match',date:'2026-10-25',opponent:'PSV',goals_for:1,goals_against:0},
    {id:TRAIN,team_id:TEAM,type:'training',date:'2026-10-25'},
  ],wedstrijd_tactische_analyses:[],players:[{id:TRAIN,team_id:TEAM,name:"Testspeler",position:"Spits",secondary_positions:[],active:true,type:"regular",rating:null}],attendance:[{event_id:EVENT,team_id:TEAM,player_id:TRAIN,status:"present"}],match_ratings:[],match_events:[],settings:[],tegendoelpunten:[],speelminuten:[],match_squad:[],lineups:[]}
  state.client=makeClient()
  // 00:00 Nederlandse zomertijd; UTC is nog de dag ervoor.
  vi.setSystemTime(new Date('2026-10-24T22:00:00Z'))
})
afterEach(()=>{cleanup();vi.useRealTimers()})
async function open(id=EVENT,dict:Dict=nl){
  state.dict=dict
  return render(<DictProvider dict={dict}><ToastProvider teamId={state.team}>{await AnalysisPage({params:Promise.resolve({id})})}</ToastProvider></DictProvider>)
}
const section=()=>within(screen.getByRole('region',{name:t.title}))
const field=(k:typeof FIELDS[number])=>section().getByRole('textbox',{name:t.fields[k]})
const save=()=>section().getByRole('button',{name:t.save})
const fill=(k:typeof FIELDS[number],value:string)=>fireEvent.change(field(k),{target:{value}})
async function stored(){fireEvent.click(save());await waitFor(()=>expect(section().getByRole('status')).toHaveTextContent(t.saved))}
describe('Tactische wedstrijdanalyse — acceptatie via pagina/serveractie',()=>{
  it('AC1/2/3: acht velden, niet leeg opslaan, deelopslaan, heropenen, alleen gewijzigd veld aanpassen en wissen',async()=>{
    const first=await open()
    expect(section().getAllByRole('textbox')).toHaveLength(8)
    expect(save()).toBeDisabled()
    fill('aanvallen','  ');expect(save()).toBeDisabled()
    fill('aanvallen','Korte opbouw');fill('leerpunten','Breedte')
    expect(calls).toHaveLength(0)
    await stored();expect(calls).toHaveLength(1)
    expect(rows.wedstrijd_tactische_analyses[0]).toMatchObject({team_id:TEAM,event_id:EVENT,aanvallen:'Korte opbouw',leerpunten:'Breedte',verdedigen:null})
    first.unmount();const second=await open()
    expect(field('aanvallen')).toHaveValue('Korte opbouw')
    expect(field('leerpunten')).toHaveValue('Breedte')
    fill('aanvallen','Lang');await stored()
    expect(rows.wedstrijd_tactische_analyses[0]).toMatchObject({aanvallen:'Lang',leerpunten:'Breedte'})
    fill('aanvallen','');fill('leerpunten','');await stored()
    second.unmount();await open()
    expect(field('aanvallen')).toHaveValue('');expect(field('leerpunten')).toHaveValue('')
    expect(save()).toBeDisabled()
    expect(rows.wedstrijd_tactische_analyses).toHaveLength(1)
  })
  it('AC4: opslagfout bewaart concept, retry schrijft wel, geen vals succes',async()=>{
    await open();fill('verdedigen','Concept');failure=true;fireEvent.click(save())
    await waitFor(()=>expect(section().getByRole('alert')).toHaveTextContent(t.saveError))
    expect(field('verdedigen')).toHaveValue('Concept')
    expect(section().getByRole('status')).not.toHaveTextContent(t.saved);expect(rows.wedstrijd_tactische_analyses).toHaveLength(0)
    failure=false;await stored();expect(rows.wedstrijd_tactische_analyses[0].verdedigen).toBe('Concept')
  })
  it('AC5: statistieken blijven zichtbaar bij onafhankelijke tactiek-leesfout',async()=>{
    readFailure=true;await open()
    expect(section().getByRole('alert')).toHaveTextContent(t.loadError)
    expect(section().queryByRole('textbox')).toBeNull()
    expect(screen.getByDisplayValue('2')).toBeInTheDocument()
    expect(screen.getByDisplayValue('1')).toBeInTheDocument()
    readFailure=false;fireEvent.click(section().getByRole('button',{name:t.retry}))
    await waitFor(()=>expect(section().getAllByRole('textbox')).toHaveLength(8))
  })
  it('AC6/7: teamfilter, andere teamwedstrijd/training 404; leesrecht ziet bewaarde tekst maar schrijft niet',async()=>{
    rows.wedstrijd_tactische_analyses.push({...blank(),team_id:TEAM,event_id:EVENT,aanvallen:'Eigen',revision_token:EVENT},{...blank(),team_id:OTHER,event_id:EVENT,aanvallen:'Vreemd',revision_token:FOREIGN})
    state.editable=false;await open()
    expect(section().getByText('Eigen')).toBeInTheDocument();expect(screen.queryByText('Vreemd')).toBeNull()
    expect(section().queryByRole('textbox')).toBeNull()
    expect(reads).toContainEqual({table:'wedstrijd_tactische_analyses',filters:{team_id:TEAM,event_id:EVENT}})
    expect(await saveTactischeAnalyse(EVENT,EVENT, {...blank(),aanvallen:'verboden'} as Parameters<typeof saveTactischeAnalyse>[2])).toEqual({ok:false,reason:'forbidden'})
    expect(calls).toHaveLength(0)
    await expect(AnalysisPage({params:Promise.resolve({id:FOREIGN})})).rejects.toThrow('notFound')
    await expect(AnalysisPage({params:Promise.resolve({id:TRAIN})})).rejects.toThrow('notFound')
  })
  it('AC7: Nederlandse daggrens; opgeslagen analyse na verplaatsen naar toekomst alleen lezen',async()=>{
    vi.setSystemTime(new Date('2026-10-24T21:59:59Z'))
    const before=await open();expect(section().queryByRole('textbox')).toBeNull();before.unmount()
    vi.setSystemTime(new Date('2026-10-24T22:00:00Z'))
    const after=await open();fill('aanvallen','Vandaag');await stored();after.unmount()
    rows.events[0].date='2026-10-26';await open()
    expect(section().getByText('Vandaag')).toBeInTheDocument()
    expect(section().queryByRole('textbox')).toBeNull()
  })
  it('AC9: twee trainers wijzigen verschillende velden; expliciet bekijken/merge en opnieuw opslaan',async()=>{
    const first=await open();fill('aanvallen','Basis');await stored();first.unmount()
    await open();fill('aanvallen','Mijn wijziging')
    Object.assign(rows.wedstrijd_tactische_analyses[0],{verdedigen:'Collega',revision_token:FOREIGN})
    fireEvent.click(save())
    await waitFor(()=>expect(section().getByRole('alert')).toHaveTextContent(t.conflict))
    expect(field('aanvallen')).toHaveValue('Mijn wijziging')
    const count=calls.length
    fireEvent.click(section().getByRole('button',{name:t.viewLatest}))
    await section().findByText('Collega')
    fireEvent.click(section().getByRole('button',{name:t.keepDraft}))
    expect(calls).toHaveLength(count)
    expect(field('verdedigen')).toHaveValue('Collega')
    await stored()
    expect(rows.wedstrijd_tactische_analyses[0]).toMatchObject({aanvallen:'Mijn wijziging',verdedigen:'Collega'})
  })
  it('AC10: Unicode 4000 grens in UI en aan servergrens',async()=>{
    await open();fill('leerpunten','😀'.repeat(4001));expect(field('leerpunten')).toHaveValue('😀'.repeat(4000))
    await stored()
    expect(Array.from(String(rows.wedstrijd_tactische_analyses[0].leerpunten))).toHaveLength(4000)
    const count=calls.length
    expect(await saveTactischeAnalyse(EVENT,EVENT,{...blank(),leerpunten:'😀'.repeat(4001)} as Parameters<typeof saveTactischeAnalyse>[2])).toEqual({ok:false,reason:'invalid'})
    expect(calls).toHaveLength(count)
  })
  it.each([nl,en,de,fr,es])('AC8: labels aanwezig in ieder woordenboek',async dict=>{
    await open(EVENT,dict)
    const sec=within(screen.getByRole('region',{name:dict.tactischeAnalyse.title}))
    for(const k of FIELDS)expect(sec.getByRole('textbox',{name:dict.tactischeAnalyse.fields[k]})).toBeInTheDocument()
  })
})
describe('DB-brief — enkel statische SQL-structuur, geen databaseverificatie',()=>{
  const sql=readFileSync('supabase/wedstrijd-tactische-analyse.sql','utf8').replace(/--[^\n]*/g,'')
  it('AC6: team/wedstrijd-foreign keys cascade, unieke event, RLS en geen directe schrijfrechten',()=>{
    expect(sql).toMatch(/team_id uuid not null references public\.teams\(id\) on delete cascade/)
    expect(sql).toMatch(/event_id uuid not null unique references public\.events\(id\) on delete cascade/)
    expect(sql).toMatch(/enable row level security/)
    expect(sql).toMatch(/revoke all on public\.wedstrijd_tactische_analyses from public, anon, authenticated/)
    expect(sql).toMatch(/grant select, delete on public\.wedstrijd_tactische_analyses to authenticated/)
    expect(sql).toMatch(/is_team_member\(team_id\) and exists/)
  })
  it('AC7/9/10: expliciete RPC-guards, datum NL, atomair token, per veld 4000',()=>{
    expect(sql).toMatch(/security definer set search_path = pg_catalog, public/)
    expect(sql).toMatch(/public\.can_edit\(p_team_id, 'wedstrijd'\)/)
    expect(sql).toMatch(/e\.id = p_event_id and e\.team_id = p_team_id and e\.type = 'match'/)
    expect(sql).toMatch(/now\(\) at time zone 'Europe\/Amsterdam'/)
    expect(sql).toMatch(/on conflict\(event_id\) do nothing returning revision_token/)
    expect(sql).toMatch(/where team_id = p_team_id and event_id = p_event_id and revision_token = p_expected_revision/)
    for(const k of FIELDS)expect(sql).toContain(k+' text check (char_length('+k+') <= 4000)')
  })
})
