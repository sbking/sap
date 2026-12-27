# Algebraic Effects Design & Soundness Spec (Phase 1 & Phase 2)

Status: normative

This document specifies GC-free **algebraic effects** (Phase 1: one-shot delimited continuations; Phase 2: multi-shot delimited continuations) built on top of Blood's existing `needs` / `fails` / `service` / `layer` / `provide` system and stackless continuation pipeline.

## 1. Design Principles & Non-Negotiable Invariants

1. **Zero-cost ordinary path:** Unqualified `service S { ... }` (`ServiceMode.Ordinary`) stays 100% on the existing evidence-passing `layer` / `provide` path. Programs that use only ordinary services emit identical lowered calls with zero prompt allocation, zero continuation splitting, and zero runtime dispatch overhead.
2. **GC-free, deterministic cleanup:** Captured continuations live in explicit, uniquely owned `ContHdr` buffers (`std/rt/cont.blood`). Aborting a continuation runs every suspended frame's `defer` and `errdefer` actions in strict LIFO (innermost-first) order and drops every initialized affine local (including conditionally initialized `SlotState.Maybe` slots) with zero leaks under `--asan` and `BLOOD_RT_SCRUB=1 BLOOD_RT_NOCACHE=1`.
3. **One semantic source of truth:** Abort unwind edges are generated once in checked CFG (`compiler/check/emit/`) using the existing `DeferExit.Unwinding` cleanup chains. `compiler/own/` proves linear safety on those edges, and both LLVM (`cont_drop_<id>`) and `compiler/eval/` execute the exact same compiled abort-unwind blocks.
4. **Bootstrap seed compatibility:** `std/` and `compiler/` remain buildable by the pinned seed compiler (`v0.0.23` in `.github/release/seed.json`). New syntax is exercised through compiler test fixtures and end-to-end builds compiled by the newly built compiler binary.
5. **Backend scope:** LLVM (native 64-bit + `wasm32`) and `compiler/eval/` VM parity. `dev_arm64` / `dev_x64` explicitly reject control effects for now.

---

## 2. Surface Syntax & Static Typing

### 2.1 Declaring Control Effects

Control effects extend `DefKind.Service` / `SigNode.Service` with `ServiceMode`:

```blood
pub enum ServiceMode {
    Ordinary   // `service S { ... }` — zero-cost layer/provide evidence passing
    OneShot    // `effect S { ... }` — Phase 1 one-shot delimited continuations (default)
    MultiShot  // `multishot effect S { ... }` — Phase 2 multi-shot delimited continuations
}
```

- `effect`, `multishot`, and `with` are contextual words (`ContextWord`), and `handle` is an `ExprHead` with ordinary-name fallback (recognized as `Handle` only when followed by `{ ... } with`), preserving existing identifiers such as `fn handle` and `let resume`.
- Control effects are declared without `default` layers, without `shareable`, and without `extern`:

```blood
/// Phase 1: one-shot control effect (default)
pub effect Yield {
    fn yield(value: u64) -> ()
}

/// Phase 2: multi-shot control effect (opt-in)
pub multishot effect Choice {
    fn flip() -> bool
}
```

- Functions declare control effects in their existing `needs { ... }` row and invoke operations with existing `Effect.op(args)` syntax:

```blood
fn emit_pair(a: u64, b: u64) -> u64 needs { Yield } {
    Yield.yield(a)
    Yield.yield(b)
    a + b
}
```

- `layer L: S` rejects `OneShot` / `MultiShot` targets (directing the user to `handle`). `handle ... with S` rejects `Ordinary` targets (directing the user to `provide`).
- Initial restrictions (lifted only once injected-failure / lender-across-prompt semantics are specified): control effect operations reject generics, `fails` rows, and borrowed `view` return types. Parameters may be owned (`move` / `Copy`) or borrowed (`view`).

### 2.2 Handling Control Effects (`handle ... with ...`)

Handlers use **deep-handler** semantics:

```blood
let total: u64 = 0
let out: u64 = handle {
    emit_pair(10, 20)
} with Yield {
    yield(v, k) => {
        total += v
        resume(move k, ())
    }
    return(x) => x + total
}
// out == 60
```

**Grammar:**
```text
HandleExpr := "handle" Block "with" TypePath "{" HandlerClause* "}"
HandlerClause :=
    "return" "(" Ident ")" "=>" Expr
  | Ident "(" (Binder ("," Binder)*)? ")" "=>" Expr
```

**Typing rules:**
- Let the handled body have type `A` and the `handle` expression have result type `R`.
- `Eff` is discharged from the handled body's `needs` set; all other `needs` and `fails` of the body propagate out of `handle` (and out of any `resume` call inside clauses).
- Every operation declared on `Eff` must be covered exactly once in the handler (`missing_effect_clause` / `duplicate_effect_clause` / `unknown_effect_op`).
- For operation `fn op(p1: P1, ..., pn: Pn) -> T`:
  - The clause must bind `n + 1` binders `(p1, ..., pn, k)` (a clear diagnostic reports missing continuation binder `k`).
  - For `ServiceMode.OneShot`, `k` has type `Resume<T, R>`.
  - For `ServiceMode.MultiShot`, `k` has type `MultiResume<T, R>`.
  - The clause body is checked in the **outer** effect environment (preventing accidental self-handling) and must produce type `R`.
- The optional `return(x) => expr` clause binds `x: A` and produces `R`. When omitted, `return(x) => x` is synthesized and `A = R` is required.
- Continuation operations (compiler-recognized prelude intrinsics in `std.effect`, shadowable by local variables):
  - `resume(move k: Resume<T, R>, value: T) -> R` — consumes `k` once, re-installs the deep handler, runs the captured suffix (and `return(x)` on normal completion), returns `R`.
  - `abort(move k: Resume<T, R>) -> ()` — consumes `k` once, unwinds captured frames innermost-first running `defer`/`errdefer` (`DeferExit.Unwinding`) and dropping live owned locals, frees `ContHdr`.
  - Phase 2 (`MultiResume<T, R>`):
    - `resume(mut k: MultiResume<T, R>, value: T) -> R` — clones `k`'s captured frames via `cont_clone`, re-installs the deep handler, runs the cloned branch sequentially to completion, returns `R`, leaving `k` intact for further shots.
    - `resume(move k: MultiResume<T, R>, value: T) -> R` — final-shot move: consumes `k` directly without cloning, returning `R`.
    - `abort(move k: MultiResume<T, R>) -> ()` — consumes `k`, unwinds and frees the base snapshot.

### 2.3 Zero-Cost Tail-Resumptive Fast Path

A `handle` block is classified as **tail-resumptive** when:
1. Every operation clause ends on every path with `resume(move k, expr)` in tail position (no post-resume expressions, no `abort`, no rebinding of `k`).
2. `k` is never used outside that tail `resume`.
3. `Eff` is `OneShot`. A final multi-shot move skips cloning but still uses the deep resume path.

Tail-resumptive handlers set `PROMPT_TAIL_RESUMPTIVE` on the stack-allocated `EffectPrompt` with a direct dispatch thunk so `Eff.op(args)` invokes the handler clause directly on the active stack with **zero frame spilling and zero `ContHdr` allocation** (while still executing `return(x) => ...` once when `body` returns normally).

---

## 3. Ownership & Soundness Specification (`compiler/own/`)

### 3.1 Phase 1 — One-Shot Soundness Rules

1. **Linear & Scoped Capability (`Resume<T, R>`):**
   - `Resume<T, R>` (and `MultiResume<T, R>`) is `pub linear struct` (`?Discard`, non-`Copy`, non-`Clone`, non-`Portable`, non-`Shareable`).
   - Additionally enforced as **scoped & non-storable** in `compiler/check/` + `compiler/own/`: cannot be stored in structs, enums, `Vec`, `Box`, globals, closures, or returned from the handler clause, nor passed to generic `<U: ?Discard>` parameters or FFI (`continuation_escapes`).
   - Along every structured path out of a handler clause (normal exit, `return`, `fail`/`?`, `break`, `continue`), `k` must be consumed exactly once by `resume(move k, ...)` or `abort(move k)` (enforced by existing `LinearNotConsumed` checking; `defer abort(move k)` is allowed).

2. **Explicit CFG Abort Edge (Linear Safety Across Suspension):**
   - Every control-effect perform site and every call to a function whose `needs` transitively includes a `OneShot` or `MultiShot` effect ends its block in `Term.Fallible { abort: Some(bb) }`, whose abort edge runs the enclosing `DeferExit.Unwinding` cleanup chain (identical to failure unwinding) and ends in `Term.Abort`.
   - Consequence:
     - A linear local protected by `defer close(move fd)` before suspending is consumed on the abort edge -> **accepted**.
     - A linear local *not* consumed on the abort edge reaches function exit live -> **statically rejected with `linear_not_consumed`**.
     - All affine locals live across suspension (including `SlotState.Maybe`) are dropped on the abort edge -> **zero leaks on abort**.

3. **Outer Borrow Locking & Handler State Disjointness:**
   - The continuation `k` acts as a `LoanMeta` holder owning all loans of outer places captured by the handled `body`.
   - While `k` is live inside a handler clause, mutating or moving any outer place borrowed by `body` is rejected (`live_view` / `aliased_borrow`).
   - Once `abort(move k)` finishes or `resume(move k, val)` returns (assuming `R` does not carry a loan from that outer place), the loans held by `k` end and the outer place may be mutated freely.
   - Any outer place mutated by a handler clause is exclusively borrowed by the handler for the duration of `handle`, so `body` cannot simultaneously read or mutate that same place directly (it communicates with handler state via effect operations).

4. **Address Stability Across Stack-to-`ContHdr` Relocation (Rule P1-Address-Stability):**
   - Outer places living strictly outside the `handle` delimiter remain at pinned stack/heap addresses for the entire `handle` execution. Passing outer `view` / `mut` borrows into suspending functions is permitted; their pointer/fat-pointer bytes spill as `FrameOwnershipKind.ExternalBorrow` (non-owning, bitwise-copied, never dropped on abort).
   - A frame-local slot *inside* a suspending function moves between the native stack and `ContHdr`. Holding a borrow pointing into a frame-local slot across a suspend point — or passing a borrow of a frame-local slot into a suspending callee — is statically rejected (`borrow_across_suspend`), preventing dangling internal stack pointers under ASan.

### 3.2 Phase 2 — Multi-Shot Control-Flow Linearity & Prefix Ownership

For every suspend site `S` reachable from a `MultiShot` effect (determined per-suspension, per-delimiter after mode resolution and flow/liveness):

1. **Rule ML-1 — No Replayable Consumption of Pre-Suspend Linear Values:**
   - Compute the set of live initialized linear (`?Discard`) values (and linear obligations inside structs/enums/collections) established before `S` (including across caller frames up to the matching `MultiShot` delimiter).
   - Traverse the resumed suffix from `S` to the delimiter (including normal paths, failure paths, loop backedges, nested handlers, and expanded cleanup/`defer` edges using `Cfg.each_role` / `Release.Take`).
   - If any pre-suspend linear value is consumed (`Release.Take`) on any reachable suffix path, reject statically with `multishot_linear_consumed`.
   - **Allowed (not over-restricted):**
     - Linear values created and consumed *before* `S`.
     - Linear values created *after* `S` (inside the suffix) and consumed inside the suffix (each shot gets its own fresh linear value).
     - Capturing a `OneShot` `Resume<T, R>` across a `MultiShot` suspend point is automatically forbidden by ML-1 because `Resume` is linear.

2. **Rule ML-2 — Sequential Outer `mut` Borrows Only:**
   - Because `MultiResume<T, R>` is a single linear handle that cannot be duplicated or sent across tasks, `resume(mut k, val)` enforces exclusive sequential access to `k` for each shot.
   - Therefore outer `mut` borrows captured across a `MultiShot` suspend point are **permitted** (and observe mutations sequentially across shots), provided:
     - No active loan from a previous `resume(mut k, ...)` return value aliases the outer `mut` place when `resume(mut k, ...)` is called again.
     - `k` never crosses `fork`/`scope`/threads (non-`Portable`).

3. **Rule ML-3 — Owned Prefix Locals & Cloning (`v0` + `v1` Design Path):**
   - Classify each live non-`Copy` owned prefix local at a `MultiShot` suspend site into `SuffixAccess`:
     - `MutOrMove`: mutated, moved, or consumed by a suffix `defer` after `S`.
     - `ReadOnly`: only read in the suffix (no mutation, no move, no `@interior_mut`, no escaping `mut` borrow).
   - Both classes currently require structural `std.Clone`. Unbounded type parameters and `@interior_mut` captures are rejected with `multishot_non_cloneable_capture`. Each shot owns its prefix and runs its own cleanups. Sharing immutable prefix segments remains a future optimization.

---

## 4. IR, CFG, BIR, Wire & Cache Schema Changes

| Layer | Changes | Version Bump |
|---|---|---|
| Syntax / Tokens | `ExprHead.Handle`, `ContextWord.{Effect, Multishot, With}`, `SurfaceItemKind.Service.mode: ServiceMode`, `SurfaceExprKind.Handle`, canonical `ExprKind.Handle` | — |
| Codec (`expr/wire.blood`) | Allocate explicit tag **`48`** for `ExprKind.Handle` (preserving `45=DefTyped`, `46=RaceOk`, `47=WithTimeout`) | Update `codec_tag_tests.blood` |
| Codec (`tables.blood`) | Encode `ServiceMode` before `iface_end` | `blood.def.v4` / `b2.sig.v16 -> v17` |
| Def / Sig / Facts | `DefKind.Service.mode`, `SigNode.Service.mode`, `FactsSig.control_effects`, and `UnitRef.Closure.resumes_multishot` for lifted handlers | `b2.sig.v17`, `b2.facts-sig.v17`, `b2.solved-unit.v22 -> v23` |
| CFG (`cfg/cfg.blood`) | `Op.{EffectPerform, PromptPush, PromptPop, HandlerEvent, ContResume { multi, by_move }, ContAbort}`; a suspend site ends its block in `Term.Fallible { abort: Some(bb) }` whose chain ends in `Term.Abort` | `b2.cfg`, `b2.block.expand.cfg`, `b2.block.inst.cfg`, `b2.cfg.instance`: `v8 -> v9` |
| BIR (`bir/bir.blood`) | `BirAbortSite { block, inst, abort_block, multi }` records the abort chain ending in `BirTerminator.Interrupt` and whether this frame can be replayed | `WIRE_VERSION 32 -> 33` |
| Cache / Store | Verdict seal `v36 -> v37`, selection `v30 -> v31` and a new store vintage | `CACHE_FORMAT 38 -> 39` |
| Stdlib (`std/effect.blood`) | Seed-compatible `pub linear struct Resume<T, R>`, `pub linear struct MultiResume<T, R>`, intrinsic stubs `resume`, `abort` | Seed `v0.0.23` safe |

---

## 5. Lowering, Frame Layout, LLVM & Runtime ABI

### 5.1 Effect-Aware Suspend Inference (`compiler/bir/suspends.blood`)

Ownership resolves the mode of each perform and the control effects of each call, excluding the effect discharged by a matching prompt. An outer multi-shot operation reachable after a handled perform can also replay the handler's resume and the call into its clause. The handler's closure reference carries this fact into separate compilation.

The checked operation reaches BIR as `BirAbortSite.multi`. This bit describes the **suspended frame**. In contrast, `ContResume.multi` describes the **token being resumed**. For example, a one-shot resume can re-enter a body that later performs a multi-shot choice. Its frame needs a clone callback even though the resume consumes its token.

`SuspendAnalysis` combines these rows with visible prompt scopes and callees. It tracks scheduler parking, escaping effect identities and replayable sites independently. A separately emitted performer needs no local prompt to acquire a clone descriptor. The production driver rejects suspension through arenas, synchronous callbacks and foreign callbacks.

### 5.2 Frame Layout & `SlotState.Maybe` (`compiler/codegen/frame_layout.blood`)

- Extend `FrameOwnershipKind` with `ExternalBorrow` (permitted for borrowed parameters / outer pointers; copied bitwise, never dropped on abort).
- Extend `FrameField` with `suffix_access: SuffixAccess` (`MutOrMove | ReadOnly`).
- Extend `SiteFrameLayout` with `abort_block: Option<u32>` (compiled CFG abort-unwind entry block for this suspend site).
- Frame header layout in `ContHdr` payload (pointer-width aware: `ptr_bytes = 8` on 64-bit, `4` on `wasm32`):
  - `+0`: `state_id: u16`
  - `+2`: `inner_pad: u16`
  - `+4` (or `+8` aligned to `ptr_bytes`): `desc: *const ContFrameDesc`
  - Payload fields follow aligned after header.
  ```c
  struct ContFrameDesc {
      void (*drop_fn)(void* frame_ptr, u16 state_id);
      void (*clone_fn)(void* dst_ptr, void* src_ptr, u16 state_id); // null for one-shot-only sites
      u32  frame_size;
      u16  state_id;
      u16  flags;
  };
  ```

### 5.3 LLVM Splitting, Prompt Runtime & `SlotState.Maybe` (`compiler/llvm/cont_split.blood`, `std/rt/cont.blood`)

1. **Production activation:** Wire `suspend_analysis_run` -> `cont_demote_regs` -> `frame_layouts_for_module` -> `FnEmit.cont_req` in the production LLVM emission pipeline (`compiler/llvm/unit/` & `compiler/emit/`). Fail closed if a required splitting function fails `cont_fn_eligible`.
2. **`SlotState.Maybe` occupancy tracking:**
   - For every slot appearing in `layout.drop_flags`, allocate an `i8` alloca `%occ_<slot>` in the entry block (initialized `0`, set to `1` on every `StorePlace`/fill, cleared to `0` on every `Take`/drop).
   - At `cont_save_<id>`: pack `%occ_<slot>` bits into the frame's `DropFlags` bitset.
   - At `cont_resume_<id>`: unpack `DropFlags` back into `%occ_<slot>` (and lexical `%full_<slot>`).
   - At `cont_drop_<id>`: unpack `DropFlags` into `%occ_<slot>` / `%full_<slot>`, restore live cells, and branch to the compiled CFG abort-unwind block (running `defer`/`errdefer`s in LIFO order and dropping remaining live owners).
3. **Delimited Prompt Stack (TLS):**
   - Extend Blood's 512-byte TLS block (`std/rt/mem.blood`) with two unused words:
     - `TLS_PROMPT_HEAD` (pointer to innermost active `EffectPrompt`, initially null)
     - `TLS_CAPTURE_TARGET_PROMPT` (`u64` `prompt_id` being captured, `0` when not capturing)
   - `EffectPrompt` lives on the native stack of the `handle` frame (zero heap alloc).
   - On `EffectPerform(effect_id, op_idx, args_ptr, resume_dst)`:
     - Walk `TLS_PROMPT_HEAD` to locate the nearest matching `EffectPrompt`.
     - If `PROMPT_TAIL_RESUMPTIVE`: call `prompt.fast_dispatch(prompt.env, op_idx, args_ptr, resume_dst)` directly and continue (zero spill!).
     - Otherwise: store `op_idx` and `args_ptr` into `prompt`, set `TLS_CAPTURE_TARGET_PROMPT = prompt.prompt_id`, `TLS_CONT_END = prompt.scratch`, `TLS_CONT_STATE = -2`, spill frame header + live fields, return ABI zero.
   - Intervening frames (including intervening `handle` drivers whose `prompt_id != TLS_CAPTURE_TARGET_PROMPT`): unlink their prompt from `TLS_PROMPT_HEAD`, spill their frame into `TLS_CONT_END`, return ABI zero.
   - Matching `handle` driver (`prompt_id == TLS_CAPTURE_TARGET_PROMPT`):
     - Materialize `ContHdr` from `prompt.scratch`, clear `TLS_CONT_STATE = 0` & `TLS_CAPTURE_TARGET_PROMPT = 0`, unlink `prompt` from `TLS_PROMPT_HEAD`, dispatch to the matched handler clause with `(args, k)`.
   - `ContAbort(move k)`: walk frames in `ContHdr` outermost-to-innermost to collect `(frame_ptr, desc)` pairs, then invoke `desc->drop_fn(frame_ptr, state_id)` **innermost-to-outermost**, and free `ContHdr` (honoring `BLOOD_RT_SCRUB` / `BLOOD_RT_NOCACHE` / ASan).
   - `ContResume(move k, val)`: re-link `prompt`, store `val` into `prompt.resume_ptr`, set `TLS_CONT_STATE = 1`, `TLS_CONT_END = payload_start(k)`, call root body function (which restores intervening frames and prompts down to the leaf, injects `val`, resets `TLS_CONT_STATE = 0`, and runs to next perform or normal return + `return(x)` clause), free `ContHdr`.
   - For `resume(mut k, val)`, LLVM reads the token and calls `blood_rt_cont_clone` before re-entry. The runtime validates the detached chain, allocates a fresh `ContHdr` and invokes each descriptor's `clone_fn`. A missing callback traps. The original handle stays with the clause. A final `resume(move k, val)` runs the same resume loop on the original chain without calling the clone hook.
   - LLVM emits `cont_clone_<id>` only for replayable sites. It copies drop flags, saved prompts, scalar values, static data and external borrows. It deep-clones owned fields through type glue. For `OwnedMaybe`, a clear bit zeroes the destination without reading the vacant source field. A set bit follows the owned path. One-shot-only sites have a null callback.
4. **WASM32 support:** Parameterize pointer width (`4` vs `8`) in `cont.blood` / `cont_split.blood` and add 32-bit `EffectPrompt` / `ContScratch` / `ContHdr` hooks in `compiler/llvm/runtime/freestanding.blood`, verified by linking with `wasm-ld`.

---

## 6. Eval VM Mirror (`compiler/eval/`)

Each fiber has a stack of `PromptFrame`s. In `compiler/eval/effects.blood`, `EffectPerform` finds the nearest matching prompt and saves the active frame, suspended callers, inner prompts and budget pools in a `DetachedCont`. The handler receives an event through `PromptPop`.

`HandlerEvent.Cont` constructs a guest `Cell.Record` for `Resume<T, R>` or `MultiResume<T, R>`. Its `handle: u64` encodes a generation and slot in `VmEffects.conts`. The VM checks the generation and owning fiber on access.

| Operation | Detached entry | Execution |
|---|---|---|
| `resume(mut k, val)` | Retained | `eff_cont_shot` copies the active frame, callers and inner prompts. `eff_cont_copy` deep-clones owned slots and boxed registers with guest clone semantics. Borrowed parameters retain their external links. |
| `resume(move k, val)` | Consumed | `eff_cont_take` removes the entry and the VM splices its frames directly into the running fiber. |
| `abort(move k)` | Consumed | Each suspended frame executes its compiled abort block through `Interrupt`, innermost first. |

Both kinds of resume install a fresh prompt, restore inner prompts and inject `val` at the perform destination. `eff_refresh` reloads `mut` links from outermost to innermost so each sequential shot sees previous writes. Normal completion passes through the return clause.

The collector marks and rewrites live events and detached frames. Copies share the original budget pools. Failed cloning rolls back the heap and clock. On a retryable byte limit the VM roots the resume value, collects and retries once.

---

## 7. Execution Plan & Verification Matrix

### Phase 1 — One-Shot Algebraic Effects (End-to-End)
- **Slice 1A (Frontend, Wire, Resolve, Check, Print/Lint):** Token/AST/Surface/Codec (tag `48`), `ServiceMode`, `std/effect.blood` (`Resume`, `MultiResume`, `resume`, `abort`), Resolve, Sig, `handle` typechecking, `check/emit/` CFG abort edges, printer/lint updates, wire/cache bumps.
- **Slice 1B (Ownership & Soundness):** `compiler/own/` scoped linear `Resume<T, R>`, non-escape/non-storable checks, outer borrow locking, handler-state disjointness, Rule P1-Address-Stability, abort-edge linear consumption tests (including planted-bug falsification).
- **Slice 1C (Continuation Lowering, LLVM & Runtime):** Effect-aware `suspends.blood`, `frame_layout.blood` (`ExternalBorrow`, `ContFrameDesc`, `abort_block`), `cont_split.blood` (`SlotState.Maybe` `%occ_<slot>` tracking, `cont_drop_<id>`, `EffectPrompt` TLS dispatch, tail-resumptive fast path, WASM32 pointer-width), `std/rt/cont.blood`, production pipeline wiring.
- **Slice 1D** covers VM prompts, detached entries, abort unwind and GC roots. The nine one-shot and ordinary service examples remain part of the execution matrix.

### Phase 2 — Multi-Shot Algebraic Effects (End-to-End)
- **Slice 2A (Multi-Shot Ownership & Control-Flow Linearity):** `compiler/own/` per-suspension per-delimiter ML-1 (forbid pre-suspend linear consumption in suffix, allow suffix-local linear values), ML-2 (sequential outer `mut` via `resume(mut k, val)`), ML-3 (`SuffixAccess` classification + v0 `std.Clone` check).
- **Slice 2B** implements VM continuation copies, guest ownership, sequential borrows and GC retry.
- **Slice 2C** implements frame classification, LLVM clone callbacks and native and Wasm runtime support.
- **Slice 2D** carries replayability across units. `examples/effects/` exercises two and four branches, isolated owners, conditional drops, ordered outer mutations, pruning, linear cleanup and both handler nesting orders. Run it in the VM, native dev, release and ASan builds with allocator scrubbing and caching disabled, and Node on linked Wasm32. Inspect `effects.final_shot` for a deep resume without a clone call and `effects.ordinary` for ordinary evidence calls without prompt or continuation operations.
