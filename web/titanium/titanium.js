let wasm_bindgen;
(function() {
    const __exports = {};
    let script_src;
    if (typeof document !== 'undefined' && document.currentScript !== null) {
        script_src = new URL(document.currentScript.src, location.href).toString();
    }
    let wasm = undefined;

    function addToExternrefTable0(obj) {
        const idx = wasm.__externref_table_alloc();
        wasm.__wbindgen_export_2.set(idx, obj);
        return idx;
    }

    function handleError(f, args) {
        try {
            return f.apply(this, args);
        } catch (e) {
            const idx = addToExternrefTable0(e);
            wasm.__wbindgen_exn_store(idx);
        }
    }

    const cachedTextDecoder = (typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { ignoreBOM: true, fatal: true }) : { decode: () => { throw Error('TextDecoder not available') } } );

    if (typeof TextDecoder !== 'undefined') { cachedTextDecoder.decode(); };

    let cachedUint8ArrayMemory0 = null;

    function getUint8ArrayMemory0() {
        if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
            cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
        }
        return cachedUint8ArrayMemory0;
    }

    function getStringFromWasm0(ptr, len) {
        ptr = ptr >>> 0;
        return cachedTextDecoder.decode(getUint8ArrayMemory0().subarray(ptr, ptr + len));
    }

    function isLikeNone(x) {
        return x === undefined || x === null;
    }
    /**
     * Read the last captured panic message (see `panic_capture`). Returns "" if no
     * panic has occurred. Safe to call after a trapped threaded search.
     * @returns {string}
     */
    __exports.last_panic = function() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.last_panic();
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    };

    /**
     * @returns {number}
     */
    __exports.helper_starts = function() {
        const ret = wasm.helper_starts();
        return ret >>> 0;
    };

    let WASM_VECTOR_LEN = 0;

    const cachedTextEncoder = (typeof TextEncoder !== 'undefined' ? new TextEncoder('utf-8') : { encode: () => { throw Error('TextEncoder not available') } } );

    const encodeString = (typeof cachedTextEncoder.encodeInto === 'function'
        ? function (arg, view) {
        return cachedTextEncoder.encodeInto(arg, view);
    }
        : function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
            read: arg.length,
            written: buf.length
        };
    });

    function passStringToWasm0(arg, malloc, realloc) {

        if (realloc === undefined) {
            const buf = cachedTextEncoder.encode(arg);
            const ptr = malloc(buf.length, 1) >>> 0;
            getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
            WASM_VECTOR_LEN = buf.length;
            return ptr;
        }

        let len = arg.length;
        let ptr = malloc(len, 1) >>> 0;

        const mem = getUint8ArrayMemory0();

        let offset = 0;

        for (; offset < len; offset++) {
            const code = arg.charCodeAt(offset);
            if (code > 0x7F) break;
            mem[ptr + offset] = code;
        }

        if (offset !== len) {
            if (offset !== 0) {
                arg = arg.slice(offset);
            }
            ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
            const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
            const ret = encodeString(arg, view);

            offset += ret.written;
            ptr = realloc(ptr, len, offset, 1) >>> 0;
        }

        WASM_VECTOR_LEN = offset;
        return ptr;
    }
    /**
     * CAT v3 heatmap JSON for the website overlay (`catHeatmap.js`).
     *
     * Stateless: rebuilds the board from the full move list each call. Prefer
     * `WasmCatEngine` (below), which keeps the board warm and only applies the new
     * move — the overlay was re-replaying the whole game on every ply.
     * @param {string} moves
     * @returns {string}
     */
    __exports.cat_snapshot = function(moves) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ptr0 = passStringToWasm0(moves, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            const ret = wasm.cat_snapshot(ptr0, len0);
            deferred2_0 = ret[0];
            deferred2_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    };

    /**
     * JSON build identity for browser debug panel / console.
     * @returns {string}
     */
    __exports.wasm_build_identity_json = function() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.wasm_build_identity_json();
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    };

    function takeFromExternrefTable0(idx) {
        const value = wasm.__wbindgen_export_2.get(idx);
        wasm.__externref_table_dealloc(idx);
        return value;
    }

    const WasmCatEngineFinalization = (typeof FinalizationRegistry === 'undefined')
        ? { register: () => {}, unregister: () => {} }
        : new FinalizationRegistry(ptr => wasm.__wbg_wasmcatengine_free(ptr >>> 0, 1));
    /**
     * Warm, single-purpose CAT instance for the overlay worker. Holds the board
     * across plies: forward play applies only the appended move(s); undo/jump
     * rebuilds from the longest common prefix. No search, no thread pool — its only
     * job is to return the CAT snapshot for the current node fast.
     */
    class WasmCatEngine {

        __destroy_into_raw() {
            const ptr = this.__wbg_ptr;
            this.__wbg_ptr = 0;
            WasmCatEngineFinalization.unregister(this);
            return ptr;
        }

        free() {
            const ptr = this.__destroy_into_raw();
            wasm.__wbg_wasmcatengine_free(ptr, 0);
        }
        /**
         * LMR plan JSON — `lmr_aggression_percent` is viz tuning, -500..150.
         * @param {string} moves
         * @param {number} time_ms
         * @param {number} id_depth
         * @param {number} lmr_aggression_percent
         * @returns {string}
         */
        lmr_snapshot(moves, time_ms, id_depth, lmr_aggression_percent) {
            let deferred2_0;
            let deferred2_1;
            try {
                const ptr0 = passStringToWasm0(moves, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                const len0 = WASM_VECTOR_LEN;
                const ret = wasm.wasmcatengine_lmr_snapshot(this.__wbg_ptr, ptr0, len0, time_ms, id_depth, lmr_aggression_percent);
                deferred2_0 = ret[0];
                deferred2_1 = ret[1];
                return getStringFromWasm0(ret[0], ret[1]);
            } finally {
                wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
            }
        }
        /**
         * @returns {number}
         */
        get_cat_distance_bias_bp() {
            const ret = wasm.wasmcatengine_get_cat_distance_bias_bp(this.__wbg_ptr);
            return ret;
        }
        /**
         * Path tilt for CAT heat visualization (basis points). Visualization worker only.
         * @param {number} bias
         */
        set_cat_distance_bias_bp(bias) {
            wasm.wasmcatengine_set_cat_distance_bias_bp(this.__wbg_ptr, bias);
        }
        /**
         * @returns {number}
         */
        static default_cat_distance_bias_bp() {
            const ret = wasm.wasmcatengine_default_cat_distance_bias_bp();
            return ret;
        }
        constructor() {
            const ret = wasm.wasmcatengine_new();
            this.__wbg_ptr = ret >>> 0;
            WasmCatEngineFinalization.register(this, this.__wbg_ptr, this);
            return this;
        }
        /**
         * CAT JSON for `moves` (space-separated algebraic), reusing the warm board.
         * @param {string} moves
         * @returns {string}
         */
        snapshot(moves) {
            let deferred2_0;
            let deferred2_1;
            try {
                const ptr0 = passStringToWasm0(moves, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
                const len0 = WASM_VECTOR_LEN;
                const ret = wasm.wasmcatengine_snapshot(this.__wbg_ptr, ptr0, len0);
                deferred2_0 = ret[0];
                deferred2_1 = ret[1];
                return getStringFromWasm0(ret[0], ret[1]);
            } finally {
                wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
            }
        }
    }
    __exports.WasmCatEngine = WasmCatEngine;

    const WasmEngineFinalization = (typeof FinalizationRegistry === 'undefined')
        ? { register: () => {}, unregister: () => {} }
        : new FinalizationRegistry(ptr => wasm.__wbg_wasmengine_free(ptr >>> 0, 1));
    /**
     * Warm Titanium v17 session. TT and history persist between plies.
     */
    class WasmEngine {

        static __wrap(ptr) {
            ptr = ptr >>> 0;
            const obj = Object.create(WasmEngine.prototype);
            obj.__wbg_ptr = ptr;
            WasmEngineFinalization.register(obj, obj.__wbg_ptr, obj);
            return obj;
        }

        __destroy_into_raw() {
            const ptr = this.__wbg_ptr;
            this.__wbg_ptr = 0;
            WasmEngineFinalization.unregister(this);
            return ptr;
        }

        free() {
            const ptr = this.__destroy_into_raw();
            wasm.__wbg_wasmengine_free(ptr, 0);
        }
        /**
         * @param {number} movetime_ms
         * @param {number} _max_nodes
         * @param {number} max_depth
         * @param {number} threads
         * @param {Function | null} [on_progress]
         * @returns {string}
         */
        go_threads(movetime_ms, _max_nodes, max_depth, threads, on_progress) {
            let deferred1_0;
            let deferred1_1;
            try {
                const ret = wasm.wasmengine_go_threads(this.__wbg_ptr, movetime_ms, _max_nodes, max_depth, threads, isLikeNone(on_progress) ? 0 : addToExternrefTable0(on_progress));
                deferred1_0 = ret[0];
                deferred1_1 = ret[1];
                return getStringFromWasm0(ret[0], ret[1]);
            } finally {
                wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
            }
        }
        /**
         * @returns {string}
         */
        engine_mode() {
            let deferred1_0;
            let deferred1_1;
            try {
                const ret = wasm.wasmengine_engine_mode(this.__wbg_ptr);
                deferred1_0 = ret[0];
                deferred1_1 = ret[1];
                return getStringFromWasm0(ret[0], ret[1]);
            } finally {
                wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
            }
        }
        /**
         * @returns {string}
         */
        legal_moves() {
            let deferred1_0;
            let deferred1_1;
            try {
                const ret = wasm.wasmengine_legal_moves(this.__wbg_ptr);
                deferred1_0 = ret[0];
                deferred1_1 = ret[1];
                return getStringFromWasm0(ret[0], ret[1]);
            } finally {
                wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
            }
        }
        /**
         * @param {number} n
         */
        set_multipv(n) {
            wasm.wasmengine_set_multipv(this.__wbg_ptr, n);
        }
        /**
         * @param {number} movetime_ms
         * @param {number} _max_nodes
         * @param {number} max_depth
         * @param {number} threads
         * @param {Function | null} [on_progress]
         * @returns {string}
         */
        go_threads_json(movetime_ms, _max_nodes, max_depth, threads, on_progress) {
            let deferred1_0;
            let deferred1_1;
            try {
                const ret = wasm.wasmengine_go_threads_json(this.__wbg_ptr, movetime_ms, _max_nodes, max_depth, threads, isLikeNone(on_progress) ? 0 : addToExternrefTable0(on_progress));
                deferred1_0 = ret[0];
                deferred1_1 = ret[1];
                return getStringFromWasm0(ret[0], ret[1]);
            } finally {
                wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
            }
        }
        /**
         * @param {boolean} enabled
         */
        set_root_scores(enabled) {
            wasm.wasmengine_set_root_scores(this.__wbg_ptr, enabled);
        }
        /**
         * @returns {string}
         */
        last_stop_reason() {
            let deferred1_0;
            let deferred1_1;
            try {
                const ret = wasm.wasmengine_last_stop_reason(this.__wbg_ptr);
                deferred1_0 = ret[0];
                deferred1_1 = ret[1];
                return getStringFromWasm0(ret[0], ret[1]);
            } finally {
                wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
            }
        }
        /**
         * @returns {number}
         */
        last_search_depth() {
            const ret = wasm.wasmengine_last_search_depth(this.__wbg_ptr);
            return ret;
        }
        /**
         * @returns {bigint}
         */
        last_search_nodes() {
            const ret = wasm.wasmengine_last_search_nodes(this.__wbg_ptr);
            return BigInt.asUintN(64, ret);
        }
        /**
         * @param {number} movetime_ms
         * @param {number} _max_nodes
         * @param {number} max_depth
         * @param {Function | null} [on_progress]
         * @returns {string}
         */
        go(movetime_ms, _max_nodes, max_depth, on_progress) {
            let deferred1_0;
            let deferred1_1;
            try {
                const ret = wasm.wasmengine_go(this.__wbg_ptr, movetime_ms, _max_nodes, max_depth, isLikeNone(on_progress) ? 0 : addToExternrefTable0(on_progress));
                deferred1_0 = ret[0];
                deferred1_1 = ret[1];
                return getStringFromWasm0(ret[0], ret[1]);
            } finally {
                wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
            }
        }
        /**
         * `tier`: 3 = CAT 500, 4 = CAT 800, 5 = CAT 1000. Other values use CAT 800.
         * Production Titanium v19 — live NNUE weights, latest search graft.
         * @param {number} tier
         */
        constructor(tier) {
            const ret = wasm.wasmengine_new(tier);
            this.__wbg_ptr = ret >>> 0;
            WasmEngineFinalization.register(this, this.__wbg_ptr, this);
            return this;
        }
        reset() {
            wasm.wasmengine_reset(this.__wbg_ptr);
        }
        /**
         * @returns {number}
         */
        winner() {
            const ret = wasm.wasmengine_winner(this.__wbg_ptr);
            return ret;
        }
        /**
         * Legacy website Titanium v17 — frozen NNUE snapshot for comparison vs v18.
         * @param {number} tier
         * @returns {WasmEngine}
         */
        static new_v17(tier) {
            const ret = wasm.wasmengine_new_v17(tier);
            return WasmEngine.__wrap(ret);
        }
        /**
         * Production Titanium v18 — frozen reference (live NNUE weights at v18 freeze point).
         * @param {number} tier
         * @returns {WasmEngine}
         */
        static new_v18(tier) {
            const ret = wasm.wasmengine_new_v18(tier);
            return WasmEngine.__wrap(ret);
        }
        /**
         * Production Titanium v19 — live NNUE weights (updated by deploy / training).
         * @param {number} tier
         * @returns {WasmEngine}
         */
        static new_v19(tier) {
            const ret = wasm.wasmengine_new(tier);
            return WasmEngine.__wrap(ret);
        }
        /**
         * @param {string} moves
         * @returns {number}
         */
        position(moves) {
            const ptr0 = passStringToWasm0(moves, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            const ret = wasm.wasmengine_position(this.__wbg_ptr, ptr0, len0);
            if (ret[2]) {
                throw takeFromExternrefTable0(ret[1]);
            }
            return ret[0] >>> 0;
        }
        /**
         * @param {string} mv
         * @returns {boolean}
         */
        make_move(mv) {
            const ptr0 = passStringToWasm0(mv, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            const ret = wasm.wasmengine_make_move(this.__wbg_ptr, ptr0, len0);
            return ret !== 0;
        }
    }
    __exports.WasmEngine = WasmEngine;

    async function __wbg_load(module, imports) {
        if (typeof Response === 'function' && module instanceof Response) {
            if (typeof WebAssembly.instantiateStreaming === 'function') {
                try {
                    return await WebAssembly.instantiateStreaming(module, imports);

                } catch (e) {
                    if (module.headers.get('Content-Type') != 'application/wasm') {
                        console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                    } else {
                        throw e;
                    }
                }
            }

            const bytes = await module.arrayBuffer();
            return await WebAssembly.instantiate(bytes, imports);

        } else {
            const instance = await WebAssembly.instantiate(module, imports);

            if (instance instanceof WebAssembly.Instance) {
                return { instance, module };

            } else {
                return instance;
            }
        }
    }

    function __wbg_get_imports() {
        const imports = {};
        imports.wbg = {};
        imports.wbg.__wbg_call_672a4d21634d4a24 = function() { return handleError(function (arg0, arg1) {
            const ret = arg0.call(arg1);
            return ret;
        }, arguments) };
        imports.wbg.__wbg_call_7cccdd69e0791ae2 = function() { return handleError(function (arg0, arg1, arg2) {
            const ret = arg0.call(arg1, arg2);
            return ret;
        }, arguments) };
        imports.wbg.__wbg_error_47c6d78f91b8624b = function(arg0, arg1) {
            console.error(getStringFromWasm0(arg0, arg1));
        };
        imports.wbg.__wbg_newnoargs_105ed471475aaf50 = function(arg0, arg1) {
            const ret = new Function(getStringFromWasm0(arg0, arg1));
            return ret;
        };
        imports.wbg.__wbg_now_2c95c9de01293173 = function(arg0) {
            const ret = arg0.now();
            return ret;
        };
        imports.wbg.__wbg_performance_7a3ffd0b17f663ad = function(arg0) {
            const ret = arg0.performance;
            return ret;
        };
        imports.wbg.__wbg_static_accessor_GLOBAL_88a902d13a557d07 = function() {
            const ret = typeof global === 'undefined' ? null : global;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        };
        imports.wbg.__wbg_static_accessor_GLOBAL_THIS_56578be7e9f832b0 = function() {
            const ret = typeof globalThis === 'undefined' ? null : globalThis;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        };
        imports.wbg.__wbg_static_accessor_SELF_37c5d418e4bf5819 = function() {
            const ret = typeof self === 'undefined' ? null : self;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        };
        imports.wbg.__wbg_static_accessor_WINDOW_5de37043a91a9c40 = function() {
            const ret = typeof window === 'undefined' ? null : window;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        };
        imports.wbg.__wbindgen_error_new = function(arg0, arg1) {
            const ret = new Error(getStringFromWasm0(arg0, arg1));
            return ret;
        };
        imports.wbg.__wbindgen_init_externref_table = function() {
            const table = wasm.__wbindgen_export_2;
            const offset = table.grow(4);
            table.set(0, undefined);
            table.set(offset + 0, undefined);
            table.set(offset + 1, null);
            table.set(offset + 2, true);
            table.set(offset + 3, false);
            ;
        };
        imports.wbg.__wbindgen_is_undefined = function(arg0) {
            const ret = arg0 === undefined;
            return ret;
        };
        imports.wbg.__wbindgen_string_new = function(arg0, arg1) {
            const ret = getStringFromWasm0(arg0, arg1);
            return ret;
        };
        imports.wbg.__wbindgen_throw = function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        };

        return imports;
    }

    function __wbg_init_memory(imports, memory) {

    }

    function __wbg_finalize_init(instance, module) {
        wasm = instance.exports;
        __wbg_init.__wbindgen_wasm_module = module;
        cachedUint8ArrayMemory0 = null;


        wasm.__wbindgen_start();
        return wasm;
    }

    function initSync(module) {
        if (wasm !== undefined) return wasm;


        if (typeof module !== 'undefined') {
            if (Object.getPrototypeOf(module) === Object.prototype) {
                ({module} = module)
            } else {
                console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
            }
        }

        const imports = __wbg_get_imports();

        __wbg_init_memory(imports);

        if (!(module instanceof WebAssembly.Module)) {
            module = new WebAssembly.Module(module);
        }

        const instance = new WebAssembly.Instance(module, imports);

        return __wbg_finalize_init(instance, module);
    }

    async function __wbg_init(module_or_path) {
        if (wasm !== undefined) return wasm;


        if (typeof module_or_path !== 'undefined') {
            if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
                ({module_or_path} = module_or_path)
            } else {
                console.warn('using deprecated parameters for the initialization function; pass a single object instead')
            }
        }

        if (typeof module_or_path === 'undefined' && typeof script_src !== 'undefined') {
            module_or_path = script_src.replace(/\.js$/, '_bg.wasm');
        }
        const imports = __wbg_get_imports();

        if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
            module_or_path = fetch(module_or_path);
        }

        __wbg_init_memory(imports);

        const { instance, module } = await __wbg_load(await module_or_path, imports);

        return __wbg_finalize_init(instance, module);
    }

    wasm_bindgen = Object.assign(__wbg_init, { initSync }, __exports);

})();
