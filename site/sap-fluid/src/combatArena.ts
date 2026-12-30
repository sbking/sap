import deck from '../../../examples/verify-fork/deck.blood?raw'
import { capsule, type Fork, type Report, type Trace } from './runtime'
import { source } from './source'
import { cue, select } from './ui'
import './combatArena.css'

type Card = NonNullable<Report['hand']>[number]
type Mode = 'shortest' | 'branch' | 'beam'

// Encounter rules in deck.blood that the trace doesn't repeat.
const bossHP = 110
const strike = { play: 3, damage: 8 }
const vulnerability = '+50%'
const widths = 16

// Keep each illustration's paint servers local, even with multiple arenas mounted.
function plate(body: string, viewBox = '0 0 144 132') {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${body}</svg>`
  return `<img alt="" draggable="false" src="data:image/svg+xml,${encodeURIComponent(svg)}">`
}

const metals = `<defs>
  <linearGradient id="gold" x2=".3" y2="1">
    <stop stop-color="#fff1b3"/><stop offset=".25" stop-color="#ecaa47"/>
    <stop offset=".45" stop-color="#81401f"/><stop offset=".62" stop-color="#ffdd83"/>
    <stop offset=".86" stop-color="#b76728"/><stop offset="1" stop-color="#ffbc60"/>
  </linearGradient>
  <linearGradient id="iron" x2=".4" y2="1">
    <stop stop-color="#fffbdb"/><stop offset=".32" stop-color="#bee3f5"/>
    <stop offset=".68" stop-color="#4b6784"/><stop offset="1" stop-color="#d0e7de"/>
  </linearGradient>
  <linearGradient id="fire" x2=".75" y2="1">
    <stop stop-color="#fff29b"/><stop offset=".39" stop-color="#ff981f"/>
    <stop offset=".72" stop-color="#df3e14"/><stop offset="1" stop-color="#68191c"/>
  </linearGradient>
</defs>`

const dagger = `<path fill="url(#iron)" stroke="#191917" stroke-width="2" d="M68 78 62 37 72 7 82 37 76 78Z"/>
  <path fill="#f4fff7" d="M72 11 72 76 68 73 64 37Z"/>
  <path fill="#3d6572" d="M72 11 76 38 74 71 72 77Z"/>
  <path fill="#bd6650" stroke="#311e14" stroke-width="2" d="M67 81h10v29H67Z"/>
  <path fill="url(#gold)" stroke="#381808" stroke-width="1.5" d="M47 68 58 77 72 72 86 77 97 68 92 83 77 86 72 92 67 86 52 83ZM72 102l8 8-8 9-8-9Z"/>
  <path fill="#7be6dc" stroke="#36200e" d="M72 75l5 6-5 6-5-6Z"/>
  <path stroke="#e4be75" stroke-width="2" d="M68 95l8-4m-8 10 8-4"/>`

const emblems: Record<string, [string, string]> = {
  Rally: ['#ff9b31', `<g transform="rotate(12 72 68)">
    <path fill="#67211b" stroke="#f09b41" d="M46 26Q75 48 123 21L112 43 121 64 103 60Q93 80 70 74L53 68Z"/>
    <path fill="url(#fire)" d="M54 38Q87 57 118 27L99 55 114 60Q94 58 74 70Z"/>
    <path fill="url(#fire)" stroke="#ffd277" stroke-width="1.7" d="M43 25Q62 12 94 26L96 78 83 70 82 92 63 76 58 88 43 80Z"/>
    <path fill="#751e1b" d="M48 29Q64 20 89 29L90 67 80 61 79 82 59 64 55 77 48 74Z"/>
    <path fill="url(#fire)" d="M65 27Q87 42 76 48L80 42Q86 56 69 64 50 57 59 38L63 46Q69 43 65 27"/>
    <path fill="#fff8ad" d="M70 39Q84 53 69 61 62 56 65 50L68 53Z"/>
    <path fill="url(#gold)" stroke="#42180f" d="M38 17h6v98l-3 10-3-10ZM41 5l8 13-8 6-8-6Z"/>
    <path stroke="#ffe491" stroke-width="3" d="M35 25h12M35 76h12M36 109h10"/>
  </g>`],
  Mark: ['#ff5443', `<g transform="rotate(-12 72 66)">
    <circle cx="72" cy="66" r="43" stroke="#ffb984" stroke-width="4" fill="#421719" stroke-dasharray="61 7"/>
    <circle cx="72" cy="66" r="37" stroke="#f95637" stroke-width="6" fill="none" stroke-dasharray="50 8"/>
    <circle cx="72" cy="66" r="24" stroke="#ffb48f" stroke-width="3" fill="#861c1e"/>
    <path stroke="#220e10" stroke-width="5" fill="none" d="M49 23 55 45 48 51 70 66 92 73 87 86 106 98M70 67 81 42 77 36 89 18M76 64 52 78 53 86 29 91"/>
    <path stroke="#ff9166" stroke-width="2" fill="none" d="M49 23 56 45 50 51 70 66 94 73 89 86 107 98M70 67 83 42 79 36 89 18M76 64 54 78 55 86 29 91"/>
    <path fill="#ffddaf" d="M73 31 78 60 105 66 78 72 72 100 66 72 39 66 66 60Z"/>
    <path fill="#fd3c25" d="M72 52 82 66 72 80 62 66Z"/>
    <path fill="url(#gold)" stroke="#541414" d="M72 7l6 13-6 17-6-17ZM72 125l-6-13 6-17 6 17ZM13 66l13-6 17 6-17 6ZM131 66l-13 6-17-6 17-6Z"/>
  </g>`],
  Parry: ['#7cb6e4', `<g transform="rotate(39 72 66) translate(0 -12) scale(1 1.25)">${dagger}</g>
    <path stroke="#321f13" stroke-width="3" fill="url(#gold)" d="M65 23Q81 37 106 37L102 73Q96 97 65 114 34 97 28 73L24 37Q49 37 65 23Z"/>
    <path fill="#102438" stroke="#f7e9c3" d="M65 31Q83 43 99 43L95 72Q90 92 65 106 40 92 35 72L31 43Q47 43 65 31"/>
    <path fill="url(#iron)" d="M65 35Q81 46 95 46L91 73Q86 89 65 101 44 89 39 73L35 46Q49 46 65 35"/>
    <path fill="#314d67" d="M65 37Q78 47 93 47L89 72Q83 89 65 99Z"/>
    <path fill="#557993" d="M37 47 65 66 43 76Z"/>
    <path fill="#172939" d="M93 47 65 66 87 76Z"/>
    <path fill="url(#gold)" stroke="#372616" d="M65 35 72 60 94 54 73 72 65 102 57 72 36 54 58 60Z"/>
    <path fill="#183550" stroke="#ffe5a3" d="M65 52l11 14-11 14-11-14Z"/>
    <path fill="#96e8ff" d="M65 57l6 9-6 9-6-9Z"/>`],
  Twins: ['#68ccbc', `<g transform="rotate(-41 72 64) scale(1 1.06)">${dagger}</g>
    <g transform="rotate(41 72 64) scale(1 1.06)">${dagger}</g>
    <path fill="#edfff2" d="M73 48 76 61 92 64 76 67 73 81 70 67 55 64 70 61Z"/>`],
  Hammer: ['#edaf59', `<g transform="rotate(34 72 65)" stroke-linejoin="round">
    <path fill="#6f3422" stroke="#1f110d" stroke-width="3" d="M65 48h14v70H65Z"/>
    <path stroke="url(#gold)" stroke-width="4" d="M66 78l12-6M66 86l12-6M66 94l12-6M66 102l12-6M66 110l12-6"/>
    <path fill="url(#gold)" stroke="#3c1e13" stroke-width="2" d="M62 109h20v10l-10 7-10-7ZM60 55h24l-5 18H65ZM64 13h16v13H64Z"/>
    <path fill="url(#gold)" stroke="#321f13" stroke-width="2" d="M18 18h25l6 6h46l6-6h24l4 41-24 6-10-5H49l-10 5-24-6Z"/>
    <path fill="#33262a" d="M39 22 50 28H94l11-6 3 37-13-4H49l-13 4Z"/>
    <path fill="#897058" d="M41 26 51 30H93l10-5-11 14H52Z"/>
    <path fill="#ffe8ad" d="M20 20h13L23 30 18 57ZM123 20h-15l11 10 7 27Z"/>
    <path fill="url(#gold)" stroke="#382216" stroke-width="2" d="M72 16 93 41 72 66 51 41Z"/>
    <path fill="#642617" stroke="#ffecb1" d="M72 25 85 41 72 57 59 41Z"/>
    <path fill="#ffba29" d="M74 29 81 41 71 52 65 41Z"/>
    <path fill="#fff0a9" d="M74 29 71 42 65 41Z"/>
  </g>`],
}

function illustration(name: string) {
  const [color, emblem] = emblems[name]
  const rays = Array.from({ length: 36 }, (_, i) =>
    `<path d="M70 7 72 43 74 7 72 ${i % 3 ? 2 : -35}Z" transform="rotate(${10 * i} 72 66)"/>`).join('')
  return plate(`${metals}
    <radialGradient id="aura"><stop stop-color="${color}" stop-opacity=".77"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>
    <circle cx="72" cy="66" r="79" fill="url(#aura)"/>
    <g fill="${color}" opacity=".22">${rays}</g>
    <g fill="none" stroke="${color}" opacity=".6">
      <circle cx="72" cy="66" r="51" stroke-dasharray="1 4"/>
      <circle cx="72" cy="66" r="55" stroke-width=".65"/>
    </g>
    <path fill="#171416" opacity=".6" d="M0 82 22 91 13 62 44 104 49 85 87 110 131 68 123 91 144 75V132H0Z"/>
    <path fill="#120f0d" d="M0 95 30 113 18 93 54 122 72 115 93 123 131 99 122 112 144 98V132H0Z"/>
    <path fill="${color}" d="M15 64l3 5-2 3-2-5ZM113 24l1 5-2 2-1-4ZM28 94l2 8-5-5ZM113 96l9-8-6 10ZM130 33l-6 12 1-8ZM91 114l-1 4-4 3Z"/>
    ${emblem}`)
}

// Mirrored facets meet at the ridge of the obsidian visor.
const guardian = plate(`${metals}
  <radialGradient id="ember"><stop stop-color="#ff6740"/><stop offset="1" stop-color="#ac2416" stop-opacity="0"/></radialGradient>
  <circle cx="88" cy="72" r="75" fill="url(#ember)" opacity=".7"/>
  <circle cx="88" cy="72" r="56" fill="none" stroke="#d44d30" stroke-dasharray="2 4"/>
  <circle cx="88" cy="72" r="51" fill="none" stroke="#ffb066" opacity=".7"/>
  <g id="helm" stroke-linejoin="round">
    <path fill="#100f11" stroke="#cb7239" d="M88 21 69 33 61 49 39 38 22 3 25 43 43 67 33 84 56 82 51 104 73 113 88 136Z"/>
    <path fill="#645448" d="M22 3 39 38 66 50 49 55 32 40Z"/>
    <path fill="url(#gold)" d="M22 3 39 38 63 49 39 42 27 24ZM22 3 28 42 48 66 25 43Z"/>
    <path fill="#30292b" d="M32 40 55 55 47 61Z"/>
    <path fill="#ff5c1d" d="M31 26 35 43 45 45 38 46 45 54 33 44Z"/>
    <path fill="#776357" d="M88 21 68 32 56 53 67 50 75 32Z"/>
    <path fill="#403734" d="M88 21 68 53 88 66Z"/>
    <path fill="#151316" d="M88 21 76 49 88 58Z"/>
    <path fill="url(#gold)" d="M43 48 65 56 88 68 88 78 61 64Z"/>
    <path fill="#322d2c" d="M46 51 65 57 85 69 61 62Z"/>
    <path fill="#373234" d="M54 66 62 83 74 89 68 103 58 96 63 89 49 78Z"/>
    <path fill="#7b6961" d="M54 66 62 83 74 89 53 81 37 83Z"/>
    <path fill="#d8975f" d="M58 96 68 105 72 111 52 104 59 87Z"/>
    <path fill="#ff4c1c" d="M62 88 69 95 68 101 66 95Z"/>
    <path fill="#443a38" d="M70 78 85 86 88 128 75 111Z"/>
    <path fill="#161519" d="M72 80 81 90 84 115 78 103Z"/>
    <path fill="#f18d41" d="M76 95 81 104 79 103 85 119 77 104 79 104Z"/>
    <path fill="url(#gold)" d="M88 59 79 76 88 108Z"/>
    <path fill="#281b1a" d="M88 68 82 77 88 96Z"/>
    <ellipse cx="68" cy="74" rx="24" ry="10" fill="url(#ember)"/>
    <path fill="#ff4416" d="M54 65 81 75 74 80 62 77Z"/>
    <path fill="#fffab8" d="M58 68 79 76 72 77 64 74Z"/>
    <path fill="#ff7835" d="M19 66 22 74 17 70ZM49 24 53 30 48 28ZM26 95 37 89 31 96Z"/>
  </g>
  <use href="#helm" transform="translate(176) scale(-1 1)"/>
  <path fill="url(#gold)" d="M88 14 97 43 88 62 79 43Z"/>
  <path fill="#ac2514" d="M88 26 94 43 88 55 82 43Z"/>
  <path fill="#fff183" d="M88 36 91 43 88 51 85 43Z"/>`, '0 0 176 140')

const glyphs = {
  play: 'M5 3 20 12 5 21Z',
  pause: 'M5 3h5v18H5ZM14 3h5v18h-5Z',
  step: 'M4 4 16 12 4 20ZM17 4h3v16h-3Z',
  reset: 'M6 5a10 10 0 1 1-3 11l3-1a7 7 0 1 0 2-8l4 4H2V1Z',
  bolt: 'M13 1 3 14h7L8 23 21 9h-8l3-8Z',
  shield: 'M12 1Q16 4 22 4L21 13Q20 19 12 23 4 19 3 13L2 4Q8 4 12 1M12 4v16Q18 17 18 12L19 7Z',
  flame: 'M11 0Q20 6 15 12 19 11 18 7 26 18 15 23 18 17 11 12 13 15 9 18 8 20 10 23-1 19 6 7L8 12Q14 7 11 0',
  swords: 'M2 1 7 3 17 14 20 11 22 13 19 16 23 20 20 23 16 19 13 22 11 20 14 17 3 6ZM22 1 21 6 16 12 13 9 18 3ZM2 13 4 11 7 14 9 12 12 15 10 17 13 20 11 22 8 19 4 23 1 20 5 16Z',
  seal: 'M12 0 23 12 12 24 1 12ZM12 4 5 12 12 20 19 12ZM12 7 16 12 12 17 8 12Z',
  fork: 'M11 22v-7L5 10a4 4 0 1 1 3-1l4 4 4-4a4 4 0 1 1 3 1l-6 5v7Z',
  aim: 'M11 0h2v3a9 9 0 0 1 8 8h3v2h-3a9 9 0 0 1-8 8v3h-2v-3a9 9 0 0 1-8-8H0v-2h3a9 9 0 0 1 8-8ZM12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM12 7l2 3 3 2-3 2-2 3-2-3-3-2 3-2Z',
  beam: 'M1 18 7 10 12 14 19 3 22 5 13 19 8 15 4 20Z',
}
function icon(name: keyof typeof glyphs) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" class="ca-icon"><path style="fill:currentColor;stroke:none;fill-rule:evenodd" d="${glyphs[name]}"/></svg>`
}

function stats(card: Card) {
  const facts = []
  if (card.damage) facts.push(`${card.damage}${card.hits > 1 ? '×' + card.hits : ''} dmg`)
  if (card.strength) facts.push(`+${card.strength} str`)
  if (card.block) facts.push(`+${card.block} blk`)
  if (card.expose) facts.push(`${vulnerability} vuln`)
  return facts
}

function handCard(card: Card) {
  return `<button type="button" class="ca-card">
    <span class="ca-face">
      <span class="ca-art">${illustration(card.name)}</span>
      <span class="ca-cost"><b>${card.cost}E</b></span><span class="ca-count"></span>
      <span class="ca-name">${card.name}</span>
      <span class="ca-facts">${stats(card).map(f => `<span>${f}</span>`).join('')}</span>
    </span>
  </button>`
}

// Deltas use the witness snapshots, including the cap on overkill.
function effects(trace: Trace, i: number, hp: number) {
  const turn = trace[i].turn!
  const before = trace[i - 1]?.turn
  const facts = []
  for (const [key, label] of [['damage', 'dmg'], ['block', 'blk'], ['strength', 'str']] as const) {
    const delta = turn[key] - (before?.[key] ?? 0)
    if (delta) facts.push(`+${delta} ${label}`)
  }
  if (turn.vulnerable && !before?.vulnerable) facts.push('vuln')
  if (turn.damage >= hp) facts.push('lethal')
  return facts
}

function plaques(trace: Trace, hp: number, checkpoint: number) {
  return trace.map(({ action }, i) => {
    const facts = effects(trace, i, hp)
    const outcome = i + 1 === strike.play && trace[i].turn!.damage < hp ? `, blocked ${strike.damage}` : ''
    return `<button type="button" class="ca-plaque" aria-label="Play ${i + 1}. ${action}, ${facts.join(', ')}${outcome}">
      <span class="ca-num">${i + 1}</span>
      ${action}
      <span class="ca-effects">${facts.map(f => `<span>${f}</span>`).join('')}</span>
      ${i + 1 === checkpoint ? `<span class="ca-pin">${icon('seal')}</span>` : ''}
      <svg viewBox="0 0 40 24" preserveAspectRatio="none" class="ca-link" aria-hidden="true">
        <path d="M0 17Q20 0 40 17"/><path d="M0 17Q20 0 40 17"/>
      </svg>
    </button>`
  }).join('')
}

// A critically damped spring retains both velocity and position on re-entry.
// The button stays put so lifting the face cannot shift the hit target.
function lift(button: HTMLButtonElement, reduced: MediaQueryList) {
  const face = button.querySelector<HTMLElement>('.ca-face')!
  let x = 0, velocity = 0, target = 0, frame = 0, last = 0
  function tick(now: number) {
    const dt = Math.min(64, now - last) / 1000
    last = now
    const decay = Math.exp(-23 * dt)
    const slope = velocity + 23 * (x - target)
    x = target + (x - target + slope * dt) * decay
    velocity = (velocity - 23 * slope * dt) * decay
    if (reduced.matches || (Math.abs(target - x) < .002 && Math.abs(velocity) < .05)) {
      x = reduced.matches ? 0 : target
      velocity = frame = 0
    } else {
      frame = requestAnimationFrame(tick)
    }
    face.style.transform = x ? `perspective(550px) translateY(${-7 * x}px) rotateX(${-6 * x}deg) rotateZ(${-1.6 * x}deg)` : ''
  }
  function aim(value: number) {
    target = value
    if (!frame && !reduced.matches) {
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
  }
  button.onpointerenter = e => { if (e.pointerType === 'mouse') aim(1) }
  button.onpointerleave = button.onblur = () => aim(0)
  button.onfocus = () => { if (button.matches(':focus-visible')) aim(1) }
}

function beamPlot(reports: Report[]) {
  const damage = reports.map(r => r.max_damage!)
  const low = Math.min(...damage), high = Math.max(...damage)
  const points = damage.map((value, i) => [
    100 * i / (reports.length - 1),
    92 - 83 * (value - low) / Math.max(1, high - low),
  ])
  const plot = `<svg class="ca-curve" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
      <polygon points="0,100 ${points.join(' ')} 100,100"/>
      <polyline points="${points.join(' ')}"/>
    </svg>${points.map(([x, y]) => `<i style="left:${x}%;top:${y}%"></i>`).join('')}`
  return `<span class="ca-axis" aria-hidden="true">Damage</span>
    <div class="ca-scale" aria-hidden="true"><span>${high}</span><span>${low}</span></div>
    <div class="ca-plot" role="img" aria-label="Damage by beam width. ${reports.map(r => `Width ${r.width}, ${r.max_damage} damage`).join('. ')}">
      ${plot}<span class="ca-cursor"></span>
    </div>`
}

let nextRail = 0
export function mountCombatArena(host: HTMLElement, codeHost: HTMLElement, fork: Fork): void {
  const opening = fork.runScenario(1)
  const bytes = capsule(opening)
  const hand = opening.hand!
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const rail = document.createElement('div')
  rail.className = 'ca-code'
  rail.id = `ca-deck-${++nextRail}`
  codeHost.replaceChildren(rail)
  const focus = source(rail.id, 'deck.blood', deck, 36, 52)

  const root = document.createElement('div')
  root.className = 'ca-arena'
  root.innerHTML = `
    <div class="ca-modes" role="group" aria-label="Combat search">
      <button type="button" data-mode="shortest">${icon('swords')} Shortest lethal</button>
      <button type="button" data-mode="branch">${icon('fork')} Branch after ${hand[0].name}</button>
      <button type="button" data-mode="beam">${icon('beam')} Boss beam search</button>
    </div>
    <div class="ca-well">
      <div class="ca-branch" hidden>
        <span class="ca-seal">${icon('seal')}<span>Checkpoint after <b></b></span></span>
        <div class="ca-choices" role="group" aria-label="Play after Rally">
          ${hand.slice(1, 3).map(c => `<button type="button">${c.name}</button>`).join('')}
        </div>
      </div>
      <div class="ca-beam" hidden>
        <label>Beam width <b class="ca-width"></b>
          <span class="ca-slider">1<input type="range" aria-label="Beam width" min="1" max="${widths}" value="6">${widths}</span>
        </label>
        <div class="ca-chart"></div>
      </div>
      <div class="ca-hud">
        <div class="ca-player">
          <div class="ca-energy">${icon('bolt')} Energy <b></b></div>
          <div class="ca-orbs" aria-hidden="true"></div>
          <div class="ca-badges">
            <span class="ca-block">${icon('shield')} Block <b></b></span>
            <span class="ca-strength">${icon('flame')} <b></b> STR</span>
          </div>
        </div>
        <div class="ca-portrait">${guardian}<span class="ca-hit" aria-hidden="true"></span></div>
        <div class="ca-enemy">
          <div class="ca-health"><span></span><b></b></div>
          <div class="ca-bar" aria-hidden="true"><i></i><i></i>${'<b></b>'.repeat(10)}</div>
          <div class="ca-intent"></div>
          <div class="ca-vulnerable">${icon('aim')} Vulnerable ${vulnerability}</div>
        </div>
      </div>
      <div class="ca-hand" role="group" aria-label="Reusable hand. Select a card to inspect its plays.">
        ${hand.map(handCard).join('')}
      </div>
      <div class="ca-result"><strong></strong><span><span class="ca-verdict"></span><span class="ca-metric"></span></span></div>
      <div class="ca-combo" role="group" aria-label="Inspect a play"></div>
      <div class="ca-controls">
        <button type="button" class="ca-play"></button>
        <button type="button" class="ca-step">${icon('step')}Step</button>
        <button type="button" class="ca-reset" aria-label="Reset combo" title="Reset combo">${icon('reset')}</button>
        <span class="ca-readout"></span>
      </div>
      <div class="ca-announce" role="status" aria-atomic="true"></div>
      <img class="ca-flight" alt="" draggable="false">
    </div>`
  host.replaceChildren(root)
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const buttons = (selector: string) => Array.from(root.querySelectorAll<HTMLButtonElement>(selector))
  const modes = buttons('.ca-modes button')
  const choices = buttons('.ca-choices button')
  const cards = buttons('.ca-card')
  const combo = get('.ca-combo')
  const slider = get<HTMLInputElement>('.ca-slider input')
  const play = get('.ca-play')
  const status = get('.ca-announce')
  const readout = get('.ca-readout')
  const intent = get('.ca-intent')
  const hit = get('.ca-hit')
  const portrait = get('.ca-portrait img')
  const flight = get<HTMLImageElement>('.ca-flight')
  const orbs = get('.ca-orbs')
  const bar = get('.ca-bar')
  const block = get('.ca-block')
  let mode: Mode = 'shortest'
  const beams: Report[] = []
  let trace = opening.trace!
  let hp = opening.max_damage!
  let checkpoint = 0
  let maxEnergy = 0
  let position = 0
  let steps: HTMLButtonElement[] = []
  let timer = 0
  let visible = true
  let animations: Animation[] = []

  function transport() {
    const paused = position > checkpoint && position < trace.length
    play.innerHTML = timer ? icon('pause') + 'Pause' : icon('play') + (paused ? 'Resume' : 'Play combo')
  }

  function pause() {
    if (!timer) return
    window.clearTimeout(timer)
    timer = 0
    transport()
  }

  function animate(node: HTMLElement, frames: Keyframe[], duration: number) {
    if (reduced.matches || !visible || document.hidden) return
    animations.push(node.animate(frames, { duration, easing: 'ease-out' }))
  }

  function impact(damage: number, lethal: boolean) {
    if (!reduced.matches && visible && !document.hidden) {
      const art = cards[trace[position - 1].choice].querySelector('img')!
      const start = art.getBoundingClientRect()
      const end = steps[position - 1].getBoundingClientRect()
      const well = root.getBoundingClientRect()
      const point = (r: DOMRect) => `translate(${r.x + r.width / 2 - well.x}px, ${r.y + r.height / 2 - well.y}px)`
      flight.src = art.src
      animate(flight, [
        { transform: point(start) + ' scale(1.25)', opacity: .9 },
        { transform: point(end) + ' scale(.52) rotate(14deg)', opacity: 0 },
      ], 340)
    }
    if (damage) {
      hit.textContent = `−${damage}`
      animate(hit, [
        { transform: 'translateY(12px) scale(.65)', opacity: 0 },
        { transform: 'translateY(0) scale(1.1)', opacity: 1, offset: .15 },
        { transform: 'translateY(-12px)', opacity: 1, offset: .6 },
        { transform: 'translateY(-30px)', opacity: 0 },
      ], 890)
      animate(portrait, [{ transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }], 190)
      if (lethal) {
        for (const [i, shard] of [...bar.querySelectorAll('b')].entries()) {
          animate(shard, [{ opacity: 1 }, {
            transform: `translate(${(i - 5) * 3}px,${10 + i % 3 * 6}px) rotate(${i * 29}deg)`, opacity: 0,
          }], 350 + i % 4 * 65)
        }
      }
    }
    if (position === strike.play && !lethal) {
      animate(block, [
        { transform: 'scale(.86)' }, { transform: 'scale(1.24)', color: '#fff' }, { transform: 'none' },
      ], 420)
      animate(intent, [{ color: '#fff', textShadow: '0 0 15px #7cb6e4' }, { color: '#99d6ff' }], 550)
    }
    animate(steps[position - 1], [{ transform: 'translateY(-7px)' }, { transform: 'translateY(2px)' }, { transform: 'none' }], 300)
    cue(lethal || position === strike.play ? 'slideThunk' : 'dropletPlink')
  }

  function inspect(index: number, action = false) {
    for (const animation of animations) animation.cancel()
    animations = []
    root.toggleAttribute('data-action', action)
    position = index
    const step = trace[index - 1]
    const turn = step?.turn ?? { damage: 0, strength: 0, block: 0, vulnerable: false, energy: maxEnergy }
    const remaining = hp - turn.damage
    const lethal = remaining === 0
    const blocked = index >= strike.play && turn.block >= strike.damage
    get('.ca-energy b').textContent = `${turn.energy} / ${maxEnergy}`
    Array.from(orbs.children).forEach((orb, i) => orb.classList.toggle('ca-lit', i < turn.energy))
    get('.ca-block b').textContent = String(turn.block)
    block.classList.toggle('ca-on', !!turn.block)
    get('.ca-strength b').textContent = `+${turn.strength}`
    get('.ca-strength').classList.toggle('ca-on', !!turn.strength)
    get('.ca-health b').textContent = `${remaining} / ${hp} HP`
    bar.style.setProperty('--ca-life', String(remaining / hp))
    root.classList.toggle('ca-dead', lethal)
    get('.ca-vulnerable').hidden = !turn.vulnerable
    intent.dataset.state = lethal ? 'lethal' : blocked ? 'blocked' : index === strike.play - 1 ? 'warning' : ''
    intent.innerHTML = lethal ? `${icon('swords')}Lethal!` : blocked
      ? `${icon('shield')}Blocked ${strike.damage}!`
      : `${icon('swords')}Hits for ${strike.damage} after play ${strike.play}`

    steps.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i + 1 === index))
      button.classList.toggle('ca-past', i < index)
    })
    cards.forEach((button, i) => {
      const uses = trace.slice(0, index).filter(s => s.choice === i).length
      const total = trace.filter(s => s.choice === i).length
      const selected = step?.choice === i
      button.setAttribute('aria-pressed', String(selected))
      button.classList.toggle('ca-used', uses > 0)
      button.querySelector('.ca-count')!.textContent = uses ? `×${uses}` : ''
      const card = hand[i]
      button.setAttribute('aria-label', `${card.name}, ${card.cost} energy, ${stats(card).join(', ')}. ${uses} of ${total} uses played.`)
    })
    readout.innerHTML = `<span>Play ${index} / ${trace.length}</span> <span>${turn.damage} dmg</span>`
    status.textContent = `${step?.action ?? 'Start'}. ${readout.textContent}. ${remaining} HP, ${turn.energy} energy, ${turn.block} block, ${turn.strength} strength. ${turn.vulnerable ? 'Vulnerable.' : ''} ${intent.textContent}`
    if (lethal) focus(50, 52)
    else if (checkpoint && index === checkpoint) focus(36)
    else if (index === strike.play) focus(44, 47)
    else if (index === trace.length && mode === 'beam') focus(48, 49)
    else if (turn.vulnerable && !trace[index - 2]?.turn?.vulnerable) focus(46)
    else if (turn.strength > (trace[index - 2]?.turn?.strength ?? 0)) focus(45)
    else if (turn.block > (trace[index - 2]?.turn?.block ?? 0)) focus(44)
    else if (index) focus(40, 43)
    else focus(36, 37)
    transport()
    if (action && step) impact(turn.damage - (trace[index - 2]?.turn?.damage ?? 0), lethal)
  }

  function seek(index: number) {
    pause()
    inspect(index, true)
  }

  function show(line: Trace, metric: string, start: number) {
    root.dataset.mode = mode
    trace = line
    hp = mode === 'beam' ? bossHP : opening.max_damage!
    maxEnergy = trace[0].turn!.energy + hand[trace[0].choice].cost
    if (orbs.childElementCount !== maxEnergy) {
      orbs.innerHTML = '<i></i>'.repeat(maxEnergy)
      orbs.classList.toggle('ca-many', maxEnergy > 5)
    }
    get('.ca-health span').textContent = mode === 'beam' ? 'Boss' : 'Enemy'
    get('.ca-result strong').textContent = `${trace.at(-1)!.turn!.damage} damage · ${trace.length} plays`
    get('.ca-metric').textContent = metric
    combo.style.setProperty('--ca-steps', String(trace.length))
    combo.classList.toggle('ca-long', trace.length > 4)
    combo.innerHTML = plaques(trace, hp, checkpoint)
    steps = buttons('.ca-plaque')
    steps.forEach((button, i) => { button.onclick = () => seek(i + 1) })
    inspect(start)
  }

  function branch(i: number, restore: boolean) {
    pause()
    const probe = fork.probeCapsule(1, bytes, i + 1)
    if (!probe.valid) {
      status.textContent = readout.textContent = probe.error
      return
    }
    const line = probe.siblings[0]
    checkpoint = probe.prefix_trace.length
    get('.ca-seal b').textContent = probe.prefix_trace.at(-1)!.action
    select(choices, i)
    show(line.trace, `${line.stats.branches} branches`, checkpoint)
    if (!restore) seek(checkpoint + 1)
    else cue('amberFreeze')
  }

  // Widths share the same hand. Prepare a few witnesses per visible frame so
  // the first slider interaction doesn't pay for sixteen searches at once.
  function prepare(count: number) {
    while (beams.length < count) beams.push(fork.runScenario(1, 1, 0, beams.length + 1))
  }
  let pending = 0
  function warm() {
    pending = 0
    if (!visible || document.hidden || !root.isConnected || beams.length === widths) return
    prepare(Math.min(widths, beams.length + 4))
    if (beams.length < widths) pending = requestAnimationFrame(warm)
  }
  function beam() {
    pause()
    if (!get('.ca-chart').childElementCount) {
      prepare(widths)
      get('.ca-chart').innerHTML = beamPlot(beams)
    }
    const report = beams[slider.valueAsNumber - 1]
    get('.ca-width').textContent = String(report.width)
    get('.ca-beam').style.setProperty('--ca-width', `${100 * (report.width! - 1) / (widths - 1)}%`)
    slider.setAttribute('aria-valuetext', `${report.width}, ${report.max_damage} damage, ${report.stats.pruned} pruned cuts`)
    get('.ca-verdict').textContent = `${report.verdict} · `
    const metric = `${report.stats.pruned} pruned cuts`
    const line = report.trace!
    // Adjacent widths often produce the same witness. Keep the board still
    // across a plateau while the cursor and actual number of cuts change.
    if (root.dataset.mode === 'beam' && position === line.length && trace.length === line.length &&
        readout.firstElementChild && line.every((step, i) => step.choice === trace[i].choice)) {
      get('.ca-metric').textContent = metric
    } else {
      show(line, metric, line.length)
    }
  }

  function changeMode(i: number) {
    pause()
    select(modes, i)
    mode = modes[i].dataset.mode as Mode
    get('.ca-branch').hidden = mode !== 'branch'
    get('.ca-beam').hidden = mode !== 'beam'
    get('.ca-verdict').textContent = ''
    checkpoint = 0
    if (mode === 'branch') branch(0, true)
    else if (mode === 'beam') beam()
    else show(opening.trace!, `BFS · ${opening.stats.branches} branches`, 0)
  }

  modes.forEach((button, i) => {
    button.onclick = () => {
      if (button.dataset.mode !== 'branch') cue('diverterSnap')
      changeMode(i)
    }
  })
  choices.forEach((button, i) => { button.onclick = () => branch(i, false) })
  slider.oninput = beam
  slider.onchange = () => cue('diverterSnap')
  cards.forEach((button, i) => {
    lift(button, reduced)
    button.onclick = () => {
      const next = trace.findIndex((s, j) => s.choice === i && j >= position)
      const index = next >= 0 ? next : trace.findIndex(s => s.choice === i)
      if (index >= 0) seek(index + 1)
      else {
        pause()
        status.textContent = readout.textContent = `${hand[i].name} unused in this combo`
        cue('dropletPlink')
      }
    }
  })
  combo.onkeydown = event => {
    const current = steps.indexOf(event.target as HTMLButtonElement)
    const index = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: trace.length - 1 }[event.key]
    if (index === undefined) return
    event.preventDefault()
    const target = steps[Math.max(0, Math.min(trace.length - 1, index))]
    target.focus()
    target.click()
  }
  function advance() {
    if (!visible || document.hidden || !root.isConnected) return pause()
    timer = position + 1 < trace.length ? window.setTimeout(advance, 1250) : 0
    inspect(position + 1, true)
  }
  play.onclick = () => {
    if (timer) {
      pause()
      cue('diverterSnap')
    } else if (position === trace.length) {
      timer = window.setTimeout(advance, 550)
      inspect(checkpoint)
      cue(checkpoint ? 'amberFreeze' : 'diverterSnap')
    } else advance()
  }
  get('.ca-step').onclick = () => seek(position === trace.length ? checkpoint + 1 : position + 1)
  get('.ca-reset').onclick = () => {
    pause()
    inspect(checkpoint)
    cue(checkpoint ? 'amberFreeze' : 'diverterSnap')
  }

  changeMode(0)
  function visibility() {
    if (pending) cancelAnimationFrame(pending)
    pending = 0
    if (!visible || document.hidden) pause()
    else if (beams.length < widths) pending = requestAnimationFrame(warm)
    if (!root.isConnected) {
      observer.disconnect()
      document.removeEventListener('visibilitychange', visibility)
    }
  }
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    visibility()
  })
  observer.observe(root)
  document.addEventListener('visibilitychange', visibility)
}
