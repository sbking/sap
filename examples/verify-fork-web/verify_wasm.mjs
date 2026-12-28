import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadFork } from './loader.mjs'

// The repository workspace excludes examples. Both targets need the same
// package, std, verify and stage compiler for the continuation fingerprint.
function build(out) {
    const root = fileURLToPath(new URL('../../', import.meta.url))
    const stage = mkdtempSync(join(tmpdir(), 'fork-build-'))
    const cwd = join(stage, 'source')
    const env = { ...process.env, BLOOD_STD_STORE: '0', BLOOD_DB: join(stage, 'db') }
    const blood = (...args) => execFileSync(env.BLOOD || 'blood', args, { cwd, env, stdio: 'inherit' })
    try {
        const members = ['std', 'pkg/verify', 'examples/verify-fork-web']
        for (const path of members) cpSync(join(root, path), join(cwd, path), { recursive: true })
        writeFileSync(join(cwd, 'workspace.blood'), 'Workspace { members: ' + JSON.stringify(members) + ' }\n')
        mkdirSync(out, { recursive: true })
        blood('--version')
        blood('load', '--stage-only', '.')
        blood('build', '--release', 'verify_fork_web.root', '--cdylib', '--target',
            'wasm32-unknown-unknown', '-o', join(out, 'sap_fork.wasm'))
        blood('build', '--release', 'verify_fork_web.main', '-o', join(out, 'sap-fork'))
    } finally {
        rmSync(stage, { recursive: true, force: true })
    }
}

const [arg, path] = process.argv.slice(2)
const out = resolve((arg === '--build' ? path : arg) ?? '.')
if (arg === '--build') build(out)
const wasmPath = join(out, 'sap_fork.wasm')
const cli = join(out, 'sap-fork')
const bytes = readFileSync(wasmPath)
const mod = await WebAssembly.compile(bytes)
assert.deepEqual(WebAssembly.Module.imports(mod), [])
const { exports: abi } = await WebAssembly.instantiate(mod)
assert.ok(abi.memory instanceof WebAssembly.Memory)
assert.equal(abi.sap_fork_root(0), 1)
const tiny = abi.blood_alloc(1, 16)
try {
    assert.equal(abi.sap_fork_run(0, 0, 0, 0n, tiny, 1), -2)
    assert.equal(abi.sap_fork_probe_capsule(0, 0, 0, 0, tiny, 1), -2)
} finally {
    abi.blood_free(tiny, 1)
}
console.log(process.platform, process.arch, process.version, {
    imports: 0, bytes: bytes.length, gzip: execFileSync('gzip', ['-9', '-n', '-c', wasmPath]).length,
})
const { runScenario, probeCapsule } = await loadFork(mod)
const max = (1n << 64n) - 1n
for (const args of [[3], [0, 2], [1, 1, 2], [0, -1], [2, 1, 0, max + 1n], [2, 1, 0, 2 ** 60]]) {
    assert.throws(() => runScenario(...args), RangeError)
}

function checkRun(args, verdict, branches, completed, rejected, dedup_hits, pruned, max_depth) {
    const r = runScenario(...args)
    assert.deepEqual(runScenario(...args), r)
    assert.equal(r.verdict, verdict)
    assert.deepEqual(r.stats, { branches, states: branches, decisions: branches - 1,
        completed, rejected, dedup_hits, pruned, max_depth })
    for (const site of r.reach ?? []) assert.equal(site.true_hits + site.false_hits, site.hits)
    console.log(args, verdict, r.stats)
    return r
}

const race = checkRun([0], 'Violated', 49, 1, 0, 8, 0, 6)
const actions = trace => trace.map(s => s.action)
assert.deepEqual(actions(race.trace), ['A acquire', 'A GC pause', 'A TTL expires', 'B acquire', 'B write', 'A write'])
assert.deepEqual(race.trace.map(s => s.lease.stored), [0, 0, 0, 0, 2, 1])
assert.deepEqual(race.trace.map(s => s.lease.active), [1, 1, 0, 2, 2, 2])
for (const step of race.trace) {
    assert.equal(step.count, step.label.split('|').length)
    assert.equal(step.action, step.label.split('|')[step.choice])
    assert.ok(step.state.includes('stored ' + step.lease.stored))
}
assert.equal(race.reach[0].false_hits, 1)
const folded = checkRun([0, 1], 'Proved', 161, 28, 0, 52, 0, 10)
const full = checkRun([0, 1, 1], 'Proved', 467, 178, 0, 0, 0, 10)
for (const r of [folded, full]) {
    assert.deepEqual(r.reach.map(s => s.name), ['no_stale_write', 'stale_write_rejected', 'clean_handoff'])
    assert.equal(r.reach[0].false_hits, 0)
    assert.ok(r.reach.every(s => s.true_hits > 0))
    assert.deepEqual(r.trace, [])
}

function checkCombat(hand, trace, energy, hp) {
    let damage = 0, strength = 0, vulnerable = false, block = 0
    for (const [i, step] of trace.entries()) {
        const card = hand[step.choice]
        assert.equal(step.label, 'card')
        assert.equal(step.count, hand.length)
        assert.equal(step.action, card.name)
        energy -= card.cost
        assert.ok(energy >= 0)
        damage = Math.min(hp, damage + card.hits * Math.floor((card.damage + strength) * (vulnerable ? 1.5 : 1)))
        strength += card.strength
        block += card.block
        vulnerable ||= card.expose
        if (i === 2) assert.ok(block >= 8 || damage === hp)
        assert.deepEqual(step.turn, { energy, damage, strength, block, vulnerable })
    }
    return damage
}

const puzzle = checkRun([1], 'Violated', 146, 3, 56, 18, 0, 4)
assert.deepEqual(actions(puzzle.trace), ['Rally', 'Mark', 'Parry', 'Hammer'])
assert.equal(checkCombat(puzzle.hand, puzzle.trace, 5, 47), 47)
assert.equal(puzzle.max_damage, 47)
const beam = checkRun([1, 1], 'Bounded', 181, 32, 27, 14, 72, 7)
assert.equal(beam.max_damage, 94)
assert.equal(beam.width, 6)
for (let width = 1; width <= 16; width++) {
    const result = runScenario(1, 1, 0, width)
    assert.equal(result.width, width)
    assert.equal(result.verdict, 'Bounded')
    assert.ok(result.stats.pruned > 0)
    assert.equal(checkCombat(result.hand, result.trace, 10, 110), result.max_damage)
}
assert.deepEqual(runScenario(1, 1, 0, 6), beam)
assert.deepEqual(runScenario(1, 1, 0, max), runScenario(1, 1, 0, 16))

function checkMaps(r) {
    assert.equal(r.accepted, r.stats.completed)
    assert.equal(r.rejected, r.stats.rejected)
    assert.equal(r.reach[0].true_hits, r.accepted)
    assert.equal(r.reach[1].true_hits, r.loops)
    assert.deepEqual(r.door, [5, 6])
    assert.equal(r.layouts.reduce((n, m) => n + m.hits, 0), r.accepted)
    assert.equal(r.layouts.reduce((n, m) => n + (m.shortcut ? m.hits : 0), 0), r.loops)
    assert.ok(r.layouts.some(m => m.id === r.last_layout))
    for (const m of r.layouts) {
        assert.equal(m.edges.length, m.shortcut ? 6 : 5)
        assert.equal(m.key, m.id >> 8)
        assert.ok(m.key >= 1 && m.key <= 4)
        const rooms = new Set([0])
        for (let pass = 0; pass < 6; pass++) {
            for (const [a, b] of m.edges) {
                if (rooms.has(a)) rooms.add(b)
                if (rooms.has(b)) rooms.add(a)
            }
        }
        assert.deepEqual(rooms, new Set([0, 1, 2, 3, 4, 5]))
    }
}

const maps = checkRun([2], 'Proved', 73, 32, 16, 8, 0, 4)
checkMaps(maps)
assert.equal(maps.loops, 16)
assert.equal(new Set(maps.layouts.map(m => m.id)).size, 32)
const sample = checkRun([2, 1, 0, 2n], 'Sampled', 69, 8, 16, 0, 0, 4)
checkMaps(sample)
assert.equal(sample.last_layout, 379)
assert.equal(sample.loops, 2)
assert.notDeepEqual(sample.layouts, runScenario(2, 1, 0, 1).layouts)
assert.equal(runScenario(2, 1, 0, max).seed, String(max))

function checkProbes(scenario, capsule, run, prefix, verdicts) {
    const result = probeCapsule(scenario, capsule)
    assert.equal(result.valid, true)
    assert.equal(result.choice_label, run.trace[prefix].label)
    assert.equal(result.choice_count, verdicts.length)
    assert.deepEqual(result.prefix_trace, run.trace.slice(0, prefix))
    assert.deepEqual(result.siblings.map(s => s.verdict), verdicts)
    for (const [i, sibling] of result.siblings.entries()) {
        assert.equal(sibling.choice, i)
        assert.deepEqual(sibling.trace.slice(0, prefix), result.prefix_trace)
        assert.equal(sibling.trace[prefix].choice, i)
        assert.equal(sibling.stats.branches, sibling.stats.decisions)
        assert.deepEqual(probeCapsule(scenario, capsule, i), { ...result, siblings: [sibling] })
    }
    assert.deepEqual(probeCapsule(scenario, capsule, verdicts.length), { valid: false, error: 'InvalidChoice' })
    assert.deepEqual(probeCapsule(1 - scenario, capsule), { valid: false, error: 'Tampered' })
    const reject = bytes => {
        const r = probeCapsule(scenario, bytes)
        assert.equal(r.valid, false)
        assert.ok(['InvalidCapsule', 'Tampered', 'FingerprintMismatch'].includes(r.error))
    }
    for (let i = 0; i < capsule.length; i++) {
        reject(capsule.subarray(0, i))
        for (let bit = 0; bit < 8; bit++) {
            const changed = Buffer.from(capsule)
            changed[i] ^= 1 << bit
            reject(changed)
        }
    }
    reject(Buffer.concat([capsule, Buffer.of(0)]))
    console.log({ scenario, rejectedBitFlips: capsule.length * 8, rejectedTruncations: capsule.length })
    return result
}

const lease = Buffer.from(race.capsule_hex, 'hex')
const deck = Buffer.from(puzzle.capsule_hex, 'hex')
const temp = mkdtempSync(join(tmpdir(), 'fork-parity-'))
try {
    const file = join(temp, 'lease.capsule')
    execFileSync(cli, ['freeze', file])
    const native = readFileSync(file)
    assert.deepEqual(native, lease)
    const result = checkProbes(0, native, race, 5, ['Violated', 'Proved', 'Violated'])
    const [write, cancel, release] = result.siblings
    assert.deepEqual(write.trace, race.trace)
    assert.equal(write.stats.decisions, 1)
    assert.deepEqual(actions(cancel.trace.slice(5)), ['A cancel', 'B release'])
    assert.equal(cancel.stats.decisions, 2)
    assert.equal(cancel.stats.completed, 1)
    assert.deepEqual(actions(release.trace.slice(5)), ['B release', 'A write'])
    writeFileSync(file, lease)
    assert.deepEqual(JSON.parse(execFileSync(cli, ['thaw', file], { encoding: 'utf8' })), result)
    console.log('Native and Wasm freezes identical, all sibling results match', native.length)
} finally {
    rmSync(temp, { recursive: true, force: true })
}
const shots = checkProbes(1, deck, puzzle, 1, ['Violated', 'Violated', 'Violated', 'Violated', 'Proved'])
assert.deepEqual(shots.siblings[1].trace, puzzle.trace)
assert.deepEqual(actions(shots.siblings[2].trace), ['Rally', 'Parry', 'Rally', 'Mark', 'Twins'])
for (const shot of shots.siblings) checkCombat(puzzle.hand, shot.trace, 5, 47)

// Time complete warm loader calls, including allocation, copies and JSON parsing.
function measure(name, call) {
    for (let i = 0; i < 20; i++) call()
    const times = []
    for (let i = 0; i < 100; i++) {
        const start = performance.now()
        const result = call()
        times.push(performance.now() - start)
        assert.ok(result.valid || result.verdict)
    }
    const p95 = times.sort((a, b) => a - b)[94]
    console.log(name, 'p95', p95.toFixed(3), 'ms')
    return p95
}
for (const args of [[0], [0, 1], [0, 1, 1], [1], [1, 1], [2], [2, 1, 0, 2]]) {
    measure('runScenario(' + args.join(',') + ')', () => runScenario(...args))
}
for (const [scenario, capsule] of [lease, deck].entries()) {
    const p95 = measure('probeCapsule(' + scenario + ', all)', () => probeCapsule(scenario, capsule))
    assert.ok(p95 < 25, 'Exceeded 25 ms probe budget')
}
