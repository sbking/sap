const capacity = 65536
const allChoices = 0xffff_ffff
const decoder = new TextDecoder('utf-8', { fatal: true })

/** @param {number} value */
function u32(value) {
    if (!Number.isInteger(value) || value < 0 || value > allChoices) {
        throw new RangeError('Expected an unsigned 32-bit integer')
    }
    return value
}

/** @param {number | bigint} value */
function u64(value) {
    if (typeof value === 'number' && Number.isSafeInteger(value)) value = BigInt(value)
    if (typeof value !== 'bigint' || value < 0n || value > 0xffff_ffff_ffff_ffffn) {
        throw new RangeError('Use an unsigned 64-bit bigint or a safe unsigned integer')
    }
    return value
}

/**
 * @typedef {{branches:number, states:number, decisions:number, completed:number,
 * rejected:number, dedup_hits:number, pruned:number, max_depth:number}} Stats
 * @typedef {{label:string, count:number, choice:number, action:string, state:string,
 * lease?:{a:number, b:number, active:number, stored:number},
 * turn?:{energy:number, damage:number, block:number, strength:number, vulnerable:boolean}}} Step
 * @typedef {{verdict:string, stats:Stats, trace?:Step[], capsule_hex?:string,
 * reach?:{name:string, hits:number, true_hits:number, false_hits:number}[],
 * hand?:{name:string,cost:number,damage:number,hits:number,block:number,strength:number,expose:boolean}[],
 * width?:number, max_damage?:number, accepted?:number, rejected?:number, loops?:number,
 * seed?:string, last_layout?:number, door?:number[],
 * layouts?:{id:number, key:number, hits:number, shortcut:boolean, edges:number[][]}[]}} Report
 * @typedef {{valid:false, error:string} | {valid:true, choice_label:string, choice_count:number,
 * prefix_trace:Step[], siblings:{choice:number, verdict:string, stats:Stats, trace:Step[]}[]}} Probe
 */

/** @param {WebAssembly.Module | BufferSource} source */
export async function loadFork(source) {
    const module = source instanceof WebAssembly.Module ? source : await WebAssembly.compile(source)
    if (WebAssembly.Module.imports(module).length) throw new Error('Expected a freestanding module')
    const instance = await WebAssembly.instantiate(module)
    const wasm = /** @type {WebAssembly.Exports & {
     * memory:WebAssembly.Memory, blood_alloc:(size:number, align:number)=>number,
     * blood_free:(ptr:number, size:number)=>void,
     * sap_fork_run:(s:number,m:number,t:number,p:bigint,out:number,cap:number)=>number,
     * sap_fork_probe_capsule:(s:number,ptr:number,len:number,i:number,out:number,cap:number)=>number
     * }} */ (instance.exports)

    /** @param {(out:number, ptr:number)=>number} fn @param {Uint8Array | null} input */
    function call(fn, input = null) {
        const size = capacity + (input?.length ?? 0)
        const out = wasm.blood_alloc(size, 16) >>> 0
        if (!out) throw new Error('Wasm allocation failed')
        try {
            const ptr = out + capacity
            if (input) new Uint8Array(wasm.memory.buffer, ptr, input.length).set(input)
            const n = fn(out, ptr)
            if (n === -1) throw new RangeError('Invalid scenario, mode or strategy')
            if (n === -2) throw new RangeError('Output buffer too small')
            if (n < 0 || n > capacity) throw new Error('Search failed to produce evidence')
            // The search can grow memory and detach any earlier views.
            return JSON.parse(decoder.decode(new Uint8Array(wasm.memory.buffer, out, n)))
        } finally {
            wasm.blood_free(out, size)
        }
    }

    return {
        /**
         * @param {number} scenarioId
         * @param {number} [modeId]
         * @param {number} [strategyId]
         * @param {number | bigint} [param]
         * @returns {Report}
         */
        runScenario(scenarioId, modeId = 0, strategyId = 0, param = 0n) {
            return call(out => wasm.sap_fork_run(u32(scenarioId), u32(modeId), u32(strategyId),
                u64(param), out, capacity))
        },

        /**
         * @param {number} scenarioId
         * @param {Uint8Array} bytes
         * @param {number} [choiceIdx]
         * @returns {Probe}
         */
        probeCapsule(scenarioId, bytes, choiceIdx = allChoices) {
            if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected capsule bytes')
            if (bytes.length > capacity) return { valid: false, error: 'InvalidCapsule' }
            return call((out, ptr) => wasm.sap_fork_probe_capsule(u32(scenarioId), ptr,
                bytes.length, u32(choiceIdx), out, capacity), bytes)
        },
    }
}
