import protocol from '../../../examples/verify-fork/lease.blood?raw'
import type { Fork, Report, Trace } from './runtime'
import { inspector } from './capsule'
import { source } from './source'
import { buttons, cue, el, select } from './ui'

type Lease = NonNullable<Trace[number]['lease']>

function proof(report: Report, schedules: number) {
  const { completed, dedup_hits } = report.stats
  const rows = report.reach!
  const failures = rows.find(row => row.name === 'no_stale_write')!.false_hits
  return `<h4 class="good">${report.verdict}: ${schedules} schedules, ${failures} violations</h4>
    <p>Storage rejects tokens below the last accepted token, even if the old client wakes up and writes.</p>
    <div class="observations">
      ${rows.map(({ name, true_hits, hits }) => `<div>
        <div><code>${name}</code><span>${true_hits} / ${hits}</span></div>
        <meter min="0" max="${hits}" value="${true_hits}" aria-label="${name}"></meter>
      </div>`).join('')}
    </div>
    <p>Each bar shows the share of true observations. The first check runs on every write. The other two run at the end of a schedule.</p>
    <p class="legend">${dedup_hits ? `${completed} paths completed with equivalent states folded. The full run covers ${schedules} schedules.` :
      'All schedules explored. Turn on state folding to skip equivalent states.'}</p>`
}

export function mountLease(fork: Fork, original: Uint8Array) {
  const saved = fork.probeCapsule(0, original)
  if (!saved.valid) throw new Error(saved.error)
  let bytes = original
  const prefix = saved.prefix_trace
  const frozen = prefix.at(-1)!.lease!
  const panel = el('schedule')
  const drawer = el('inspector') as HTMLDetailsElement
  const code = el('lease-code')
  code.innerHTML = '<div id="race-source"></div><div id="proof-source" hidden></div>'
  const focus = source(el('race-source'), 'lease.blood', protocol, 79, 105)
  const fence = source(el('proof-source'), 'lease.blood', protocol, 91, 110)
  panel.innerHTML = `<div class="controls" id="modes">
      <button>Find the race (Unfenced)</button><button>Turn on fencing tokens</button>
      <button role="switch" id="fold"></button>
    </div>
    <div id="stats" role="status"></div>
    <div id="race">
      <div id="actors"></div>
      <div id="events"></div>
      <div id="probes" class="controls"><button>Try A writes</button><button>Try A cancels</button></div>
      <div id="outcome" role="status"></div>
    </div>
    <div id="proof" hidden></div>`
  const [unfenced, fenced, fold] = buttons('modes')
  const probes = buttons('probes')
  const outcome = el('outcome')
  const events = [
    `A acquires lock (token ${frozen.a})`, 'A stalls', 'A’s TTL expires',
    `B acquires lock (token ${frozen.b})`, `B writes token ${frozen.stored} to storage`,
    'Frozen before A wakes up',
  ]
  el('events').innerHTML = events.map((label, i) =>
    `<button><span>${i + 1}</span>${label}</button>`).join('')
  const steps = buttons('events')
  function actors(state: Lease) {
    const values = [
      state.a ? `Token ${state.a}` : 'Waiting',
      state.active ? (state.active === state.a ? 'Held by A' : 'Held by B') : 'Free',
      state.b ? `Token ${state.b}` : 'Waiting',
      state.stored ? `Token ${state.stored}` : 'Empty',
    ]
    el('actors').innerHTML = ['Client A', 'Lock', 'Client B', 'Storage'].map((name, i) =>
      `<div>${name}<strong>${values[i]}</strong></div>`).join('')
  }
  function seek(i: number) {
    select(steps, i)
    select(probes, -1)
    actors(prefix[i]?.lease ?? frozen)
    focus(...[[83, 84, 85, 86], [88], [89], [83, 84, 85, 86], [94], [79]][i])
    outcome.className = ''
    outcome.textContent = `Resume decision 6 from the ${bytes.length}-byte capsule.`
  }
  steps.forEach((step, i) => step.onclick = () => { seek(i); cue() })
  probes.forEach((button, i) => button.onclick = () => {
    const response = fork.probeCapsule(0, bytes, i)
    if (!response.valid) {
      outcome.textContent = response.error
      outcome.className = 'bad'
      return
    }
    const branch = response.siblings[0]
    const final = branch.trace.at(-1)!.lease!
    const failed = branch.verdict === 'Violated'
    select(steps, 5)
    select(probes, i)
    actors(final)
    focus(...(failed ? [94, 96] : [90]))
    outcome.className = failed ? 'bad' : 'good'
    outcome.innerHTML = failed ?
      `<strong>VIOLATED: no_stale_write</strong>Token ${final.stored} overwrote token ${frozen.stored}.` :
      `<strong>Safe</strong>Token ${final.stored} kept. B releases the lock.`
    cue()
  })
  let folded = false
  let schedules = 0
  function run(protectedWrites: boolean) {
    const folding = !protectedWrites || folded
    const start = performance.now()
    const report = fork.runScenario(0, Number(protectedWrites), Number(!folding))
    const elapsed = performance.now() - start
    const { branches, dedup_hits, completed } = report.stats
    el('stats').textContent = `${branches} branches · ${dedup_hits} folded · ${elapsed.toFixed(2)} ms in Wasm`
    select([unfenced, fenced], Number(protectedWrites))
    fold.disabled = !protectedWrites
    fold.title = protectedWrites ? 'Skip equivalent states' : 'The unfenced Wasm search always folds equivalent states.'
    fold.setAttribute('aria-checked', String(folding))
    fold.textContent = 'State folding: ' + (folding ? 'On' : 'Off')
    el('race').hidden = el('race-source').hidden = drawer.hidden = protectedWrites
    el('proof').hidden = el('proof-source').hidden = !protectedWrites
    if (protectedWrites) {
      if (!folding) schedules = completed
      el('proof').innerHTML = proof(report, schedules)
      fence(93, 96, [108, 109])
    } else {
      seek(5)
    }
  }
  unfenced.onclick = () => { run(false); cue() }
  fenced.onclick = () => { run(true); cue() }
  fold.onclick = () => { folded = !folded; run(true); cue() }
  drawer.addEventListener('toggle', () => {
    if (drawer.open && !el('reader').childElementCount) {
      inspector(fork, original, saved, next => { bytes = next; seek(5) })
    }
  })
  run(false)
}
