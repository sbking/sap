import deck from '../../../examples/verify-fork/deck.blood?raw'
import maps from '../../../examples/verify-fork/dungeon.blood?raw'
import { buttons, choices, cue, el, input } from './ui'
import { capsule, type Fork, type Layout, type Report, type Trace } from './runtime'
import { source } from './source'

function cardEffect(card: NonNullable<Report['hand']>[number]) {
  const effects = []
  if (card.damage) effects.push((card.hits > 1 ? card.damage + '×' + card.hits : card.damage) + ' dmg')
  if (card.strength) effects.push('+' + card.strength + ' str')
  if (card.block) effects.push('+' + card.block + ' blk')
  if (card.expose) effects.push('+50% vuln')
  return effects.join(', ')
}

function playEffect(trace: Trace, i: number, hp: number) {
  const turn = trace[i].turn!
  const before = trace[i - 1]?.turn
  const effects = []
  for (const [key, unit] of [['damage', 'dmg'], ['strength', 'str'], ['block', 'blk']] as const) {
    const delta = turn[key] - (before?.[key] ?? 0)
    if (delta) effects.push('+' + delta + ' ' + unit)
  }
  if (turn.vulnerable && !before?.vulnerable) effects.push('vuln')
  const outcome = turn.damage >= hp ? ' (lethal)' : i === 2 && turn.block >= 8 ? ' (survives 8 hit)' : ''
  return effects.join(', ') + outcome
}

export function combat(fork: Fork) {
  const focus = source('deck-code', 'deck.blood', deck, 36, 52)
  const width = input('width')
  let opening: Report

  function render(report: Report, status: string, trace = report.trace!) {
    const hp = report.width ? 110 : 47
    const goal = report.width
      ? 'maximize dmg vs 110 HP in 10 energy. Enemy hits for 8 after play 3.'
      : 'deal 47 dmg in 5 energy. Enemy hits for 8 after play 3 (block 8+ or win first).'
    const damage = trace.at(-1)!.turn!.damage
    el('turns').innerHTML = `
      <p class="goal"><strong>Goal:</strong> ${goal}</p>
      <ul class="hand" aria-label="Reusable hand">${report.hand!.map(card => `
        <li><b>${card.name}</b> <span>${card.cost}E</span><small>${cardEffect(card)}</small></li>`).join('')}
      </ul>
      <div class="verdict ${damage >= hp ? 'ok' : ''}">${damage} damage · ${trace.length} cards<span>${status}</span></div>
      <table><thead><tr><th>Play</th><th>Energy</th><th>Block</th><th>Strength</th><th>Damage</th></tr></thead>
        <tbody>${trace.map(({ action, turn }, i) => `
          <tr><td><b>${i + 1}. ${action}</b><small>${playEffect(trace, i, hp)}</small></td>
            <td>${turn!.energy}</td><td>${turn!.block}</td><td>${turn!.strength}</td>
            <td style="--damage:${100 * turn!.damage / hp}%">${turn!.damage}</td></tr>`).join('')}
        </tbody>
      </table>`
  }
  function beam() {
    const report = fork.runScenario(1, 1, 0, width.valueAsNumber)
    el('beam').querySelector('output')!.textContent = String(report.width)
    render(report, `${report.verdict} · ${report.stats.pruned} pruned cuts`)
    focus(48, 49)
  }
  width.oninput = beam
  choices('combat', mode => {
    el('beam').hidden = mode !== 2
    el('rally').hidden = mode !== 1
    if (mode === 0) {
      opening = fork.runScenario(1)
      render(opening, `BFS · ${opening.stats.branches} branches`)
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
        render(opening, `After ${probe.prefix_trace[0].action} · ${line.stats.branches} branches`, line.trace)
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
      <div>${open.svg}Unlocked · ${open.count}/${rooms.length}</div>
      <p><b>S</b> Start · <b>K</b> Key · <b>D</b> Locked door · <b>E</b> Exit. Must reach K while D is locked, then reach all ${rooms.length} rooms.</p>`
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
