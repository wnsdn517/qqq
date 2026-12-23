// WebAssembly exports (wasm32 only). The page's worker instantiates the module with { env: { now } } and calls
// init() once, then search(...) per move; results are read back with res_*().
use crate::search::*;

#[link(wasm_import_module = "env")]
extern "C" { fn now() -> f64; }
fn clock() -> f64 { unsafe { now() } }

static WEIGHTS: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/", env!("REVERSI_WEIGHTS")))      /* set by build.sh */;

static mut ENGINE: Option<Searcher> = None;
static mut LAST: Option<Result> = None;

fn eng() -> &'static mut Searcher { unsafe { (*std::ptr::addr_of_mut!(ENGINE)).as_mut().unwrap() } }

/// Allocates the transposition table (2^tt_bits entries of 16 bytes) and loads the weights; 1 on success.
#[no_mangle]
pub extern "C" fn init(tt_bits: u32) -> i32 {
    unsafe {
        let mut s = Searcher::new(clock, tt_bits.clamp(12, 24));
        let ok = s.ev.load(WEIGHTS);
        *std::ptr::addr_of_mut!(ENGINE) = Some(s);
        ok as i32
    }
}

#[no_mangle] pub extern "C" fn clear() { eng().clear_tt(); }
#[no_mangle] pub extern "C" fn seed(lo: u32, hi: u32) { eng().seed(((hi as u64) << 32) | lo as u64); }

/// Best move for the side to move (0..63 = row * 8 + col, 64 = pass by choice, -1 when it cannot move).
/// rule: 0 passes are forced, 1 free, 2 none (see search.rs); passed: the other side has just passed.
#[no_mangle]
pub extern "C" fn search(black_lo: u32, black_hi: u32, white_lo: u32, white_hi: u32, black_to_move: i32,
                         time_ms: f64, max_depth: i32, exact: i32, wld: i32, noise: i32, variety: i32, mpc: f64, rule: i32, passed: i32) -> i32 {
    let black = ((black_hi as u64) << 32) | black_lo as u64;
    let white = ((white_hi as u64) << 32) | white_lo as u64;
    let p = Params { time_ms, max_depth, exact: exact.max(0) as u32, wld: wld.max(0) as u32, noise, ponder: false, variety };
    eng().mpc_t = mpc as f32;
    eng().set_rule(rule as u8);
    let r = eng().search_root(black, white, black_to_move != 0, passed != 0, &p);
    let mv = r.mv;
    unsafe { *std::ptr::addr_of_mut!(LAST) = Some(r); }
    mv
}

fn last() -> &'static Result { unsafe { (*std::ptr::addr_of!(LAST)).as_ref().unwrap() } }
/// Score of the last search: discs when res_kind() is 1 (exact) or 2 (win/draw/loss), else evaluation units (64 per disc).
#[no_mangle] pub extern "C" fn res_score() -> i32 { last().score }
#[no_mangle] pub extern "C" fn res_depth() -> i32 { last().depth }
#[no_mangle] pub extern "C" fn res_kind() -> i32 { last().kind as i32 }
#[no_mangle] pub extern "C" fn res_nodes() -> f64 { last().nodes as f64 }
