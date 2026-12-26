import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { DictProvider } from '@/lib/i18n-context'
import { nl } from '@/messages/nl'
import { CONCEPT_NAV, MORE_ITEMS, conceptNavActive } from '@/lib/concept-navigation'
import CalendarView from '@/components/CalendarView'
import Navigation from '@/components/Navigation'
import PlayerList from '@/components/PlayerList'
import type { FootballEvent, Player } from '@/lib/types'
import TodoList, { type TodoItem } from '@/components/dashboard/TodoList'

const route = vi.hoisted(() => ({ pathname: '/' }))
vi.mock('next/navigation', () => ({ usePathname: () => route.pathname }))
vi.mock('@/app/actions/todos', () => ({ markTaskDone: vi.fn(async () => {}), reopenTask: vi.fn(async () => {}) }))
function show(el: React.ReactNode) { return render(<DictProvider dict={nl}>{el}</DictProvider>) }
function event(id: string, date: string, opponent: string) { return { id, date, opponent, type: 'match', time: '20:15', home_away: 'home', location: 'Veld 4' } as FootballEvent }
describe('Concept 02 — routes and real interactions', () => {
  beforeEach(() => { route.pathname='/'; vi.useFakeTimers({toFake:['Date']}); vi.setSystemTime(new Date('2026-12-29T12:00:00')) })
  afterEach(() => { cleanup(); vi.useRealTimers() })
  it('uses the four approved tabs, in the same order, and groups secondary pages under Meer', () => {
    route.pathname='/events/123/analysis'
    show(<Navigation />)
    const nav = screen.getByRole('navigation')
    expect(within(nav).getAllByRole('link').map(a=>a.textContent?.trim().replace(/space_dashboard|calendar_month|groups/g,''))).toEqual(['Vandaag','Kalender','Team','Meer'])
    expect(within(nav).getByRole('link',{name:nl.nav.calendar})).toHaveAttribute('aria-current','page')
    expect(CONCEPT_NAV.map(x=>x.href)).toEqual(['/','/events','/players','/meer'])
    for(const item of MORE_ITEMS) {
      expect(conceptNavActive(item.href,'/meer')).toBe(true)
      expect(conceptNavActive(item.href,'/')).toBe(false)
    }
    expect(conceptNavActive('/events-else','/events')).toBe(false)
  })
  it('shows a real week spanning the year, lets the coach filter days, change week, and switch to month', () => {
    show(<CalendarView events={[event('a','2026-12-30','Test A'),event('b','2027-01-02','Test B'),event('c','2027-01-09','Test C')]}
      attendanceMap={{a:{present:8,total:12},b:{present:9,total:12},c:{present:7,total:12}}} canEdit />)
    expect(screen.getByRole('link',{name:/Test A/})).toHaveAttribute('href','/events/a')
    expect(screen.getByRole('link',{name:/Test B/})).toHaveAttribute('href','/events/b')
    expect(screen.queryByRole('link',{name:/Test C/})).toBeNull()
    fireEvent.click(screen.getByRole('button',{name:/woensdag 30 december/i}))
    expect(screen.queryByRole('link',{name:/Test B/})).toBeNull()
    fireEvent.click(screen.getByRole('button',{name:nl.home.seeAll}))
    expect(screen.getByRole('link',{name:/Test B/})).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button',{name:nl.calendar.nextWeek}))
    expect(screen.getByRole('link',{name:/Test C/})).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button',{name:nl.calendar.month}))
    expect(screen.getByRole('link',{name:/Test B/})).toBeInTheDocument()
    expect(screen.getByRole('link',{name:/Test C/})).toBeInTheDocument()
    expect(screen.getByRole('link',{name:nl.home.newEvent})).toHaveAttribute('href','/events/new')
    expect(screen.getByRole('link',{name:nl.event.bulk.fabLabel})).toHaveAttribute('href','/events/bulk')
  })
  it('never exposes calendar write actions to a read-only coach',()=>{
    show(<CalendarView events={[]} attendanceMap={{}} canEdit={false}/>)
    expect(screen.queryByRole('link',{name:nl.home.newEvent})).toBeNull()
    expect(screen.queryByRole('link',{name:nl.event.bulk.fabLabel})).toBeNull()
  })
  it('shows two tasks initially; all remaining tasks are genuinely accessible on demand',()=>{
    const items:TodoItem[] = ['a','b','c'].map((id,i)=>({eventId:id,taskType:i===2?'analysis':'training_plan',opponent:null,deadline:'2026-12-29',eventDate:'2026-12-29',auto:false,manual:false}))
    show(<TodoList items={items} vandaag="2026-12-29" canEditTask={{training_plan:true,self_review:true,squad:true,lineup:true,analysis:true}}/>)
    expect(screen.queryByRole('button',{name:nl.todo.taskAnalysis})).toBeNull()
    fireEvent.click(screen.getByRole('button',{name:new RegExp(nl.todo.allTasks)}))
    expect(screen.getByRole('button',{name:nl.todo.taskAnalysis})).toHaveAttribute('aria-pressed','false')
    expect(screen.getByRole('link',{name:new RegExp(nl.todo.taskAnalysis)})).toHaveAttribute('href','/events/c/analysis')
  })
  it('filters the roster by injury and archived player without data writes',()=>{
    const a = {id:'a',name:'Test Fit',position:'Keeper',active:true,injured:false,type:'regular',secondary_positions:[],jersey_number:null,rating:null,created_at:'2026-12-29'} as Player
    const b = {id:'b',name:'Test Herstel',position:'Keeper',active:true,injured:true,type:'regular',secondary_positions:[],jersey_number:null,rating:null,created_at:'2026-12-29'} as Player
    const c = {id:'c',name:'Test Archief',position:'Keeper',active:false,injured:false,type:'regular',secondary_positions:[],jersey_number:null,rating:null,created_at:'2026-12-29'} as Player
    show(<PlayerList active={[a,b]} inactive={[c]} canEdit={false}/>)
    fireEvent.click(screen.getByRole('button',{name:nl.players.injuredBadge}))
    expect(screen.getByText('Test Herstel')).toBeInTheDocument()
    expect(screen.queryByText('Test Fit')).toBeNull()
    expect(screen.queryByText('Test Archief')).toBeNull()
    fireEvent.click(screen.getByRole('button',{name:nl.players.inactiveLabel}))
    expect(screen.getByText('Test Archief')).toBeInTheDocument()
    expect(screen.queryByText('Test Herstel')).toBeNull()
  })
})
