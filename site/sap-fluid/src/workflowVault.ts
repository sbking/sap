import migration from '../../../examples/durable-workflow/main.blood?raw'
import { cue, select } from './ui'
import { source } from './source'
import './vaults.css'

const steps = [
  { label: 'Start & wait', short: 'Wait', lines: [8, 9], detail: 'Compare two migration plans? Approval #1 is sealed on disk.' },
  { label: 'Reopen & approve', short: 'Approve', lines: [10, 10], detail: 'Reopened and approved. The restored continuation reaches strategy #2.' },
  { label: 'Fork two plans', short: 'Fork', lines: [11, 17], detail: 'Both plans start from strategy #2. Compare their effects on writes.' },
  { label: 'Promote concurrent plan', short: 'Promote', lines: [15, 16], detail: 'Branch #4 wins. The other branch stays in the history as abandoned.' },
  { label: 'Test rejections', short: 'Test', lines: [0, 0], detail: 'Try the same approval again or read the checkpoint with a different key.' },
]

const marks = {
  seal: 'M40 49V39a10 10 0 0 1 20 0v10M34 47h32v24H34zM50 56v6',
  check: 'M32 49l12 12 24-25',
  fork: 'M50 30v11c0 12-15 9-15 19M50 41c0 12 15 9 15 19M27 56l8 9 8-9M57 56l8 9 8-9',
  stop: 'M43 35v30M57 35v30',
  concurrent: 'M34 40h32l-9-9M66 60H34l9 9',
  abandoned: 'M37 37l26 26M63 37L37 63',
}

// A faceted amber lens set into a fluted metal collar. The same die cuts
// the checkpoint, fork and branch ends, with different engraved marks.
function lens(kind: keyof typeof marks, tone: string) {
  return `<div class="wv-lens" data-tone="${tone}" aria-hidden="true">
    <svg viewBox="0 0 100 100">
      <circle cx="50" cy="50" r="47" stroke="#090807" stroke-width="4" fill="#2c231a"/>
      <circle cx="50" cy="50" r="45" stroke="url(#wv-bronze)" stroke-width="4" fill="#191713"/>
      <circle cx="50" cy="50" r="40" stroke="#d2aa70" stroke-width="4" stroke-dasharray="1 4.24" fill="none"/>
      <circle cx="50" cy="50" r="36" stroke="url(#wv-bronze)" stroke-width="2" fill="#140d08"/>
      <polygon points="50,16 74,26 84,50 74,74 50,84 26,74 16,50 26,26" fill="currentColor"/>
      <polygon points="50,16 74,26 84,50 74,74 50,84 26,74 16,50 26,26" fill="url(#wv-cut)"/>
      <polygon points="26,26 50,16 74,26 66,32 51,25 32,36 16,50" fill="#fffae293"/>
      <polygon points="74,26 84,50 74,74 66,64 75,48" fill="#130b027a"/>
      <polygon points="26,74 50,84 74,74 66,64 50,77 35,65" fill="#fffcdd66"/>
      <path d="${marks[kind]}" fill="none" stroke="#21130c" stroke-width="6" stroke-linejoin="round"/>
      <path d="M28 29L48 21M67 71l-13 6" stroke="#fffada" opacity=".8" stroke-width="1.4"/>
    </svg>
  </div>`
}

function graph(stage: number) {
  const opened = stage >= 1, forked = stage >= 2, promoted = stage >= 3
  const routes = [
    opened ? 'gold' : 'dry',
    promoted ? 'stone' : forked ? 'risk' : 'dry',
    promoted ? 'green' : forked ? 'safe' : 'dry',
  ]
  if (promoted) routes.push('green')
  return `<div class="wv-machine">
    <svg class="wv-inlay" aria-hidden="true">
      <defs>
        <linearGradient id="wv-bronze" x2=".4" y2="1">
          <stop stop-color="#ffe2a7"/><stop offset=".38" stop-color="#85572b"/><stop offset=".64" stop-color="#3a261a"/><stop offset="1" stop-color="#ca995b"/>
        </linearGradient>
        <linearGradient id="wv-risk" x2="0" y2="1">
          <stop stop-color="#ffb839"/><stop offset="1" stop-color="#ff7254"/>
        </linearGradient>
        <linearGradient id="wv-safe" x2="0" y2="1">
          <stop stop-color="#ffb839"/><stop offset="1" stop-color="#66e6a0"/>
        </linearGradient>
        <linearGradient id="wv-cut" x2=".35" y2="1">
          <stop stop-color="#fff4bb" stop-opacity=".8"/><stop offset=".35" stop-color="#fff" stop-opacity=".04"/>
          <stop offset=".7" stop-color="#260e08" stop-opacity=".22"/><stop offset="1" stop-color="#fff7b9" stop-opacity=".64"/>
        </linearGradient>
      </defs>
      ${routes.map((tone, index) => `<g data-tone="${tone}" style="--wv-delay:${index === 0 ? 0 : index === 3 ? 360 : 130}ms">
        <path class="wv-rim"/><path class="wv-groove"/>
        <path class="wv-thread" pathLength="1"/>
      </g>`).join('')}
    </svg>
    <div class="wv-checkpoint">
      <span>approval #1</span>${lens(opened ? 'check' : 'seal', 'gold')}
      <strong>${opened ? 'Approved' : 'Sealed'}</strong>
    </div>
    <div class="wv-strategy">
      <span>strategy #2</span>${lens('fork', opened ? 'gold' : 'dry')}
      <strong>${promoted ? '#4 promoted' : forked ? 'Forked' : opened ? 'Restored' : 'Pending'}</strong>
    </div>
    <div class="wv-west">${lens(promoted ? 'abandoned' : 'stop', promoted ? 'stone' : forked ? 'risk' : 'dry')}</div>
    <div class="wv-east">${lens(promoted ? 'check' : 'concurrent', promoted ? 'green' : forked ? 'safe' : 'dry')}</div>
    ${promoted ? '<div class="wv-trunk" aria-hidden="true">✓</div>' : ''}
  </div>
  <div class="wv-branches">
    <div data-tone="${promoted ? 'stone' : forked ? 'risk' : 'dry'}">
      <strong>${forked ? '#3 ' : ''}Blocking</strong>
      <span>${promoted ? 'Abandoned' : forked ? 'Blocks writes' : 'Pending'}</span>
      ${forked ? '<p>Build the index in one transaction.' + (promoted ? ' Blocks writes during the build.' : '') + '</p>' : ''}
    </div>
    <div data-tone="${forked ? 'green' : 'dry'}">
      <strong>${forked ? '#4 ' : ''}Concurrent</strong>
      <span>${promoted ? 'Completed' : forked ? 'Keeps writes open' : 'Pending'}</span>
      ${forked ? '<p>Build concurrently, verify, then switch reads.' + (promoted ? ' Keeps writes open.' : '') + '</p>' : ''}
    </div>
  </div>`
}

// Use screen coordinates for the curved runs. Stretching an SVG with
// non-scaling strokes changes the distance travelled by a dash in Chromium.
function route(inlay: SVGSVGElement, width: number) {
  const x = width / 2, left = width * .24, right = width * .76
  const fork = (end: number) => `M${x} 155 C${x} 218 ${end} 168 ${end} 264`
  const paths = [
    `M${x} 52V155`, fork(left), fork(right),
    `M${right} 264 C${x} 264 ${right} 300 ${x} 300`,
  ]
  inlay.querySelectorAll('g').forEach((group, i) => {
    for (const path of group.querySelectorAll('path')) path.setAttribute('d', paths[i])
  })
}

const probes = [
  { label: 'Replay approval #1', error: 'AlreadyConsumed', lines: [55, 61], rejection: 59 },
  { label: 'Open with wrong key', error: 'Tampered', lines: [71, 77], rejection: 75 },
]

// The outcomes are asserted in examples/durable-workflow/main_tests.blood.
export function mountWorkflowVault(host: HTMLElement, codeHost: HTMLElement): void {
  host.innerHTML = `<div class="wv-vault">
    <div class="wv-header">
      <svg class="wv-lock" viewBox="0 0 40 46" aria-hidden="true">
        <path d="M10 21V14a10 10 0 0 1 20 0v7" fill="none" stroke="#f2c488" stroke-width="4"/>
        <rect x="3" y="20" width="34" height="23" rx="2" fill="url(#wv-bronze)" stroke="#f8d28f"/>
        <circle cx="20" cy="30" r="4" fill="#1a100a"/><rect x="18" y="30" width="4" height="8" fill="#1a100a"/>
      </svg>
      <div class="wv-db">migration.db<span></span></div>
      <div class="wv-hmac"><svg viewBox="0 0 36 40" aria-hidden="true">
        <path d="M18 2L33 8V18Q33 30 18 38Q3 30 3 18V8Z" fill="#281f14" stroke="currentColor" stroke-width="2"/>
        <path d="M10 18l6 6 10-12" stroke="currentColor" stroke-width="3" fill="none"/>
        <path class="wv-crack" d="M22 1L13 14L20 17L12 30L16 31L13 38" stroke="#ff7b71" stroke-width="4" fill="none"/>
      </svg>HMAC-SHA256</div>
    </div>
    <div class="wv-steps" role="group" aria-label="Recorded migration">
      ${steps.map(({ label, short }, i) => `<button aria-label="${i + 1}. ${label}"><b>${i + 1}</b><span>${label}</span><span>${short}</span></button>`).join('')}
    </div>
    <div class="wv-story" role="status"></div>
    <div class="wv-graph"></div>
    <div class="wv-probes" hidden>
      ${probes.map(({ label }) => `<div><button>${label}</button><output aria-live="polite"></output></div>`).join('')}
    </div>
    <p class="wv-disclosure">This walkthrough replays the recorded trace of <code>examples/durable-workflow/main.blood</code>, because <code>pkg/bsqlite</code> persists natively to disk rather than running inside freestanding WebAssembly.</p>
  </div>`
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => host.querySelector<T>(selector)!
  const buttons = [...host.querySelectorAll<HTMLButtonElement>('.wv-steps button')]
  const faults = get('.wv-probes')
  const header = get('.wv-header')
  const database = get('.wv-db span')
  const diagram = get('.wv-graph')
  let width = 0
  new ResizeObserver(([entry]) => {
    width = entry.contentRect.width
    route(diagram.querySelector('svg')!, width)
  }).observe(diagram)
  codeHost.replaceChildren()
  const highlight = source(codeHost, 'main.blood · Migration.run', migration, 6, 19)

  function clearDetail() {
    for (const figure of codeHost.querySelectorAll('figure + figure')) figure.remove()
  }
  function replay(i: number) {
    const { label, lines, detail } = steps[i]
    select(buttons, i)
    clearDetail()
    highlight(lines[0], lines[1])
    header.toggleAttribute('data-open', i > 0)
    header.removeAttribute('data-rejected')
    database.textContent = i ? 'OPEN' : 'CLOSED'
    get('.wv-story').innerHTML = `<strong><span>${label}</span><span>Index orders by customer</span></strong><p>${detail}</p>`
    diagram.innerHTML = graph(i)
    route(diagram.querySelector('svg')!, width)
    faults.hidden = i !== 4
    if (i === 0) {
      source(codeHost, 'main.blood · request_approval', migration, 24, 32)(26, 29)
    } else if (i < 4) {
      const compare = source(codeHost, 'main.blood · compare', migration, 34, 45)
      if (i === 1) compare(36, 38)
      if (i === 2) compare(42, 43)
      if (i === 3) compare(44)
    }
    for (const output of faults.querySelectorAll('output')) output.textContent = ''
  }
  buttons.forEach((button, i) => {
    button.onclick = () => {
      cue(i === 0 ? 'amberFreeze' : i === 3 ? 'slideThunk' : 'diverterSnap')
      replay(i)
    }
  })
  faults.querySelectorAll('button').forEach((button, i) => {
    button.onclick = () => {
      const probe = probes[i]
      cue('tamperCrack')
      button.nextElementSibling!.textContent = probe.error
      if (i === 1) header.setAttribute('data-rejected', '')
      clearDetail()
      const focus = source(codeHost, 'main.blood · ' + probe.error, migration, probe.lines[0], probe.lines[1])
      focus(probe.rejection)
      if (matchMedia('(prefers-reduced-motion: no-preference)').matches) {
        const target = i === 0 ? get('.wv-checkpoint .wv-lens') : get('.wv-hmac')
        target.animate({ translate: ['0', '-6px', '5px', '-2px', '0'] }, { duration: 330 })
        button.animate({ translate: ['0', '0 -5px', '0 4px', '0'] }, { duration: 285 })
      }
    }
  })
  replay(0)
}
