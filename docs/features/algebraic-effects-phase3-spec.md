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

A host can save a suspended search, move it to another worker and try several answers. [Freeze in Amber](../../examples/effects/amber.blood) does this with a search and a game timeline. The key in the example is public test data.

- `std.effect.to_bytes(k, key)` borrows a closed `OwnedMultiCont<T, R>` and returns `Vec<u8>`. The caller can still take another shot, finish, or abort.
- `std.effect.from_bytes<T, R>(bytes, key)` creates an independent `OwnedMultiCont<T, R>` in the receiving process. Both functions take a host key of type `[u8]` and declare `fails { std.effect.ContCodecError }`.
- A copy can be replayed. Durable one-shot execution requires an external atomic consume protocol covering the snapshot and its effects. HMAC authenticates the contents without encrypting them. Use a secret host key. Blood's early `std.crypto.hmac_sha256` implementation is unaudited.

The compiler builds each site's logical schema before register demotion and physical frame packing. It includes cleanup-only owners, the exact sets of reachable occupancy bits and the allowed call or perform edge. The program fingerprint covers reachable code, signatures and schemas. The operation schema binds the effect and operation, both concrete state ABI hashes and the nominal continuation type. Restoring a different result type fails even when its memory layout is identical.

The positional codec accepts fixed-width scalars, UTF-8 strings, owned vectors and buffers, arrays, tuples and recursively eligible records and enums. Views, raw pointers, foreign handles, functions, interior mutation, opaque linear resources and nested continuations are outside this subset. Rejection leaves ordinary in-memory stepping available. Native code links the descriptor table and its target-local callbacks only when serialization is reachable.

#### Envelope version 1

Fixed-width integers use little-endian order. Digest words appear in their canonical order. The following parts occur consecutively.

| Part | Encoding |
| --- | --- |
| Header | Six ASCII bytes `BLOODK`, version byte `1`, then the 32-byte program fingerprint, 32-byte root identity and 32-byte operation schema |
| Suspended operation | Operation ordinal (u32), shot mode (byte `2`), frame count (u32, 1–4096) |
| Each frame, outermost first | Function identity (32 bytes), logical site (u32), frame schema identity (32 bytes), Pack byte vector of occupancy bits, payload byte length (u32), payload |
| Payload | Positional `bind.Pack` values in schema order, including every unconditional field and only the conditional fields whose bits are set |
| Authentication | 32-byte HMAC-SHA256 tag over every preceding byte |

Decoding caps the message at 16 MiB and verifies the tag before reading counts or lengths. The decoder checks the root, types, every edge from the entry through the innermost operation, and exact bitmap membership before allocating any continuation frames. Bounded readers must consume each payload and the full envelope exactly. The value traversal admits at most 1,048,576 visits and 128 nested levels.

Native restoration uses `blood_rt_cont_alloc_checked` and reconstructs aligned frames, fresh shared prefixes and the saved prompt from linked descriptors. A failed decode frees allocations from the unfinished field, drops completed fields, then frees the uncommitted block without invoking user `defer` or `errdefer`. The VM restores its own frames, resume destinations, prompt and explicit occupancy from the same logical records. A failed restore rolls back the VM heap and accounting.

---

## 4. Phased Execution Waves

- **Wave 3.1 (No wire bump, parallel):** Tail-resumptive shorthand + nested-abort fix (`3A-1`), guaranteed inline callback effect forwarding (`3A-2a`), and runtime `ContPrefixRef` + checked fallible cont alloc + linear-safe `VecDeque` (`3B-0`).
- **Wave 3.2 (Phase 3A completion):** Parameterized control effects (`effect Choice<T>`), explicit closure control rows (`|| -> R needs { Choice }`), and v1 `ContPrefixRef` end-to-end wiring + ML-3 relaxation.
- **Wave 3.3 (Phase 3B Part 1):** Closed stepping continuations (`OwnedCont` / `OwnedMultiCont`) across `own`, `check`, LLVM, `wasm32`, and VM, proved with real BFS, SMC particle filter, and timeline-tree programs.
- **Wave 3.4 (Phase 3B Part 2):** Logical frame schema, portable descriptor registry, authenticated `to_bytes`/`from_bytes`, cross-process & native/`wasm32`/VM round-trips, and malformed-envelope fuzzing.
