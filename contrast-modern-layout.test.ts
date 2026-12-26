import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

type RGB = [number, number, number]
const css = readFileSync('app/globals.css', 'utf8')
function tokens(block: string) {
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
}
const light = tokens(css.match(/:root\s*\{([^}]+)\}/)![1])
const dark = { ...light, ...tokens(css.match(/:root\[data-theme='dark'\]\s*\{([^}]+)\}/)![1]) }
const white: RGB = [255, 255, 255]
function value(t: Record<string, string>, name: string): string {
  const v = t[name]
  if (!v) throw new Error('Missing token ' + name)
  const ref = /^var\(--([\w-]+)\)$/.exec(v)
  return ref ? value(t, ref[1]) : v
}
function rgb(v: string, backdrop: RGB = white): RGB {
  if (/^#[\da-f]{6}$/i.test(v)) return [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16)) as RGB
  const rgba = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([.\d]+)\)$/.exec(v)
  if (rgba) {
    const a = Number(rgba[4])
    return [1, 2, 3].map((i) => Number(rgba[i]) * a + backdrop[i - 1] * (1 - a)) as RGB
  }
  throw new Error('Unsupported color ' + v)
}
function luminance(c: RGB) {
  const linear = c.map(x => x / 255).map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
}
function ratio(a: RGB, b: RGB) {
  const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (hi + 0.05) / (lo + 0.05)
}

describe.each([['licht', light], ['donker', dark]] as const)('Leesbaarheid %s', (_naam, t) => {
  const backgrounds = ['bg', 'surface', 'surface-sunken']
  it.each(['ink', 'muted', 'faint'])('%s op alle neutrale vlakken ≥ 10:1', (fg) => {
    for (const bg of backgrounds) expect(ratio(rgb(value(t, fg)), rgb(value(t, bg))), fg+' op '+bg).toBeGreaterThanOrEqual(10)
  })
  it.each(['brand-accent','primary-strong','warning-text','chip-green-fg','chip-amber-fg','chip-red-fg','panel-blue-fg','panel-purple-fg'])('%s op alle neutrale vlakken ≥ 4,5:1', fg => {
    for (const bg of backgrounds) expect(ratio(rgb(value(t, fg)), rgb(value(t, bg))), fg+' op '+bg).toBeGreaterThanOrEqual(4.5)
  })
  it.each(['red','amber','green','orange','blue','purple'])('paneel %s: tekst op eigen achtergrond ≥ 4,5:1', (panel) => {
    for (const bg of backgrounds) {
      const base = rgb(value(t, bg))
      const fill = rgb(value(t, 'panel-'+panel+'-bg'), base)
      expect(ratio(rgb(value(t, 'panel-'+panel+'-fg'), fill), fill)).toBeGreaterThanOrEqual(4.5)
    }
  })
  it.each(['primary','warning','danger','event-match','event-training','brand-btn','neutral-solid','panel-purple-solid'])('witte tekst op %s ≥ 4,5:1', (bg) => {
    expect(ratio(white, rgb(value(t, bg)))).toBeGreaterThanOrEqual(4.5)
  })
})

it('zichtbare navigatietekst en inactieve spelers zijn niet meer transparant gemaakt', () => {
  const nav = readFileSync('components/Navigation.tsx', 'utf8')
  const players = readFileSync('components/PlayerList.tsx', 'utf8')
  expect(nav).not.toContain('opacity-80')
  expect(players).not.toContain('opacity-55')
  expect(players).not.toContain('text-faint/70')
})
