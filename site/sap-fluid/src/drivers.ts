import deck from '../../../examples/verify-fork/deck.blood?raw'
import maps from '../../../examples/verify-fork/dungeon.blood?raw'
import { buttons, choices, cue, el, input } from './ui'
import { capsule, type Fork, type Layout, type Report, type Trace } from './runtime'
import { source } from './source'

export function combat(fork: Fork) {
  const focus = source('deck-code', 'deck.blood', deck, 36, 52)
  const width = input('width')
  let opening: Report

  function render(trace: Trace, status: string, hp: number) {
    const damage = trace.at(-1)!.turn!.damage
    el('turns').innerHTML = `
      <div class="verdict ${damage >= hp ? 'ok' : ''}">${damage} damage · ${trace.length} cards<span>${status}</span></div>
      <table><thead><tr><th>Play</th><th>Energy</th><th>Block</th><th>Strength</th><th>Damage</th></tr></thead>
        <tbody>${trace.map(({ action, turn }, i) => `
          <tr><td>${i + 1}. ${action}</td><td>${turn!.energy}</td><td>${turn!.block}</td><td>${turn!.strength}</td>
            <td style="--damage:${100 * turn!.damage / hp}%">${turn!.damage}</td></tr>`).join('')}
        </tbody>
      </table>`
  }
  function beam() {
    const report = fork.runScenario(1, 1, 0, width.valueAsNumber)
    el('beam').querySelector('output')!.textContent = String(report.width)
    render(report.trace!, `${report.verdict} · ${report.stats.pruned} pruned cuts`, 110)
    focus(48, 49)
  }
  width.oninput = beam
  choices('combat', mode => {
    el('beam').hidden = mode !== 2
    el('rally').hidden = mode !== 1
    if (mode === 0) {
      opening = fork.runScenario(1)
      render(opening.trace!, `BFS · ${opening.stats.branches} branches`, 47)
      focus(50, 52)
    } else if (mode === 1) {
      const bytes = capsule(opening)
      choices('rally', i => {
        const probe = fork.probeCapsule(1, bytes, i + 1)
        if (!probe.valid) {
          el('turns').textContent = probe.error
          return
        }
        const line = probe.siblings[0]
        render(line.trace, `After ${probe.prefix_trace[0].action} · ${line.stats.branches} branches`, 47)
        focus(36)
        cue()
      })
    } else {
      beam()
    }
  })
}

const rooms = [[11, 11], [39, 11], [67, 11], [11, 37], [39, 37], [67, 37], [105, 37]]

// Walk only the edges reported for this layout. The exit is a separate edge.
function flood(edges: number[][]) {
  const reached = new Set([0])
  for (const room of reached) {
    for (const [a, b] of edges) {
      if (a === room) reached.add(b)
      if (b === room) reached.add(a)
    }
  }
  return reached
}

function plan(layout: Layout, door: number[], open = false) {
  const seen = flood(open ? [...layout.edges, door] : layout.edges)
  const passage = ([a, b]: number[]) => `M${rooms[a]}L${rooms[b]}`
  const svg = `<svg viewBox="0 0 116 48" aria-hidden="true">
    <path d="${layout.edges.map(passage).join('')}"/>
    <path class="${open ? '' : 'locked'}" d="${passage(door)}"/>
    ${rooms.map(([x, y], i) => {
      const label = i === layout.key ? 'K' : i === 0 ? 'S' : i === door[1] ? 'E' : ''
      const r = label ? 10 : 5
      return `<g transform="translate(${x},${y})">
        <rect class="${seen.has(i) ? label ? 'room' : 'visited' : 'unseen'}" x="-${r}" y="-${r}" width="${2 * r}" height="${2 * r}" rx="2"/>
        <text y="5">${label}</text></g>`
    }).join('')}
    <text x="86" y="30">D</text>
  </svg>`
  return { svg, count: seen.size }
}

function layouts(report: Report) {
  const all = report.layouts!
  const door = report.door!
  const sampled = report.seed !== undefined
  el('draws').innerHTML = `<div class="verdict ${sampled ? '' : 'ok'}">${report.verdict} · ${report.accepted} ${sampled ? 'accepted' : 'layouts'}
    <span>${sampled ? 'Seed ' + report.seed : report.stats.dedup_hits + ' folded'} · ${report.rejected} rejected</span></div>`
  el('plans').innerHTML = all.map(layout => `<button aria-label="Layout ${layout.id}">${plan(layout, door).svg}</button>`).join('')
  if (!all.length) {
    el('inspect').textContent = 'No accepted layouts for this seed.'
    return
  }
  const initial = sampled ? all.findIndex(layout => layout.id === report.last_layout) : 0
  choices('plans', i => {
    const layout = all[i]
    const locked = plan(layout, door)
    const open = plan(layout, door, true)
    el('inspect').innerHTML = `
      <div><div>Layout ${layout.id}</div><div>Key in room ${layout.key}</div>
        ${sampled ? '<div>Draws: ' + layout.hits + '</div>' : ''}</div>
      <div>${locked.svg}Locked · ${locked.count}/${rooms.length}</div>
      <div>${open.svg}Unlocked · ${open.count}/${rooms.length}</div>`
    if (el('plans').contains(document.activeElement)) cue('dropletPlink')
  }, Math.max(initial, 0))
}

export function dungeon(fork: Fork) {
  source('dungeon-code', 'dungeon.blood', maps, 31, 35)
  const focus = source('dungeon-code', 'dungeon.blood', maps, 40, 55)
  const seed = input('seed')
  const max = 0xffff_ffff_ffff_ffffn
  const [previous, next] = buttons('sampling')
  function sample() {
    const value = /^\d{1,20}$/.test(seed.value) ? BigInt(seed.value) : -1n
    const invalid = value < 0n || value > max
    seed.setAttribute('aria-invalid', String(invalid))
    previous.disabled = invalid || value === 0n
    next.disabled = invalid || value === max
    el('seed-error').textContent = invalid ? 'Enter an integer from 0 to ' + max + '.' : ''
    if (invalid) {
      for (const id of ['plans', 'draws', 'inspect']) el(id).replaceChildren()
      return
    }
    layouts(fork.runScenario(2, 1, 0, value))
  }
  seed.oninput = sample
  previous.onclick = () => { seed.value = String(BigInt(seed.value) - 1n); sample() }
  next.onclick = () => { seed.value = String(BigInt(seed.value) + 1n); sample() }
  choices('generation', mode => {
    el('sampling').hidden = mode !== 1
    if (mode === 1) sample()
    else layouts(fork.runScenario(2))
    focus(mode === 1 ? 53 : 54)
  })
}
