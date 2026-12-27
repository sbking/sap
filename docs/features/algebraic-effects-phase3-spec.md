# Algebraic Effects Phase 3 Design & Soundness Spec (Ergonomics, Zero-Copy Prefix Sharing, Storable & Portable Continuations)

Status: normative

This document specifies **Phase 3A** (ergonomics and zero-copy multi-shot prefix sharing) and **Phase 3B** (storable stepping continuations and authenticated portable continuation serialization) on top of the shipped Phase 1 and Phase 2 algebraic effects system in [algebraic-effects-spec.md](algebraic-effects-spec.md).

## 1. Guiding Invariants

1. **Zero regression to ordinary paths:** Ordinary `service`/`layer`/`provide` code and Phase 1 tail-resumptive handlers preserve their exact zero-overhead lowering.
2. **One canonical representation:** Closed stepping continuations (`OwnedCont<T, R>`, `OwnedMultiCont<T, R>`) serve as the single representation for BFS search, SMC particle pools, timeline trees, and portable serialization — no competing `ContPool` or second runtime stack.
3. **Checked CFG remains semantic truth:** All abort cleanup chains, inline callback expansion, and ownership eligibility proofs flow from checked CFG and `compiler/own/` into both LLVM (native 64-bit + `wasm32`) and `compiler/eval/`.
4. **Canonical digest & codec owners:** Portable serialization uses `std/bind/` (`Pack`/`Reader`), canonical digests via `pkg/core/identity.blood` / `compiler/ir/hash.blood` (zero raw BLAKE3 calls), and authenticated host-keyed HMAC via `std.crypto.hmac_sha256` / `hmac_sha256_verify` (explicitly documented as early/unaudited per `AGENTS.md`).

---

## 2. Phase 3A — Ergonomics & Zero-Copy Scaling

### 2.1 Tail-Resumptive Clause Shorthand (`op(x) => expr`)

Allow handler clauses to omit the continuation binder `k` when an arm simply computes the operation's return value `T` and resumes immediately:

```blood
handle {
    let a = Ask.ask()
    let b = Choice.flip()
    if b { a + 1 } else { a }
} with Ask {
    ask() => 41
}
```

- **Checker-only elaboration (`compiler/check/handle.blood`):** No parser, AST, or wire changes. Accept arity `n` (shorthand) or `n + 1` (explicit `k`) against the matched operation signature.
- For arity `n`, bind `HandlerEvent.Cont` to an unnameable compiler local, check the clause body against operation result `T`, and emit move-resume to produce `R`. Mixed shorthand and explicit arms inside one `handle` are allowed.
- **Fast-path safety:** Enable `PROMPT_TAIL_RESUMPTIVE` direct stack dispatch only when `tail && !multi` AND the shorthand clause expression cannot itself suspend into an outer handler.
- **Nested-abort invariant:** Fix the nested-abort `PromptPop(None)` mismatch in both LLVM (`compiler/llvm/cont.blood`) and VM (`compiler/eval/effects.blood`) so aborting an outer handler while an inner handler's prompt is suspended unwinds cleanly without trapping on an already-unlinked inner prompt.

### 2.2 Type-Parameterized Control Effects (`effect Choice<T>`)

Support type parameters on control-effect declarations, fixed concretely at `handle`:

```blood
pub multishot effect Choice<T: std.Copy> {
    fn pick(xs: [T]) -> T
}

handle {
    Choice<u64>.pick(xs)
} with Choice<u64> {
    pick(xs, k) => ...
}
```

- Carry one canonical **applied control-effect identity** (declaration + canonical closed type arguments) through `resolve`, `needs` row deduplication (`Choice<u64>` != `Choice<bool>`), `handle`, CFG substitution, `compiler/own/`, and the 4-lane prompt identity digest in LLVM and VM.
- Nested handlers for distinct applications (`Choice<u64>` inside `Choice<bool>`, including across separately compiled generic helpers) dispatch independently.

### 2.3 Higher-Order Closure `needs` Forwarding

Rolled out in two clean stages:

1. **Stage 1 — Guaranteed Inline Callback Expansion (`InlineMode.Once / Loop`):**
   - Permit control-effect-performing closure literals passed to inline combinators (`map_each`, `for_each`, `filter`, etc.) when the compiler guarantees inline expansion.
   - Extend `compiler/cfg/expand_cfg/` (`x_split`, `x_wire`, `x_splice_block`, `x_leave`) so abort edges compose cleanly: callback cleanup -> helper cleanup -> caller cleanup, preserving the enclosing handler delimiter and running full `compiler/own/` ML-1/ML-2/ML-3 validation on the expanded graph.
2. **Stage 2 — Explicit Closure Control Rows:**
   - Extend closure types (`TyNode.Closure`) with explicit control-effect rows (`fn explore<R>(body: || -> R needs { Choice }) -> Vec<R>`), allowing handler-providing combinators to grant control-effect reach to their callback argument and discharge it internally.

### 2.4 v1 Refcounted Read-Only Prefix Segments (`ContPrefixRef`)

Avoid deep-cloning large read-only prefix data (decks, maps, lookup tables) on every `resume(mut k, val)` shot:

- **Ownership-proven eligibility (`compiler/own/`):** Publish a per-suspend-site set of owned locals proved strictly read-only across all resumed, failure, and immediate-abort paths (no mutation, no move/consumption, no escaping `mut` borrow, no `@interior_mut` anywhere transitively). Keep `@interior_mut` (`Cell`, `Atomic`, etc.) and unconstrained generic `T` excluded from relaxation.
- **Runtime primitive (`std/rt/cont.blood` + 32-bit `freestanding.blood`):**
  - `ContPrefixRef { rc: AtomicU64, drop_fn, aligned payload... }` with `blood_rt_cont_prefix_alloc`, `blood_rt_cont_prefix_retain` (O(1) atomic increment), and `blood_rt_cont_prefix_release` (atomic decrement; runs typed payload drop glue once and frees when `rc == 0`).
- **LLVM frame lifecycle:** Track a nullable segment pointer per eligible slot alongside the local cell so **both** normal completion (which bypasses `cont_drop`) and abort release the reference cleanly at lexical scope exit; `resume(move k, val)` transfers ownership with zero retain; `resume(mut k, val)` bumps `rc` in `@cont_clone_<id>` with zero payload copy; `SlotState.Maybe` keeps occupancy and segment ownership strictly separate.
- **VM parity (`compiler/eval/effects.blood`):** Use the same ownership-proven site mask to skip guest deep copies on proven read-only slots (leveraging the VM's persistent cells).
- **Two-step rollout:** First activate zero-copy sharing for already-cloneable proven `ReadOnly` slots across native, `wasm32`, and VM; then relax ML-3 so proven immutable concrete owners no longer require `std.Clone`.

---

## 3. Phase 3B — Storable & Portable Continuations ("Freeze in Amber")

### 3.1 Closed Stepping Continuations (`OwnedCont` / `OwnedMultiCont`)

Keep ordinary `handle` and scoped `Resume<T, R>` / `MultiResume<T, R>` untouched. Add a **closed stepping boundary** whose capture-free generated dispatcher returns an effect-specific step result carrying opaque linear `OwnedCont<T, Step>` (one-shot) or `OwnedMultiCont<T, Step>` (multi-shot):

```text
Step<E, A> =
    Done(A)
  | Op1(owned_args, OwnedCont<T1, Step<E, A>>)
  | Op2(owned_args, OwnedCont<T2, Step<E, A>>)
```

- **Closedness proof (`compiler/own/`):** Statically prove across every suspended caller (including separate compilation) zero outer loans / `ExternalBorrow`s, zero borrowed closure environments, owned operation arguments and resume values, no residual unhandled control effects or escaping failures, and capture-free root & generated dispatcher (or explicitly owned relocatable inputs). Disable tail fast-path dispatch for stepping boundaries.
- **First-class linear storage:** Because `OwnedCont` / `OwnedMultiCont` carry zero loans into any enclosing stack frame, `compiler/own/` allows storing them in linear `Vec`, linear-safe `VecDeque`, structs, enums, and returning them from functions — while preserving strict linear consumption (`resume(move k, v)` or `abort(move k)` required along every path) and preventing accidental `Copy`/`Portable`/`Storable` forgery of the private `u64` handle.
- **Unlocks directly:**
  - **BFS `ForkCheck` / `ForkRace`:** Level-order frontier queues in ordinary Blood code.
  - **SMC `ForkProb`:** Particle populations resampled with `resume(mut k, v)` / `resume(move k, v)` / `abort(move k)`.
  - **`ForkGame` timelines:** Persistent branching decision trees retaining arbitrary past snapshots.

### 3.2 Portable Authenticated Serialization (`to_bytes` / `from_bytes`)

Freeze a closed, replay-safe `OwnedMultiCont` to authenticated bytes and restore it in a fresh process, worker, or across native / `wasm32` / VM:

1. **Logical Suspension Schema:** Attach a target-independent logical suspension schema at checked BIR (before register demotion and physical frame packing), carrying full 256-bit `SymbolHash` function-instance identity, stable logical site ID, ordered logical live values (including cleanup-only owners), canonical occupancy flags, field type/codec identities, and allowed caller->callee edges.
2. **Link-Time Portable Descriptor Registry:** Emit companion `PortableSite` descriptors (`serialize_fn`, `deserialize_fn`, `cleanup_partial_fn`, `local_frame_descriptor`) rooted in the program entry / library unit so dead stripping and LTO retain them; compute a deterministic **portable program fingerprint** over reachable code, effect signatures, and schemas via `pkg/core/identity.blood` / `compiler/ir/hash.blood`.
3. **Compiler-Certified `std/bind` Codec Subset:** Admit fixed-width scalars, validated UTF-8 `str`, owned `Vec`/`buf`, tuples, and recursively eligible structs/enums; statically reject raw pointers, views/slices, closures, FFI handles, `@interior_mut`, opaque linear resources, and nested live continuations.
4. **Authenticated Envelope:**
   - Canonical little-endian framed header: `magic`, `wire_version`, `program_fingerprint[32]`, `root_identity[32]`, `effect_result_schema[32]`, `op_id`, `shot_mode`, `frame_count`, followed outermost-to-innermost by per-frame `(fn_id[32], logical_site_id, frame_schema_id[32], occupancy_bitmap, occupied_fields)`, ending with a 32-byte host-keyed `HMAC-SHA256` tag (`std.crypto.hmac_sha256` / `hmac_sha256_verify`).
   - Initially export only **replay-safe closed `OwnedMultiCont`** snapshots (honest about replayability of copied bytes; durable one-shot workflows require an external atomic-consume protocol).
5. **Fail-Closed Transactional Restoration (`from_bytes`):**
   - Authenticate full buffer before parsing variable-length fields; verify magic, version, fingerprint, root/effect/op/mode; validate chain topology, legal occupancy bits, and strict decode/allocation budgets.
   - Construct target-local frames via fallible checked allocation (`blood_rt_cont_alloc_checked`); on any decode failure, drop only already-constructed values without running user abort code.
   - Reconstruct matching VM `EvalFrame` / `DetachedCont` state with explicit canonical occupancy tracking (never inferring occupancy from `Val.Unit`).

---

## 4. Phased Execution Waves

- **Wave 3.1 (No wire bump, parallel):** Tail-resumptive shorthand + nested-abort fix (`3A-1`), guaranteed inline callback effect forwarding (`3A-2a`), and runtime `ContPrefixRef` + checked fallible cont alloc + linear-safe `VecDeque` (`3B-0`).
- **Wave 3.2 (Phase 3A completion):** Parameterized control effects (`effect Choice<T>`), explicit closure control rows (`|| -> R needs { Choice }`), and v1 `ContPrefixRef` end-to-end wiring + ML-3 relaxation.
- **Wave 3.3 (Phase 3B Part 1):** Closed stepping continuations (`OwnedCont` / `OwnedMultiCont`) across `own`, `check`, LLVM, `wasm32`, and VM, proved with real BFS, SMC particle filter, and timeline-tree programs.
- **Wave 3.4 (Phase 3B Part 2):** Logical frame schema, portable descriptor registry, authenticated `to_bytes`/`from_bytes`, cross-process & native/`wasm32`/VM round-trips, and malformed-envelope fuzzing.
