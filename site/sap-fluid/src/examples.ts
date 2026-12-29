import choice from '../../../examples/effects/choice.blood?raw'
import closed from '../../../examples/effects/closed.blood?raw'
import amber from '../../../examples/effects/amber.blood?raw'
import migration from '../../../examples/durable-workflow/main.blood?raw'
import { choices, cue, el } from './ui'
import { source } from './source'

function frame(x: number, y: number, label: string, detail: string, type = '') {
  return `<g class="${type}" transform="translate(${x},${y})">
    <rect x="8" y="-8" width="142" height="56" rx="5"/>
    <rect x="4" y="-4" width="142" height="56" rx="5"/>
    <rect width="142" height="56" rx="5"/>
    <text x="71" y="24">${label}</text><text x="71" y="43">${detail}</text>
  </g>`
}

export function effects() {
  source('effects-code', 'choice.blood', choice, 3, 5)
  const resume = source('effects-code', 'closed.blood', closed, 47, 49)
  const freeze = source('effects-code', 'amber.blood', amber, 14, 19)
  const operations = [
    {
      top: frame(338, 29, 'clone', 'false → run', 'good'),
      bottom: frame(338, 155, 'k', 'suspended', 'held'),
      caption: 'A clone resumes with false. The handler still owns k.',
    },
    {
      top: frame(338, 92, 'k → run', 'true', 'good'),
      caption: 'The original frame resumes with true. The handler has consumed k.',
    },
    {
      top: frame(338, 92, 'defer', 'cleanup', 'stop'),
      caption: 'The frame runs its deferred cleanup and releases its values.',
    },
    {
      top: `<g class="good" transform="translate(330,28)">
        <text x="80" y="2">[u8]</text>
        ${Array.from({ length: 8 }, (_, i) => `<rect x="${i * 20}" y="14" width="17" height="25" rx="2"/>`).join('')}
        <text x="80" y="61">HMAC-SHA256</text></g>`,
      bottom: frame(338, 155, 'k', 'suspended', 'held'),
      caption: 'to_bytes borrows k. from_bytes restores an independent frame from the authenticated bytes.',
    },
  ]
  choices('operations', i => {
    const op = operations[i]
    const path = op.bottom ? 'M245 120C276 120 267 57 305 57H329M245 120C276 120 267 183 305 183H329' : 'M245 120H329'
    el('tree').innerHTML = `<svg viewBox="0 0 520 240" aria-hidden="true">
      <path d="M25 120H233"/><circle cx="26" cy="120" r="4"/>
      ${frame(50, 92, 'Choice.flip()', 'suspend → k')}
      <path class="branch" d="${path}"/>
      <circle class="joint" cx="239" cy="120" r="8"/>
      <g class="result">${op.top}${op.bottom ?? ''}</g>
    </svg><p>${op.caption}</p>`
    resume([48, 49, 47, 0][i])
    freeze(i === 3 ? 15 : 0, i === 3 ? 19 : 0)
    cue(i === 3 ? 'amberFreeze' : 'diverterSnap')
  })
}

// The recorded output is also asserted by examples/durable-workflow/main_tests.blood.
export function workflow() {
  const focus = source('workflow-code', 'main.blood · Migration.run', migration, 6, 19)
  const steps = [[8, 9], [10, 10], [11, 17], [15, 16], [0, 0]]
  choices('steps', i => {
    const promoted = i >= 3
    const fork = `<div class="plans">
        <p class="${promoted ? 'bad' : ''}"><b>#3 ${promoted ? 'Abandoned' : 'Blocking'}</b>
          Build the index in one transaction. Blocks writes during the build.</p>
        <p class="${promoted ? 'ok' : ''}"><b>#4 ${promoted ? 'Completed' : 'Concurrent'}</b>
          Build concurrently, verify, then switch reads. Keeps writes open.</p>
      </div>`
    el('history').innerHTML = `
      <div class="record"><b>migration.db · ${i ? 'reopened' : 'closed'}</b>Index orders by customer</div>
      <p>approval #1 &nbsp; Compare two migration plans?</p>
      ${i ? '<p class="ok">Reopened and approved. Comparing plans from strategy #2.</p>' : ''}
      ${i >= 2 ? fork : ''}
      ${i === 4 ? '<p class="bad">Second approval rejected (AlreadyConsumed).</p><p class="bad">Another key cannot read the history (Tampered).</p>' : ''}`
    focus(...steps[i] as [number, number])
    cue(i === 4 ? 'tamperCrack' : i === 3 ? 'slideThunk' : i === 0 ? 'amberFreeze' : 'diverterSnap')
  })
}
