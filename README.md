# Sap

**A language for trees.**

[Website (saplang.com)](https://saplang.com) · [Examples](#examples) · [Build from source](#build-from-source) · [Specs](docs/features/algebraic-effects-spec.md)

> [!WARNING]
> **Sap is early pre-alpha with no backward-compatibility promises before 1.0.**
> Sap is a fork of [Blood](https://blood-lang.org) currently in Phase A cutover: source files still use `.blood` and the compiler CLI is still named `blood`. Cryptography and TLS are unaudited, and frozen continuation bytes match one compiled build. **Do not use Sap in production.**

Most languages give you one call stack and one path forward. Sap adds **multi-shot algebraic effects** and **authenticated, portable continuations** to [Blood](https://blood-lang.org), so ordinary imperative loops can branch, backtrack, unwind cleanly, or freeze to bytes without hand-rolled state machines or a garbage collector.

From Blood, Sap inherits LLVM native builds, small freestanding WebAssembly, compile-time ownership with no GC and no lifetime parameters, typed `needs` services, structured concurrency, and fast incremental checks.

## What Sap adds

- **Multi-shot delimited continuations (`multishot effect`).** A handler arm receives the paused rest of the computation as a linear continuation `k`. `resume(mut k, val)` clones the paused stack and its owned locals; `resume(move k, val)` consumes the original for the final branch; `abort(move k)` unwinds it in LIFO order, running `errdefer` and `defer` with zero leaks.
- **Portable, authenticated continuations (`handle closed`).** Return an `OwnedMultiCont<T, R>` in a `linear enum`, store it in a queue, or seal a snapshot with `std.effect.to_bytes(k, key)` (HMAC-SHA256) and restore it with `std.effect.from_bytes` in the same process, on another machine running the same build, or in freestanding WebAssembly (`wasm32`).
- **Exhaustive schedule & branch search ([`pkg/verify`](pkg/verify/fork.blood)).** Run ordinary imperative models under `verify.fork` (BFS, state folding, bounded beam search, seeded sampling), freeze a failing branch to a capsule, and probe alternate futures without re-running the prefix.
- **Forkable durable workflows ([`pkg/durable`](pkg/durable/)).** Park a workflow at an external wait in SQLite ([`pkg/bsqlite`](pkg/bsqlite/)), reopen the database across restarts, fork sibling branches from one checkpoint, and promote one winner with monotonic fencing epochs.

## Examples

### Branch an ordinary function

From [`examples/effects/paths.blood`](examples/effects/paths.blood):

```rust
pub multishot effect Choice {
    fn flip() -> bool
}

priv fn build_path() -> str needs { Choice } {
    let path = "root"
    if Choice.flip() { path.push("/left") } else { path.push("/right") }
    if Choice.flip() { path.push("/a") } else { path.push("/b") }
    path
}

pub fn all_paths() -> Vec<str> {
    handle {
        build_path()
    } with Choice {
        return(path) => [path]
        flip(k) => {
            let out = resume(mut k, true)
            for p in resume(move k, false) { out.push(p.clone()) }
            out
        }
    }
}
```

### Freeze and restore a suspended branch

Use `handle closed` to return `k` as an `OwnedMultiCont<bool, Step>` inside a `linear enum`, seal it to authenticated bytes, and resume independent branches from the restored continuation:

```rust
priv linear enum Step {
    Done(str)
    Flip(OwnedMultiCont<bool, Step>)
}

priv fn start_path() -> Step {
    handle closed {
        build_path()
    } with Choice {
        return(path) => Step.Done(path)
        flip(k) => Step.Flip(move k)
    }
}

priv fn freeze_and_fork(key: [u8]) -> (Step, Step)
    fails { std.effect.ContCodecError } {
    match start_path() {
        .Done(path) => (.Done(path.clone()), .Done(path))
        .Flip(k) => {
            defer std.effect.abort(move k)
            let bytes = std.effect.to_bytes(k, key)?
            let restored = std.effect.from_bytes<bool, Step>(bytes.view_of(), key)?
            let left = std.effect.resume(mut restored, true)
            let right = std.effect.resume(move restored, false)
            (move left, move right)
        }
    }
}
```

More runnable examples:

| Example | What it shows |
|---|---|
| [`examples/effects/`](examples/effects/) | Multi-shot branching, `abort` unwinding (`defer`/`errdefer`), typed effects, `handle closed`, and `to_bytes`/`from_bytes` |
| [`examples/verify-fork/`](examples/verify-fork/README.md) | Stale lease race search with fencing tokens, native-to-WASI capsule thawing, card combat solver, and dungeon generator |
| [`examples/durable-workflow/`](examples/durable-workflow/README.md) | Pause a migration in SQLite, reopen, fork two candidate plans from one checkpoint, and promote the winner |

## Honest limits today

- **Not everything can freeze.** Calling `to_bytes` requires a `handle closed` continuation (checked at compile time), and ownership checking rejects live OS handles across a multi-shot split at compile time. Closed handlers holding non-serializable state (borrows, closures, `Box`) can still run in memory, but fail with `ContCodecError.NonPortable` if frozen.
- **Snapshots match one build.** Frozen bytes carry a compiled schema fingerprint, so they are for bug repros and same-build handoffs rather than cross-deploy workflows.
- **Integrity, not secrecy.** HMAC-SHA256 detects corruption and tampering using unaudited crypto; it does not encrypt continuation state, and copied bytes are replayable unless fenced (as in `pkg/durable`).

## Build from source

There is no standalone Sap installer yet. Today, bootstrap Sap using [Blood `v0.0.23`](https://github.com/anomalyco/blood/releases/tag/v0.0.23) (pinned in [`.github/release/seed.json`](.github/release/seed.json)):

```sh
git clone https://github.com/sbking/sap && cd sap
export BLOOD_STD_STORE=0
blood load --stage-only .
blood build --dev blood.drive.main -o /tmp/sap-blood
```

Then run the multi-shot `verify.fork` and `pkg/durable` tests with the compiler you just built:

```sh
/tmp/sap-blood test pkg/verify/fork_tests.blood pkg/durable/
```

See [`examples/verify-fork/README.md`](examples/verify-fork/README.md) and [`examples/durable-workflow/README.md`](examples/durable-workflow/README.md) for running the standalone showcases (including native-to-WASI capsule thawing).

## Repository layout

| Path | Contents |
|---|---|
| [`compiler/`](compiler/) | Self-hosting compiler (extended with one-shot & multi-shot control effects, prefix sharing, and continuation codecs) |
| [`std/`](std/) | Standard library, including `std.effect` (`OwnedMultiCont`, `to_bytes`, `from_bytes`) |
| [`pkg/verify/`](pkg/verify/) | Model checking and `verify.fork` multi-shot search engine |
| [`pkg/durable/`](pkg/durable/) | Forkable durable workflows persisted to SQLite (`pkg/bsqlite`) |
| [`examples/`](examples/README.md) | Effects, `verify.fork`, durable workflow, and general examples |
| [`site/sap-fluid/`](site/sap-fluid/) | Source for [saplang.com](https://saplang.com) (WebGL fluid simulation, syntax walkthrough, live `wasm32` kernel) |
| [`docs/features/algebraic-effects-spec.md`](docs/features/algebraic-effects-spec.md) | Phase 1 & Phase 2 algebraic effects design and soundness specification |
| [`docs/features/algebraic-effects-phase3-spec.md`](docs/features/algebraic-effects-phase3-spec.md) | Phase 3A & Phase 3B ergonomics, prefix sharing, and portable continuation specification |

## Attribution and license

Sap is a fork of [Blood](https://blood-lang.org) (`anomalyco/blood`), retaining its compiler, standard library, and first-party packages under the [MIT license](LICENSE).
