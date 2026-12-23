import { describe,it,expect } from 'vitest'
import { normaliseerTactischeVelden, TACTISCHE_VELDEN } from './tactische-analyse'
const leeg = () => Object.fromEntries(TACTISCHE_VELDEN.map(k=>[k,null]))
describe('validatie tactische analyse',()=>{
  it('normaliseert enkel lege velden en behoudt tekst',()=>{
    expect(normaliseerTactischeVelden({...leeg(), aanvallen:'  Bal\n',verdedigen:' \n\t'})).toEqual({...leeg(),aanvallen:'  Bal\n'})
  })
  it('risicovolle en overtallige gegevens zijn ongeldig',()=>{
    expect(normaliseerTactischeVelden(null)).toBeNull()
    expect(normaliseerTactischeVelden({...leeg(), team_id:'x'})).toBeNull()
    expect(normaliseerTactischeVelden({...leeg(), aanvallen:123})).toBeNull()
    expect(normaliseerTactischeVelden({...leeg(), aanvallen:'x\0'})).toBeNull()
    expect(normaliseerTactischeVelden({...leeg(), aanvallen:'\ud800'})).toBeNull()
    expect(normaliseerTactischeVelden({aanvallen:'x'})).toBeNull()
  })
  it('telt Unicode-codepunten, niet UTF-16 eenheden',()=>{
    expect(normaliseerTactischeVelden({...leeg(), aanvallen:'⚽'.repeat(4000)})).not.toBeNull()
    expect(normaliseerTactischeVelden({...leeg(), aanvallen:'😀'.repeat(4000)})).not.toBeNull()
    expect(normaliseerTactischeVelden({...leeg(), aanvallen:'😀'.repeat(4001)})).toBeNull()
  })
})
