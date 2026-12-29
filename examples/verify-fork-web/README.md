# Probe a frozen decision in the browser

[Program.run](program.blood) selects the same lease, deck or dungeon model
on both targets. The models pass borrowed labels to `verify.fork_choose`
and `verify.fork_range`. [verify.fork_start](../../pkg/verify/fork.blood)
installs the closed handler that captures each decision.

Build the native CLI and the freestanding module together from the repository
root. The Node harness stages an isolated Blood workspace with this package,
`std` and `pkg/verify`. It needs Node, Blood with portable continuations, Clang
with wasm32 support, `wasm-ld` and `gzip`. Set `BLOOD` and `BLOOD_WASM_LD` to
select the compiler and linker.

```sh
node examples/verify-fork-web/verify_wasm.mjs --build /tmp/fork
/tmp/fork/sap-fork freeze /tmp/lease.capsule
/tmp/fork/sap-fork thaw /tmp/lease.capsule
```

Omit `--build` to verify an existing output directory. The harness checks
imports, search results, native exchange, every single-bit flip and every
truncation of both snapshots. It times 100 calls per case after 20 warmups,
including allocation, byte copies and JSON parsing.

Serve `loader.mjs` and `sap_fork.wasm` together. No WASI or import object is
needed. The CLI writes raw capsule bytes. Pass a file's bytes directly to
`probeCapsule` or decode the browser's hex field as below.

```js
import { loadFork } from './loader.mjs'

const bytes = await (await fetch('./sap_fork.wasm')).arrayBuffer()
const { runScenario, probeCapsule } = await loadFork(bytes)
const race = runScenario(0)
const saved = Uint8Array.from(race.capsule_hex.match(/../g), pair => parseInt(pair, 16))
const all = probeCapsule(0, saved)
const cancel = probeCapsule(0, saved, 1)
```

| Call | Result |
| --- | --- |
| `runScenario(0)` | Six-decision stale write and a capsule before decision six |
| `runScenario(0, 1)` | Fenced proof with equivalent states folded, 161 branches and 52 folds |
| `runScenario(0, 1, 1)` | Fenced proof without folding, 178 completed schedules in 467 branches |
| `runScenario(1)` | Shortest lethal line, reusable hand and a capsule after Rally |
| `runScenario(1, 1, 0, width)` | Bounded beam, best damage and cuts in `stats.pruned`. Zero selects six, positive widths cap at 16 |
| `runScenario(2)` | Proof for 32 layouts with the exit behind a locked door |
| `runScenario(2, 1, 0, seed)` | 24 sampled trials. Use a bigint for seeds above the safe integer range |

`stats.states` counts branch entries as in the checker's graph proof.
`completed` counts paths actually completed, so it drops when folding is on.
The deck sets a failure goal to retrieve a winning witness. A `Violated`
deck trace reaches lethal damage. Beam metrics belong to the bounded search.
A second search supplies its witness. Dungeon layouts group identical draws
by `id` with multiplicity in `hits`. Rooms 0 through 5 form two rows of three.
Start at 0, traverse `edges` to `key`, then add `door` to reach exit 6.

The lease search replays five decisions once to freeze. Each subsequent probe
uses `verify.fork_probe_from` and reads the prefix observations from the
authenticated capsule. Sibling stats cover only resumed work. A proof covers
the selected subtree. A violating trace includes its witness. A proof has no
witness, so its trace stops at the selected edge or the forced final release.

## Raw Wasm ABI

```text
memory
blood_alloc(len: u32, align: u32) -> u32
blood_free(ptr: u32, len: u32)
sap_fork_root(flag: u32) -> u32
sap_fork_run(scenario: u32, mode: u32, strategy: u32, param: u64, out: u32, cap: u32) -> i32
sap_fork_probe_capsule(scenario: u32, ptr: u32, len: u32, choice: u32, out: u32, cap: u32) -> i32
```

The root keeps the exports reachable. Pass 0 for version 1. Use disjoint
allocated slices and pass `0xffffffff` for all siblings. Results are UTF-8
JSON with a byte count, or -1 for invalid arguments, -2 for short output,
-3 for missing search evidence. A 64 KiB output fits all current reports.
Capsule input is limited to 64 KiB. Probe errors return `valid: false` with
`InvalidCapsule`, `Tampered`, `FingerprintMismatch` or `InvalidChoice`.

**Use trusted files.** The HMAC-SHA256 fixture keys ship in the module.
Anyone with them can sign a new capsule. The format detects corruption and
binds the snapshot to its prefix. It provides no secrecy or replay protection.
Rebuild both targets together when changing the model or compiler.
