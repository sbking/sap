// Share the native example's loader, including its JSDoc types, bounded allocation,
// post-growth memory views and freestanding module check.
import { loadFork } from '../../../examples/verify-fork-web/loader.mjs'

export type Fork = Awaited<ReturnType<typeof loadFork>>
export type Report = ReturnType<Fork['runScenario']>
export type Trace = NonNullable<Report['trace']>
export type Layout = NonNullable<Report['layouts']>[number]

async function asset(name: string) {
  const response = await fetch(import.meta.env.BASE_URL + 'wasm/' + name)
  if (!response.ok) throw Error(name)
  return response.arrayBuffer()
}

export async function loadRuntime() {
  const [fork, capsule] = await Promise.all([
    asset('sap_fork.wasm').then(loadFork),
    asset('lease.capsule'),
  ])
  return { fork, bytes: new Uint8Array(capsule) }
}

export function capsule(report: Report) {
  const hex = report.capsule_hex!
  return Uint8Array.from(hex.match(/../g)!, pair => parseInt(pair, 16))
}

export function metrics(values: Record<string, number | string>) {
  return '<dl class="metrics">' + Object.entries(values)
    .map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('') + '</dl>'
}
