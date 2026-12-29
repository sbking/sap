import protocol from '../../../examples/verify-fork/lease.blood?raw'
import { buttons, choices, cue, el, input, select } from './ui'
import { metrics, type Fork, type Trace } from './runtime'
import { source } from './source'

export function lease(fork: Fork, original: Uint8Array) {
  const focus = source('lease-code', 'lease.blood', protocol, 79, 97)
  const [race, fence, fold] = buttons('protocol')
  const integrity = el('integrity')
  let fenced = false
  let folded = true
  let bytes = original
  let invariant = ''

  function run() {
    // The unfenced search always folds. Strategy 1 exists only for the fenced proof.
    const folding = !fenced || folded
    select([race, fence], Number(fenced))
    fold.disabled = !fenced
    fold.setAttribute('aria-pressed', String(folding))
    fold.textContent = 'State folding: ' + (folding ? 'On' : 'Off')
    el('unfenced').hidden = fenced
    el('proof').hidden = !fenced
    const before = performance.now()
    const report = fork.runScenario(0, Number(fenced), Number(!folding))
    const ms = performance.now() - before
    const { branches, completed, dedup_hits, decisions } = report.stats
    if (report.verdict === 'Violated') invariant = report.reach!.find(row => row.false_hits)!.name
    const status = report.verdict === 'Violated' ? report.verdict + ': ' + invariant : report.verdict
    el('search').innerHTML = `<div class="verdict ${fenced ? 'ok' : 'bad'}">${status}
      <span>WebAssembly · ${ms.toFixed(2)} ms</span></div>` +
      metrics({ branches, completed, dedup_hits, decisions })
    if (fenced) {
      focus(93, 96)
      el('proof').innerHTML = `<table><thead><tr><th>Observation</th><th>True</th><th>False</th></tr></thead>
        <tbody>${report.reach!.map(row => `<tr><td>${row.name}</td><td>${row.true_hits}</td><td>${row.false_hits}</td></tr>`).join('')}</tbody></table>
        <p>${folded ? 'Equivalent states are explored once. Turn folding off to count every completed schedule.' :
        'Every completed schedule is counted separately.'}</p>`
    } else {
      showPrefix()
    }
  }

  function resetProbes() {
    el('write-result').textContent = ''
    el('cancel-result').textContent = ''
  }

  function tokens({ a, b, active, stored }: NonNullable<Trace[number]['lease']>) {
    el('tokens').innerHTML = metrics({ 'A token': a, 'B token': b, 'active lease': active, 'stored token': stored })
  }

  function showPrefix() {
    const probe = fork.probeCapsule(0, bytes)
    if (!probe.valid) throw Error(probe.error)
    const prefix = probe.prefix_trace
    const timeline = el('timeline')
    timeline.replaceChildren()
    for (const name of [...prefix.map(step => step.action), 'Frozen before step ' + (prefix.length + 1)]) {
      const button = document.createElement('button')
      button.textContent = name
      timeline.append(button)
    }
    const lines: Record<string, number> = { acquire: 86, stall: 88, 'TTL expires': 89, write: 94 }
    choices('timeline', i => {
      const step = prefix[Math.min(i, prefix.length - 1)]
      tokens(step.lease!)
      focus(i === prefix.length ? 79 : lines[step.action.slice(2)])
      resetProbes()
      if (timeline.contains(document.activeElement)) cue(i === prefix.length ? 'amberFreeze' : 'dropletPlink')
    }, prefix.length)
  }

  function branch(choice: number) {
    const probe = fork.probeCapsule(0, bytes, choice)
    if (!probe.valid) return notice(probe.error, false)
    const sibling = probe.siblings[0]
    const output = el(choice ? 'cancel-result' : 'write-result')
    const violated = sibling.verdict === 'Violated'
    const n = sibling.stats.decisions
    const frozen = probe.prefix_trace.at(-1)!.lease!
    const final = sibling.trace.at(-1)!.lease!
    output.className = violated ? 'bad' : 'ok'
    const meaning = document.createElement('small')
    meaning.textContent = choice
      ? `A cancelled; newer token ${final.stored} stayed safe.`
      : `Stale token ${final.stored} overwrote newer token ${frozen.stored}.`
    const stored = document.createElement('span')
    stored.textContent = `stored ${final.stored}`
    output.replaceChildren(meaning, `${sibling.verdict}${violated ? ': ' + invariant : ''}\n${n} decision${n === 1 ? '' : 's'} · `, stored)
    focus(choice ? 90 : 96)
    select(buttons('timeline'), probe.prefix_trace.length)
    tokens(frozen)
    cue()
  }

  function notice(message: string, valid: boolean) {
    integrity.className = valid ? 'ok' : 'bad'
    integrity.textContent = message
  }

  race.onclick = () => { fenced = false; run(); cue() }
  fence.onclick = () => { fenced = true; run(); cue() }
  fold.onclick = () => { folded = !folded; run(); cue() }
  el('write').onclick = () => branch(0)
  el('cancel').onclick = () => branch(1)
  el('tamper').onclick = () => {
    const copy = bytes.slice()
    const at = Math.floor(copy.length / 2)
    copy[at] ^= 1
    const probe = fork.probeCapsule(0, copy)
    const hex = (v: number) => v.toString(16).padStart(2, '0')
    notice(`Copy · byte ${at} · ${hex(bytes[at])} → ${hex(copy[at])} · HMAC-SHA256 · ${probe.valid ? 'Accepted' : probe.error}`, probe.valid)
    cue('tamperCrack')
  }
  async function load(file?: File) {
    if (!file) return
    if (file.size > 65536) return notice('InvalidCapsule · 64 KiB maximum', false)
    try {
      const next = new Uint8Array(await file.arrayBuffer())
      const probe = fork.probeCapsule(0, next)
      if (!probe.valid) return notice(probe.error + ' · file rejected', false)
      // A different checkpoint could have entirely different actions at indices 0 and 1.
      if (!probe.choice_label.startsWith('A write|A cancel|') || probe.prefix_trace.length !== 5) {
        return notice('Expected the frozen lease before step 6.', false)
      }
      bytes = next
      showPrefix()
      notice(`Loaded ${bytes.length} B · HMAC-SHA256 verified`, true)
      cue('amberFreeze')
    } catch {
      notice('Could not read the capsule.', false)
    }
  }
  const picker = input('file')
  el('load').onclick = () => picker.click()
  picker.onchange = () => {
    void load(picker.files?.[0])
    picker.value = ''
  }
  const target = el('exchange')
  target.ondragover = e => {
    e.preventDefault()
    target.classList.add('drag')
  }
  target.ondragleave = () => target.classList.remove('drag')
  target.ondrop = e => {
    e.preventDefault()
    target.classList.remove('drag')
    void load(e.dataTransfer?.files[0])
  }
  run()
}
