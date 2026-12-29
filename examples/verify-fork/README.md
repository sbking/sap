# Stop one decision before the stale write

```text
A acquire -> A GC pause -> A TTL expires -> B acquire -> B write -> A write
```

B has already written with token 2. A wakes up holding token 1. Should A send its
write or cancel it? [The lease model](lease.blood) saves that decision. A fresh
process can try both answers without repeating the first five steps.

## Run all three searches

From the repository root, with a Blood compiler that supports portable continuations,
create a temporary workspace. This leaves the root workspace unchanged. Run the
remaining commands in the same shell.

```sh
work=$(mktemp -d)
mkdir -p "$work/pkg" "$work/examples"
cp -R std "$work/"
cp -R pkg/verify "$work/pkg/"
cp -R examples/verify-fork "$work/examples/"
cd "$work"
printf 'Workspace { members: ["std", "pkg/verify", "examples/verify-fork"] }\n' >workspace.blood
export BLOOD_STD_STORE=0
blood load --stage-only .
blood test examples/verify-fork/main_tests.blood
blood build --release verify_fork.main -o verify-fork
./verify-fork
```

[Program.run](main.blood) selects one of three ordinary Blood functions.
Each call to `verify.fork_choose` or `verify.fork_range` gives the driver the
rest of the computation. The [library](../../pkg/verify/fork.blood) installs
the closed handler. A program can reuse borrowed labels and keep earlier
choices while it makes the next one.

| Read | Try | What the verdict means |
|---|---|---|
| [Lease](lease.blood) | Disable the storage fence | BFS finds the six-decision race above. With fencing, all 178 complete schedules pass. Merging equivalent states cuts 467 branches to 161. |
| [ForkDeck](deck.blood) | Play Parry before Mark | The shortest win takes four cards. From the same frozen Rally, playing Parry next takes five. A width-six beam finds 94 damage against the larger enemy and reports `Bounded` after 72 cuts. |
| [ForkGen](dungeon.blood) | Change the seed in `generate(2)` | BFS proves all 32 admitted maps solvable. The seeded run draws the last accepted layout. Its `Sampled` verdict covers just the trials it ran. |

## Move the decision to another process

```sh
./verify-fork freeze race.pack
./verify-fork thaw race.pack
```

`try_fork` replays the failing prefix once to freeze it. `thaw` unpacks the whole
`ForkCapsule` and calls `fork_probe_from` twice. Writing violates `no_stale_write`
in one decision. Cancelling leaves only B's release to run. The proof for that
sibling covers just its subtree. The separate fenced search checks the protocol.

**Use trusted files only.** The example embeds a public fixture key so every target
can reproduce the bytes. Anyone with that key can create a valid capsule. With a
secret key, authentication covers the snapshot, decisions and prior observations.
Copies remain readable and replayable. Build both targets from the same source
with the same compiler so their continuation schemas and program identities match.

### Thaw the same file under Node WASI

Use Node with WASI preview 1, a Clang with wasm32 support and `wasm-ld`
([toolchain setup](../../docs/targets.md)). Blood exposes standard I/O on WASI,
so the shell opens the file. Nonempty input selects thaw. Empty input produces
a fresh binary capsule on stdout.

```sh
blood build --target wasm32-wasip1 --dev verify_fork.main -o verify-fork.wasm
run_wasi() {
  node --no-warnings --input-type=module -e '
    import { WASI } from "node:wasi"
    import { readFileSync } from "node:fs"
    const wasi = new WASI({ version: "preview1", returnOnExit: true })
    const bytes = readFileSync("verify-fork.wasm")
    const { instance } = await WebAssembly.instantiate(bytes, wasi.getImportObject())
    process.exitCode = wasi.start(instance)
  '
}
./verify-fork thaw race.pack >native.txt
run_wasi <race.pack >wasm.txt
cat wasm.txt
cmp native.txt wasm.txt
run_wasi </dev/null >wasm.pack
cmp race.pack wasm.pack
```

Both `cmp` commands succeed silently. The first compares the two probe reports.
The second compares independently frozen capsules byte for byte.

## How to read the models

- **Lease.** Each client acquires once and can pause before writing. The scheduler
  can jump to the lease deadline during a pause. Storage rejects tokens lower than
  its last accepted token. The checker independently requires that stored tokens
  never decrease. The [tests](main_tests.blood) require both a clean handoff and
  a rejected stale write, then use `verify.breaks` to catch the missing fence.
- **ForkDeck.** You have five energy against 47 HP. Block eight damage after the
  third play or win first. Rally adds four strength per hit. Mark makes later
  hits deal 50% extra damage, rounded down. Parry supplies the block. Hammer
  spends two energy. The reusable hand stays read-only across choices, so
  continuations share its storage. `fork_fail` marks the desired score to get a
  witness. The beam first measures its best score, then searches for that line.
- **ForkGen.** Connect three vertical halls. Reject bridge pairs that leave a
  hall isolated. BFS folds equivalent construction orders. Each of the 24
  seeded trials can revisit the same halls and draw a new shortcut and key.
  A flood fill checks
  that the key is reachable from S while the exit is locked. Opening D must
  then connect every room, including E. Half the layouts have a shortcut loop.

## Check each backend

```sh
blood check examples/verify-fork/ pkg/verify/
blood lint examples/verify-fork/
blood test --engine vm examples/verify-fork/main_tests.blood
blood test --engine native --dev examples/verify-fork/main_tests.blood
blood test --engine native --release examples/verify-fork/main_tests.blood
BLOOD_RT_SCRUB=1 BLOOD_RT_NOCACHE=1 blood test --engine native --dev --asan examples/verify-fork/main_tests.blood
```
