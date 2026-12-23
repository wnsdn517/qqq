// Connect 4 (7 x 6): exact scores of every position up to a chosen ply.
//
//   GPU:  nvcc -O3 -std=c++17 -o c4solve c4solve.cu
//   CPU:  g++ -O3 -march=native -std=c++17 -pthread -x c++ -o c4cpu c4solve.cu     (same search, for checking)
//
//   ./c4solve --selftest                      compare with a separate plain solver
//   ./c4solve --query 4455 --dir out         exact score of every move after the columns 4,4,5,5 (1 to 7)
//   ./c4solve --ply 12 --dir out              solve; run the same command again to go on after a stop
//
// Score of a position, for the side to move: 0 draw, +n win, -n loss; n = 1 when the winner's last stone
// is their 21st, 2 when it is their 20th, and so on. Bigger is faster.
//
// 1. List every unfinished position after P stones (mirror images once).
// 2. Solve them on the GPU: each lane runs its own null-window alpha-beta, all lanes share one table.
// 3. A position that needs more than the node budget is replaced by its children (next ply), and so on.
// 4. Carry the scores back up to the empty board.
#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <random>
#include <string>
#include <sys/stat.h>
#include <vector>
#ifdef __CUDACC__
#include <cuda_runtime.h>
#define HD __host__ __device__ __forceinline__
#else
#include <thread>
#define HD inline
#endif
typedef uint64_t u64;
typedef uint32_t u32;

// ---------- board: 7 bits per column, bit 0 is the bottom, bit 6 stays empty ----------
#define BOTTOM 0x40810204081ULL                     // lowest cell of each column
#define BOARD  (BOTTOM * 63ULL)                     // the 42 cells
#define COLUMN(c) (63ULL << ((c) * 7))

HD int popc(u64 x) {
#ifdef __CUDA_ARCH__
  return __popcll(x);
#else
  return __builtin_popcountll(x);
#endif
}
// empty cells that would give `p` four in a row
HD u64 winCells(u64 p, u64 mask) {
  u64 r = (p << 1) & (p << 2) & (p << 3);
  for (int d = 6; d <= 8; d++) {
    u64 a = (p << d) & (p << 2 * d), b = (p >> d) & (p >> 2 * d);
    r |= a & (p << 3 * d); r |= a & (p >> d);
    r |= b & (p << d);     r |= b & (p >> 3 * d);
  }
  return r & (BOARD ^ mask);
}
HD u64 playable(u64 mask) { return (mask + BOTTOM) & BOARD; }
// key: in each column a marker bit above the top stone, and below it the stones of the side to move
HD u64 keyOf(u64 cur, u64 mask) { return cur | (mask + BOTTOM); }
HD u64 mirror(u64 k) {
  return ((k & 0x7FULL) << 42) | ((k & (0x7FULL << 7)) << 28) | ((k & (0x7FULL << 14)) << 14) | (k & (0x7FULL << 21))
       | ((k >> 14) & (0x7FULL << 14)) | ((k >> 28) & (0x7FULL << 7)) | ((k >> 42) & 0x7FULL);
}
HD u64 canon(u64 k) { u64 m = mirror(k); return k < m ? k : m; }
HD void decode(u64 k, u64 &cur, u64 &mask) {
  u64 s = k;                                        // fill every column below its marker
  s |= (s >> 1) & (BOTTOM * 63ULL); s |= (s >> 2) & (BOTTOM * 31ULL); s |= (s >> 4) & (BOTTOM * 7ULL);
  mask = (s >> 1) & BOARD; cur = k & mask;
}

// ---------- shared table: one 64-bit word holds the whole key and both bounds, so races cannot mix two entries ----------
// bits 0-48 key, 49-54 lower bound + 21, 55-60 upper bound + 21, 61-63 how much was left to play
HD u64 ttLoad(const u64 *p) {
#ifdef __CUDA_ARCH__
  return *(const volatile u64 *)p;
#else
  return __atomic_load_n(p, __ATOMIC_RELAXED);
#endif
}
HD void ttSave(u64 *p, u64 v) {
#ifdef __CUDA_ARCH__
  *(volatile u64 *)p = v;
#else
  __atomic_store_n(p, v, __ATOMIC_RELAXED);
#endif
}
#define KEYMASK ((1ULL << 49) - 1)
HD u64 mulhi(u64 a, u64 b) {
#ifdef __CUDA_ARCH__
  return __umul64hi(a, b);
#else
  return (u64)(((unsigned __int128)a * b) >> 64);
#endif
}
HD u64 slotOf(u64 key, u64 pairs) {
  u64 h = key * 0x9E3779B97F4A7C15ULL; h ^= h >> 32; h *= 0xD6E8FEB86659FD93ULL;
  return mulhi(h, pairs) * 2;
}

struct Shared {                                     // everything a lane can reach
  u64 *tt; u64 pairs;
  const u64 *keys; const u32 *todo; u32 nTodo;      // positions, and which of them are open
  int8_t *lo, *hi; uint8_t *st;                     // result per position; st: 0 open, 1 solved, 2 too hard, 3 too hard for a raised budget too
  u32 *next;                                        // next entry of todo
  u32 lanes; u64 budget; int ttPly;
  // one per lane
  u32 *task; int8_t *depth, *mode, *want, *llo, *lhi; u64 *nodes, *total;
  // one per lane and depth
  u64 *fcur, *fmask; u32 *fmoves;
};
enum { IDLE = 0, ENTER = 1, RET_LOW = 2, RET_HIGH = 3, OFF = 4 };

HD bool ttProbe(const Shared &S, u64 key, int b, bool &res) {
  const u64 *p = S.tt + slotOf(key, S.pairs);
  u64 e = ttLoad(p);
  if ((e & KEYMASK) != key) { e = ttLoad(p + 1); if ((e & KEYMASK) != key) return false; }
  int lo = (int)((e >> 49) & 63) - 21, hi = (int)((e >> 55) & 63) - 21;
  if (lo >= b) { res = true; return true; }
  if (hi < b) { res = false; return true; }
  return false;
}
HD void ttPut(const Shared &S, u64 key, int m, int b, bool high) {
  int lo = high ? b : -21, hi = high ? 21 : b - 1;
  u64 cls = (u64)((42 - m) >> 2); if (cls > 7) cls = 7;
  u64 *p = S.tt + slotOf(key, S.pairs);
  u64 a = ttLoad(p), c = ttLoad(p + 1); int at;
  u64 old = 0;
  if ((a & KEYMASK) == key) { at = 0; old = a; }
  else if ((c & KEYMASK) == key) { at = 1; old = c; }
  else at = cls >= (a >> 61) ? 0 : 1;               // the first place prefers positions with more left to play
  if (old) {
    int l = (int)((old >> 49) & 63) - 21, h = (int)((old >> 55) & 63) - 21;
    if (l > lo) lo = l;
    if (h < hi) hi = h;
  }
  ttSave(p + at, key | ((u64)(lo + 21) << 49) | ((u64)(hi + 21) << 55) | (cls << 61));
}
// next question for a position whose score is in lo..hi: is it at least b? (looks near 0 first)
HD int nextB(int lo, int hi) {
  int med = lo + (hi - lo) / 2;
  if (med <= 0 && lo / 2 < med) med = lo / 2;
  else if (med >= 0 && hi / 2 > med) med = hi / 2;
  return med + 1;
}

// runs one lane for `steps` steps; its state stays in memory between calls
HD void runLane(const Shared &S, u32 lane, u32 steps) {
  int mode = S.mode[lane]; if (mode == OFF) return;
  int d = S.depth[lane], b0 = S.want[lane], lo = S.llo[lane], hi = S.lhi[lane];
  u32 task = S.task[lane]; u64 nodes = S.nodes[lane], total = 0;
  u64 cur = 0, mask = 0; const u64 L = S.lanes;
#define AT(k) ((u64)(k) * L + lane)
  if (mode == ENTER) { cur = S.fcur[AT(d)]; mask = S.fmask[AT(d)]; }

  for (u32 step = 0; step < steps; step++) {
    if (mode == IDLE) {
#ifdef __CUDA_ARCH__
      u32 i = atomicAdd(S.next, 1u);
#else
      u32 i = __atomic_fetch_add(S.next, 1u, __ATOMIC_RELAXED);
#endif
      if (i >= S.nTodo) { mode = OFF; break; }
      task = S.todo[i]; decode(S.keys[task], cur, mask);
      int m = popc(mask); lo = -((42 - m) / 2); hi = (41 - m) / 2;
      nodes = 0; d = 0; b0 = nextB(lo, hi); mode = ENTER;
      S.fcur[AT(0)] = cur; S.fmask[AT(0)] = mask;
    }
    if (mode == ENTER) {                            // the side to move has no win in one here
      nodes++; total++;
      const int b = (d & 1) ? 1 - b0 : b0, m = popc(mask);
      u64 can = playable(mask), opp = winCells(cur ^ mask, mask), forced = can & opp;
      if (forced) can = (forced & (forced - 1)) ? 0 : forced;
      can &= ~(opp >> 1);                           // never play right under a winning cell of the opponent
      int res = -1;
      if (!can) res = -((42 - m) / 2) >= b;
      else if (m >= 40) res = 0 >= b;
      else if ((41 - m) / 2 < b) res = 0;
      else if (-((40 - m) / 2) >= b) res = 1;
      else if (m <= S.ttPly && d > 0) { bool r; if (ttProbe(S, canon(keyOf(cur, mask)), b, r)) res = r; }
      if (res >= 0) mode = res ? RET_HIGH : RET_LOW;
      else {
        // moves that make the most winning cells first, then the centre; packed 3 bits each, first move lowest
        u32 list = 0; int n = 0; int sc[7];
        for (int k = 0; k < 7; k++) {
          int c = (k & 1) ? 3 - (k + 1) / 2 : 3 + k / 2;
          u64 mv = can & COLUMN(c); if (!mv) continue;
          int s = popc(winCells(cur | mv, mask)), at = n++;
          while (at > 0 && sc[at - 1] < s) { sc[at] = sc[at - 1]; at--; }
          sc[at] = s;
          u32 low = list & ((1u << 3 * at) - 1);
          list = low | ((u32)c << 3 * at) | ((list ^ low) << 3);
        }
        int c = list & 7; list >>= 3; n--;
        S.fcur[AT(d)] = cur; S.fmask[AT(d)] = mask; S.fmoves[AT(d)] = list | ((u32)n << 24);
        u64 mv = can & COLUMN(c);
        cur ^= mask; mask |= mv; d++;               // now from the other side
      }
    }
    for (int pops = 0; pops < 4 && (mode == RET_LOW || mode == RET_HIGH); pops++) {
      const bool high = mode == RET_HIGH;
      if (d == 0) {                                 // one question about the position itself is answered
        if (high) lo = b0; else hi = b0 - 1;
        if (lo >= hi) { S.lo[task] = (int8_t)lo; S.hi[task] = (int8_t)hi; S.st[task] = 1; mode = IDLE; }
        else { b0 = nextB(lo, hi); decode(S.keys[task], cur, mask); mode = ENTER; }
        break;
      }
      d--;
      const int b = (d & 1) ? 1 - b0 : b0;
      u64 pc = S.fcur[AT(d)], pm = S.fmask[AT(d)];
      if (high) {                                   // that move did not reach b: try the next one
        u32 f = S.fmoves[AT(d)], n = f >> 24;
        if (n) {
          u32 list = f & 0xFFFFFFu; int c = list & 7;
          S.fmoves[AT(d)] = (list >> 3) | ((n - 1) << 24);
          u64 mv = playable(pm) & COLUMN(c);
          cur = pc ^ pm; mask = pm | mv; d++; mode = ENTER;
          break;
        }
        mode = RET_LOW;
      } else mode = RET_HIGH;
      int m = popc(pm);
      if (m <= S.ttPly) ttPut(S, canon(keyOf(pc, pm)), m, b, mode == RET_HIGH);
    }
    if (mode != IDLE && nodes > S.budget) { S.lo[task] = (int8_t)lo; S.hi[task] = (int8_t)hi; S.st[task] = 2; mode = IDLE; }
  }
  if (mode == ENTER) { S.fcur[AT(d)] = cur; S.fmask[AT(d)] = mask; }
  S.mode[lane] = (int8_t)mode; S.depth[lane] = (int8_t)d; S.want[lane] = (int8_t)b0; S.llo[lane] = (int8_t)lo; S.lhi[lane] = (int8_t)hi;
  S.task[lane] = task; S.nodes[lane] = nodes; S.total[lane] += total;
}

// ---------- the two machines ----------
#ifdef __CUDACC__
#define OK(x) do { cudaError_t e_ = (x); if (e_ != cudaSuccess) { fprintf(stderr, "CUDA: %s (line %d)\n", cudaGetErrorString(e_), __LINE__); exit(1); } } while (0)
__global__ void kernel(Shared S, u32 steps) { runLane(S, blockIdx.x * blockDim.x + threadIdx.x, steps); }
__global__ void kSum(const u64 *total, const int8_t *mode, u32 n, u64 *out) {
  u32 i = blockIdx.x * blockDim.x + threadIdx.x; if (i >= n) return;
  atomicAdd((unsigned long long *)out, (unsigned long long)total[i]);
  if (mode[i] != OFF) atomicAdd((unsigned long long *)out + 1, 1ULL);
}
template <class T> T *mk(u64 n) { T *p; OK(cudaMalloc(&p, n * sizeof(T))); OK(cudaMemset(p, 0, n * sizeof(T))); return p; }
template <class T> void rel(T *p) { cudaFree((void *)p); }
template <class T> void put(T *d, const T *s, u64 n) { OK(cudaMemcpy((void *)d, s, n * sizeof(T), cudaMemcpyHostToDevice)); }
template <class T> void get(T *d, const T *s, u64 n) { OK(cudaMemcpy(d, s, n * sizeof(T), cudaMemcpyDeviceToHost)); }
void clr(void *p, u64 n) { OK(cudaMemset(p, 0, n)); }
void launch(const Shared &S, u32 steps) { kernel<<<S.lanes / 128, 128>>>(S, steps); OK(cudaDeviceSynchronize()); }
void sum(const Shared &S, u64 *box, u64 out[2]) { clr(box, 16); kSum<<<S.lanes / 128, 128>>>(S.total, S.mode, S.lanes, box); get(out, box, 2); }
#else
template <class T> T *mk(u64 n) { return (T *)calloc(n, sizeof(T)); }
template <class T> void rel(T *p) { free((void *)p); }
template <class T> void put(T *d, const T *s, u64 n) { memcpy((void *)d, s, n * sizeof(T)); }
template <class T> void get(T *d, const T *s, u64 n) { memcpy((void *)d, s, n * sizeof(T)); }
void clr(void *p, u64 n) { memset(p, 0, n); }
void launch(const Shared &S, u32 steps) {
  std::vector<std::thread> t;
  for (u32 i = 0; i < S.lanes; i++) t.emplace_back([&S, i, steps] { runLane(S, i, steps); });
  for (auto &x : t) x.join();
}
void sum(const Shared &S, u64 *, u64 out[2]) { out[0] = out[1] = 0; for (u32 i = 0; i < S.lanes; i++) { out[0] += S.total[i]; out[1] += S.mode[i] != OFF; } }
#endif

double now() { return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count(); }
struct Options { int ply = 12; std::string dir = "."; u64 budget = 300000; u32 lanes = 0; double tableGB = 0; double slice = 1.0, save = 120; int ttPly = 36, sample = 0; bool selftest = false, query = false; std::string moves; double stopAfter = 0; } O;
Shared G; u64 *BOX; double T0; u64 ALLNODES = 0;

void setup() {
  memset(&G, 0, sizeof G);
#ifdef __CUDACC__
  cudaDeviceProp p; OK(cudaGetDeviceProperties(&p, 0));
  if (!O.lanes) O.lanes = (u32)p.multiProcessorCount * 4096;
  O.lanes = std::max(128u, O.lanes / 128 * 128);
#else
  if (!O.lanes) O.lanes = std::max(1u, std::thread::hardware_concurrency());
#endif
  u32 L = G.lanes = O.lanes;
  G.task = mk<u32>(L); G.depth = mk<int8_t>(L); G.mode = mk<int8_t>(L); G.want = mk<int8_t>(L); G.llo = mk<int8_t>(L); G.lhi = mk<int8_t>(L);
  G.nodes = mk<u64>(L); G.total = mk<u64>(L); G.next = mk<u32>(1); BOX = mk<u64>(2);
  G.fcur = mk<u64>((u64)L * 43); G.fmask = mk<u64>((u64)L * 43); G.fmoves = mk<u32>((u64)L * 43);
  u64 bytes = (u64)(O.tableGB * 1e9);
#ifdef __CUDACC__
  size_t fr, tot; OK(cudaMemGetInfo(&fr, &tot));
  u64 most = fr > 600000000ULL ? (u64)((fr - 400000000ULL) * 0.95) : fr / 2;   // leave room for the lists
  if (!bytes || bytes > most) bytes = most;
  printf("GPU %s, %d units, %u lanes, table %.1f GB\n", p.name, p.multiProcessorCount, L, bytes / 1e9);
#else
  if (!bytes) bytes = 1000000000ULL;
  printf("CPU, %u threads, table %.1f GB\n", L, bytes / 1e9);
#endif
  G.pairs = bytes / 16; G.tt = mk<u64>(G.pairs * 2); G.budget = O.budget; G.ttPly = O.ttPly;
  fflush(stdout);
}

// ---------- files ----------
std::string path(const char *what, int ply) { char b[64]; snprintf(b, sizeof b, "/%s_%02d.bin", what, ply); return O.dir + b; }
const u64 BASE = 300000;                           // budget of the first version; part of the file mark, so its files still load
u64 hashKeys(const std::vector<u64> &k) { u64 h = k.size() * 1000003ULL + BASE; for (u64 x : k) h = (h ^ x) * 0x100000001B3ULL; return h; }
void saveState(int ply, u64 h, const std::vector<int8_t> &lo, const std::vector<int8_t> &hi, const std::vector<uint8_t> &st) {
  std::string f = path("state", ply), t = f + ".tmp"; FILE *o = fopen(t.c_str(), "wb");
  if (!o) { fprintf(stderr, "cannot write %s\n", t.c_str()); exit(1); }
  u64 n = lo.size(); bool ok = fwrite(&h, 8, 1, o) == 1 && fwrite(&n, 8, 1, o) == 1 && fwrite(lo.data(), 1, n, o) == n && fwrite(hi.data(), 1, n, o) == n && fwrite(st.data(), 1, n, o) == n;
  ok = fclose(o) == 0 && ok;
  if (!ok) { fprintf(stderr, "writing %s failed (disk full?)\n", t.c_str()); exit(1); }
  remove(f.c_str()); rename(t.c_str(), f.c_str());
}
bool loadState(int ply, u64 h, std::vector<int8_t> &lo, std::vector<int8_t> &hi, std::vector<uint8_t> &st) {
  FILE *i = fopen(path("state", ply).c_str(), "rb"); if (!i) return false;
  u64 a = 0, n = 0; bool ok = fread(&a, 8, 1, i) == 1 && fread(&n, 8, 1, i) == 1 && a == h && n == lo.size();
  if (ok) {
    std::vector<int8_t> l(n), g(n); std::vector<uint8_t> s(n);
    ok = fread(l.data(), 1, n, i) == n && fread(g.data(), 1, n, i) == n && fread(s.data(), 1, n, i) == n;
    if (ok) { lo.swap(l); hi.swap(g); st.swap(s); }
  }
  fclose(i); return ok;
}

// ---------- lists of positions ----------
void uniq(std::vector<u64> &v) { std::sort(v.begin(), v.end()); v.erase(std::unique(v.begin(), v.end()), v.end()); }
bool winsNow(u64 cur, u64 mask) { return (winCells(cur, mask) & playable(mask)) != 0; }
// children of positions in which nobody can win at once
template <class F> void eachChild(u64 key, F f) {
  u64 cur, mask; decode(key, cur, mask); u64 can = playable(mask);
  for (int c = 0; c < 7; c++) { u64 mv = can & COLUMN(c); if (mv) f(canon(keyOf(cur ^ mask, mask | mv)), c); }
}
int scoreFrom(const std::vector<u64> &kids, const std::vector<int8_t> &val, u64 key, int ply) {
  u64 cur, mask; decode(key, cur, mask);
  if (winsNow(cur, mask)) return (43 - ply) / 2;
  if (ply == 42) return 0;
  int best = -99;
  eachChild(key, [&](u64 k, int) {
    size_t i = std::lower_bound(kids.begin(), kids.end(), k) - kids.begin();
    if (i >= kids.size() || kids[i] != k) { fprintf(stderr, "a child is missing at ply %d\n", ply); exit(1); }
    best = std::max(best, -(int)val[i]);
  });
  return best;
}

// exact score of every position of a sorted list, all with `ply` stones
void solveList(const std::vector<u64> &keys, int ply, std::vector<int8_t> &val, bool files) {
  const u64 n = keys.size(); std::vector<int8_t> lo(n, 0), hi(n, 0); std::vector<uint8_t> st(n, 0); val.assign(n, 0);
  const u64 h = hashKeys(keys);
  if (files && loadState(ply, h, lo, hi, st)) {
    printf("ply %d: going on from the saved file\n", ply);
    // nothing deeper was started: give the positions that were given up early another, longer try
    FILE *deeper = fopen(path("state", ply + 1).c_str(), "rb");
    if (deeper) fclose(deeper);
    else if (G.budget > BASE) { u64 again = 0; for (auto &x : st) if (x == 2) { x = 0; again++; } if (again) printf("ply %d: %llu hard positions get a longer try\n", ply, (unsigned long long)again); }
  }
  std::vector<u32> todo;
  for (u64 i = 0; i < n; i++) if (!st[i]) {
    u64 c, m; decode(keys[i], c, m);
    if (winsNow(c, m)) { lo[i] = hi[i] = (int8_t)((43 - ply) / 2); st[i] = 1; }
    else if (ply >= 40) { lo[i] = 1; hi[i] = 0; st[i] = 2; }       // the last two stones: just play them out
    else todo.push_back((u32)i);
  }
  if (!todo.empty()) {
    printf("ply %d: %llu positions, %zu to solve\n", ply, (unsigned long long)n, todo.size()); fflush(stdout);
    u64 *dk = mk<u64>(n); u32 *dt = mk<u32>(todo.size()); put(dk, keys.data(), n); put(dt, todo.data(), todo.size());
    G.keys = dk; G.todo = dt; G.nTodo = (u32)todo.size(); G.lo = mk<int8_t>(n); G.hi = mk<int8_t>(n); G.st = mk<uint8_t>(n);
    put(G.lo, lo.data(), n); put(G.hi, hi.data(), n); put(G.st, st.data(), n);
    clr(G.mode, G.lanes); clr(G.next, 4); clr(G.total, (u64)G.lanes * 8);
    u32 steps = 256; double t0 = now(), saved = t0, said = 0; u64 s[2] = {0, 0}, before = 0; double tb = t0;
    for (;;) {
      double t = now(); launch(G, steps); double dt1 = now() - t;
      sum(G, BOX, s);
      if (dt1 < O.slice * .7) steps = std::min<u32>(steps * 2, 1u << 26); else if (dt1 > O.slice * 1.5 && steps > 64) steps /= 2;
      bool end = s[1] == 0; double tn = now();
      bool stop = O.stopAfter > 0 && tn - T0 > O.stopAfter;
      if (end || stop || tn - said > 15) {
        u32 nx; get(&nx, G.next, 1); nx = std::min(nx, G.nTodo); double done = (double)(nx > s[1] ? nx - s[1] : 0), el = tn - t0;
        printf("  %6.0f s  done ~%.0f of %u (%.1f%%)  %.0f M nodes/s  %.3g nodes  %llu lanes busy", el, done, G.nTodo, 100. * done / G.nTodo, (s[0] - before) / (tn - tb) / 1e6, (double)s[0], (unsigned long long)s[1]);
        if (done > G.nTodo * .005 && !end) printf("  ~%.0f min left at this ply", el / done * (G.nTodo - done) / 60);
        printf("\n"); fflush(stdout); said = tn; before = s[0]; tb = tn;
      }
      if (end || stop || tn - saved > O.save) {
        get(lo.data(), G.lo, n); get(hi.data(), G.hi, n); get(st.data(), G.st, n);
        if (G.budget > BASE) for (auto &x : st) if (x == 2) x = 3;
        if (files) saveState(ply, h, lo, hi, st);
        saved = now();
      }
      if (stop && !end) { printf("stopped as asked; run the same command to go on\n"); exit(0); }
      if (end) break;
    }
    ALLNODES += s[0];
    rel(dk); rel(dt); rel(G.lo); rel(G.hi); rel(G.st);
  }
  std::vector<u64> kids; u64 hard = 0;
  for (u64 i = 0; i < n; i++) if (st[i] >= 2) { hard++; if (ply < 42) eachChild(keys[i], [&](u64 k, int) { kids.push_back(k); }); }
  std::vector<int8_t> kv;
  if (hard) {
    if (ply < 40) printf("ply %d: %llu positions need more work, going one ply deeper for them\n", ply, (unsigned long long)hard);
    uniq(kids); if (!kids.empty()) solveList(kids, ply + 1, kv, files);
  }
  for (u64 i = 0; i < n; i++) val[i] = st[i] >= 2 ? (int8_t)scoreFrom(kids, kv, keys[i], ply) : lo[i];
}

// ---------- a separate, plain solver, to check against ----------
struct Plain {
  int b[7][6], h[7];
  bool four(int c, int r, int p) {
    static const int D[4][2] = {{1, 0}, {0, 1}, {1, 1}, {1, -1}};
    for (auto &d : D) {
      int n = 1;
      for (int s = -1; s <= 1; s += 2) for (int x = c + s * d[0], y = r + s * d[1]; x >= 0 && x < 7 && y >= 0 && y < 6 && b[x][y] == p; x += s * d[0], y += s * d[1]) n++;
      if (n >= 4) return true;
    }
    return false;
  }
  int solve(int p, int m, int al, int be) {
    if (m == 42) return 0;
    int best = -99;
    for (int c = 0; c < 7; c++) if (h[c] < 6) {
      int r = h[c]++; b[c][r] = p;
      int v = four(c, r, p) ? (43 - m) / 2 : -solve(3 - p, m + 1, -be, -al);
      b[c][r] = 0; h[c]--;
      best = std::max(best, v); al = std::max(al, v); if (al >= be) break;
    }
    return best;
  }
};
int selftest() {
  std::mt19937 rng(4); int bad = 0, all = 0;
  G.budget = 100;                                   // small on purpose: the "too hard" path is tested too
  for (int ply = 28; ply <= 41; ply++) {
    std::vector<u64> keys;
    for (int tries = 0; keys.size() < 400 && tries < 2000000; tries++) {
      Plain P; memset(&P, 0, sizeof P); u64 cur = 0, mask = 0; int m = 0;
      for (; m < ply; m++) {
        int c = rng() % 7, t = 0; while (P.h[c] >= 6 && t++ < 7) c = (c + 1) % 7;
        int r = P.h[c]++; P.b[c][r] = 1 + (m & 1); if (P.four(c, r, 1 + (m & 1))) break;
        u64 mv = 1ULL << (c * 7 + r); cur ^= mask; mask |= mv;
      }
      if (m == ply) keys.push_back(canon(keyOf(cur, mask)));
    }
    uniq(keys); if (keys.empty()) continue;
    std::vector<int8_t> val; solveList(keys, ply, val, false);
    int wrong = 0;
    for (size_t i = 0; i < keys.size(); i++) {
      u64 cur, mask; decode(keys[i], cur, mask); Plain P; memset(&P, 0, sizeof P);
      for (int c = 0; c < 7; c++) for (int r = 0; r < 6; r++) { u64 z = 1ULL << (c * 7 + r); if (mask & z) { P.b[c][r] = (cur & z) ? 1 : 2; P.h[c] = r + 1; } }
      if (P.solve(1, ply, -99, 99) != val[i]) wrong++;
    }
    printf("selftest ply %d: %zu positions, %d wrong\n", ply, keys.size(), wrong); bad += wrong; all += (int)keys.size();
  }
  printf(bad || !all ? "SELFTEST FAILED: %d of %d wrong\n" : "SELFTEST OK: %d wrong of %d\n", bad, all);
  return bad || !all;
}

// exact score of every move in any position; early plies come from the result file, the rest is solved now
int query() {
  u64 cur = 0, mask = 0; int m = 0;
  for (char ch : O.moves) {
    int c = ch - '1'; u64 mv = c >= 0 && c < 7 ? playable(mask) & COLUMN(c) : 0;
    if (!mv) { fprintf(stderr, "move %d (%c) is not possible\n", m + 1, ch); return 2; }
    if (winCells(cur, mask) & mv) { printf("the game is over after move %d\n", m + 1); return 0; }
    cur ^= mask; mask |= mv; m++;
  }
  std::vector<u64> kids; std::vector<int8_t> val; u64 win = winCells(cur, mask), can = playable(mask);
  if (!can) { printf("the board is full: a draw\n"); return 0; }
  for (int c = 0; c < 7; c++) { u64 mv = can & COLUMN(c) & ~win; if (mv) kids.push_back(canon(keyOf(cur ^ mask, mask | mv))); }
  uniq(kids); bool have = false;
  if (FILE *f = fopen((O.dir + "/connect4_scores.bin").c_str(), "rb")) {
    char tag[4]; u32 np = 0, n = 0;
    if (fread(tag, 1, 4, f) == 4 && fread(&np, 4, 1, f) == 1 && !memcmp(tag, "C4S1", 4) && m + 1 < (int)np)
      for (int p = 0; p <= m + 1 && fread(&n, 4, 1, f) == 1; p++) {
        std::vector<u64> k(n); std::vector<int8_t> v(n);
        if (fread(k.data(), 8, n, f) != n || fread(v.data(), 1, n, f) != n) break;
        if (p == m + 1) { have = true; val.clear(); for (u64 x : kids) { size_t i = std::lower_bound(k.begin(), k.end(), x) - k.begin(); if (i >= n || k[i] != x) { have = false; break; } val.push_back(v[i]); } }
      }
    fclose(f);
  }
  if (!have && !kids.empty()) { G.budget = std::min<u64>(G.budget, 3000); solveList(kids, m + 1, val, false); }
  printf("position \"%s\", score of each move for the side to move (+ win, 0 draw, - loss):\n", O.moves.c_str());
  for (int c = 0; c < 7; c++) {
    u64 mv = can & COLUMN(c); if (!mv) { printf("  column %d: full\n", c + 1); continue; }
    int s = (mv & win) ? (43 - m) / 2 : -(int)val[std::lower_bound(kids.begin(), kids.end(), canon(keyOf(cur ^ mask, mask | mv))) - kids.begin()];
    printf("  column %d: %+d\n", c + 1, s);
  }
  return 0;
}

int main(int argc, char **argv) {
  for (int i = 1; i < argc; i++) {
    std::string a = argv[i]; auto v = [&] { if (i + 1 >= argc) { fprintf(stderr, "%s needs a value\n", a.c_str()); exit(2); } return argv[++i]; };
    if (a == "--ply") O.ply = atoi(v()); else if (a == "--dir") O.dir = v(); else if (a == "--budget") O.budget = strtoull(v(), 0, 10);
    else if (a == "--lanes") O.lanes = (u32)atoi(v()); else if (a == "--table") O.tableGB = atof(v()); else if (a == "--slice") O.slice = atof(v());
    else if (a == "--save") O.save = atof(v()); else if (a == "--ttply") O.ttPly = atoi(v()); else if (a == "--sample") O.sample = atoi(v()); else if (a == "--stop") O.stopAfter = atof(v());
    else if (a == "--query") { O.query = true; O.moves = v(); } else if (a == "--selftest") O.selftest = true; else { fprintf(stderr, "unknown option %s\n", a.c_str()); return 2; }
  }
  if (O.ply < 1 || O.ply > 14) { fprintf(stderr, "--ply must be 1 to 14\n"); return 2; }
  T0 = now(); setup();
  if (O.selftest) return selftest();
  if (O.query) return query();
  mkdir(O.dir.c_str(), 0777);

  // how many positions there are after 0, 1, 2 ... stones, finished games included (OEIS A212693)
  static const u64 KNOWN[13] = {1, 7, 49, 238, 1120, 4263, 16422, 54859, 184275, 558186, 1662623, 4568683, 12236101};
  std::vector<std::vector<u64>> lists(O.ply + 1); lists[0].push_back(canon(keyOf(0, 0)));
  for (int p = 1; p <= O.ply; p++) {
    std::vector<u64> open, over;
    for (u64 k : lists[p - 1]) {
      u64 cur, mask; decode(k, cur, mask); u64 win = winCells(cur, mask), can = playable(mask);
      for (int c = 0; c < 7; c++) { u64 mv = can & COLUMN(c); if (mv) (mv & win ? over : open).push_back(canon(keyOf(cur ^ mask, mask | mv))); }
    }
    uniq(open); uniq(over); u64 full = 0;
    for (auto *v : {&open, &over}) for (u64 k : *v) full += mirror(k) == k ? 1 : 2;
    if (p < 13 && full != KNOWN[p]) { fprintf(stderr, "ply %d: %llu positions, expected %llu\n", p, (unsigned long long)full, (unsigned long long)KNOWN[p]); return 1; }
    lists[p].swap(open);
  }
  printf("position counts up to ply %d are right\n", O.ply); fflush(stdout);

  if (O.sample) {                                   // measuring only: a run of neighbouring positions, nothing is written
    auto &l = lists[O.ply]; size_t n = std::min<size_t>(O.sample, l.size()), at = (l.size() - n) / 3;
    std::vector<u64> part(l.begin() + at, l.begin() + at + n); std::vector<int8_t> v; double t = now(); solveList(part, O.ply, v, false);
    u64 sum = 0; for (int8_t x : v) sum = sum * 31 + (u64)(x + 50);
    printf("SAMPLE budget %llu: %zu positions, %.4g nodes, %.0f s, mark %llx\n", (unsigned long long)G.budget, n, (double)ALLNODES, now() - t, (unsigned long long)sum); return 0;
  }
  std::vector<std::vector<int8_t>> val(O.ply + 1);
  solveList(lists[O.ply], O.ply, val[O.ply], true);
  for (int p = O.ply - 1; p >= 0; p--) { val[p].resize(lists[p].size()); for (size_t i = 0; i < lists[p].size(); i++) val[p][i] = (int8_t)scoreFrom(lists[p + 1], val[p + 1], lists[p][i], p); }

  // connect4_scores.bin: "C4S1", u32 plies; then per ply u32 count, count * u64 key (sorted), count * i8 score
  std::string f = O.dir + "/connect4_scores.bin"; FILE *o = fopen(f.c_str(), "wb"); if (!o) { fprintf(stderr, "cannot write %s\n", f.c_str()); return 1; }
  u32 np = O.ply + 1; bool ok = fwrite("C4S1", 1, 4, o) == 4 && fwrite(&np, 4, 1, o) == 1;
  for (int p = 0; p <= O.ply; p++) { u32 n = (u32)lists[p].size(); ok = ok && fwrite(&n, 4, 1, o) == 1 && fwrite(lists[p].data(), 8, n, o) == n && fwrite(val[p].data(), 1, n, o) == n; }
  if (fclose(o) || !ok) { fprintf(stderr, "writing the result failed (disk full?)\n"); return 1; }

  static const int FIRST[7] = {-2, -1, 0, 1, 0, -1, -2}; bool right = val[0][0] == 1;
  printf("empty board: %+d\nfirst move, left to right:", val[0][0]);
  eachChild(lists[0][0], [&](u64 k, int c) { int s = -val[1][std::lower_bound(lists[1].begin(), lists[1].end(), k) - lists[1].begin()]; printf(" %+d", s); right = right && s == FIRST[c]; });
  printf("\n%s\n%.3g nodes, %.0f s, %s\n", right ? "RESULT OK: matches the known solution" : "RESULT WRONG: does not match the known solution", (double)ALLNODES, now() - T0, f.c_str());
  return right ? 0 : 1;
}
