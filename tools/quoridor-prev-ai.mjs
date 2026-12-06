// Frozen copy of the alpha-beta AI that web/quoridor.html shipped before the MCTS rewrite
// (extracted verbatim from main:web/quoridor.html lines 312-804). Used only as the arena baseline
// by tools/quoridor-arena.mjs. Do not edit.
export function aiModule(scope){
    const NCELL = 81, INF = 999, WIN = 100000;
    const DSTEP = [9,-9,1,-1]; // down, up, right, left
    const bfsQ = new Int16Array(NCELL);

    // Zobrist keys (two 32-bit halves) for the transposition table.
    let seed = 0x9e3779b9;
    const rnd = () => { seed ^= seed<<13; seed ^= seed>>>17; seed ^= seed<<5; return seed>>>0; };
    const zr = n => { const a=new Uint32Array(n), b=new Uint32Array(n); for(let i=0;i<n;i++){ a[i]=rnd(); b[i]=rnd(); } return [a,b]; };
    const ZP = [zr(NCELL), zr(NCELL)], ZW = zr(128), ZT = zr(1), ZL = [zr(11), zr(11)];

    function toFast(s){
      const h=new Uint8Array(64), v=new Uint8Array(64);
      for(let r=0;r<8;r++) for(let c=0;c<8;c++){ h[r*8+c]=s.hWall[r][c]?1:0; v[r*8+c]=s.vWall[r][c]?1:0; }
      const g={h, v, p:[s.pawns[0].r*9+s.pawns[0].c, s.pawns[1].r*9+s.pawns[1].c], w:s.wallsLeft.slice(), turn:s.turn, k1:0, k2:0};
      for(let pl=0;pl<2;pl++){ g.k1^=ZP[pl][0][g.p[pl]]; g.k2^=ZP[pl][1][g.p[pl]]; g.k1^=ZL[pl][0][g.w[pl]]; g.k2^=ZL[pl][1][g.w[pl]]; }
      for(let k=0;k<64;k++){ if(h[k]){ g.k1^=ZW[0][k]; g.k2^=ZW[1][k]; } if(v[k]){ g.k1^=ZW[0][64+k]; g.k2^=ZW[1][64+k]; } }
      if(g.turn){ g.k1^=ZT[0][0]; g.k2^=ZT[1][0]; }
      return g;
    }
    const canDownF = (h,r,c) => r<8 && !(c<8 && h[r*8+c]) && !(c>0 && h[r*8+c-1]);
    const canRightF = (v,r,c) => c<8 && !(r<8 && v[r*8+c]) && !(r>0 && v[(r-1)*8+c]);
    // Precomputed edge table (the search spends most of its time in BFS):
    // for cell i and direction k (down, up, right, left), NB = neighbour or -1,
    // WA/WB = the two wall slots (in h for k<2, v for k>=2) that can block it, or -1.
    const NB = new Int16Array(NCELL*4).fill(-1), WA = new Int16Array(NCELL*4).fill(-1), WB = new Int16Array(NCELL*4).fill(-1);
    for(let i=0;i<NCELL;i++){
      const r=(i/9)|0, c=i%9, b=i*4;
      if(r<8){ NB[b]=i+9;   if(c<8) WA[b]=r*8+c;       if(c>0) WB[b]=r*8+c-1; }
      if(r>0){ NB[b+1]=i-9; if(c<8) WA[b+1]=(r-1)*8+c; if(c>0) WB[b+1]=(r-1)*8+c-1; }
      if(c<8){ NB[b+2]=i+1; if(r<8) WA[b+2]=r*8+c;     if(r>0) WB[b+2]=(r-1)*8+c; }
      if(c>0){ NB[b+3]=i-1; if(r<8) WA[b+3]=r*8+c-1;   if(r>0) WB[b+3]=(r-1)*8+c-1; }
    }
    function openDir(g,i,d){
      const b=i*4+d;
      if(NB[b]<0) return false;
      const arr = d<2 ? g.h : g.v, a=WA[b], w=WB[b];
      return !((a>=0 && arr[a]) || (w>=0 && arr[w]));
    }
    function distField(g, player, out){
      out.fill(INF);
      const h=g.h, v=g.v;
      let head=0, tail=0;
      const g0 = player===0 ? 72 : 0;
      for(let c=0;c<9;c++){ out[g0+c]=0; bfsQ[tail++]=g0+c; }
      while(head<tail){
        const i=bfsQ[head++], d=out[i]+1, b=i*4;
        for(let k=0;k<4;k++){
          const j=NB[b+k];
          if(j<0 || out[j]<=d) continue;
          const arr = k<2 ? h : v, a=WA[b+k], w=WB[b+k];
          if((a>=0 && arr[a]) || (w>=0 && arr[w])) continue;
          out[j]=d; bfsQ[tail++]=j;
        }
      }
      return out;
    }
    // Distance from `player`'s pawn to its goal only: the same BFS, stopped
    // as soon as the pawn's cell is reached (BFS order makes that final).
    function distTo(g, player, out){
      const target=g.p[player], g0 = player===0 ? 72 : 0;
      if(target>=g0 && target<g0+9) return 0;
      out.fill(INF);
      const h=g.h, v=g.v;
      let head=0, tail=0;
      for(let c=0;c<9;c++){ out[g0+c]=0; bfsQ[tail++]=g0+c; }
      while(head<tail){
        const i=bfsQ[head++], d=out[i]+1, b=i*4;
        for(let k=0;k<4;k++){
          const j=NB[b+k];
          if(j<0 || out[j]<=d) continue;
          const arr = k<2 ? h : v, a=WA[b+k], w=WB[b+k];
          if((a>=0 && arr[a]) || (w>=0 && arr[w])) continue;
          if(j===target) return d;
          out[j]=d; bfsQ[tail++]=j;
        }
      }
      return INF;
    }
    function pawnMovesFast(g, pl){
      const me=g.p[pl], op=g.p[1-pl], out=[];
      for(let k=0;k<4;k++){
        if(!openDir(g,me,k)) continue;
        const j=me+DSTEP[k];
        if(j!==op){ out.push(j); continue; }
        if(openDir(g,op,k)){ out.push(op+DSTEP[k]); continue; }
        for(const sd of (k<2 ? [2,3] : [0,1])) if(openDir(g,op,sd)) out.push(op+DSTEP[sd]);
      }
      return out;
    }
    function wallFreeF(g,r,c,o){
      if(r<0||c<0||r>=8||c>=8) return false;
      const i=r*8+c;
      if(o===0) return !g.h[i] && !(c>0&&g.h[i-1]) && !(c<7&&g.h[i+1]) && !g.v[i];
      return !g.v[i] && !(r>0&&g.v[i-8]) && !(r<7&&g.v[i+8]) && !g.h[i];
    }
    const atGoal = (g,pl) => (((g.p[pl]/9)|0) === (pl===0 ? 8 : 0));

    // Returns a UI move ({type:'step',pos} / {type:'wall',r,c,o}) for s.turn.
    function positionKey(s){ const g=toFast(s); return (g.k1 & 0x1fffff) * 4294967296 + (g.k2>>>0); }

    // history: positionKey() of every earlier position in this game.
    // Transposition table kept between searches of one game (opts.keepTT):
    // what the AI read while the player was thinking (ponder) is still there
    // when it is asked for its move. Cleared when the settings change.
    const TT_CAP = 500000;
    let TTkeep = new Map(), TTkeepKey = '';
    function aiChooseMove(s, timeMs, maxDepth, history, opts){
      opts = Object.assign({rep:true, attack:false, attackWalls:2, defend:true}, opts||{});
      const g=toFast(s);
      const deadline=Date.now()+timeMs;
      const scratch=[new Int16Array(NCELL), new Int16Array(NCELL)];
      const fieldBufs=[], killers=[], hist=new Int32Array(2*228);
      let TT;
      if(opts.keepTT){
        const k = JSON.stringify(Object.assign({}, opts, {keepTT:0}));
        if(k !== TTkeepKey || TTkeep.size > TT_CAP){ TTkeep = new Map(); TTkeepKey = k; }
        TT = TTkeep;
      } else TT = new Map();
      let nodes=0, aborted=false, canAbort=false, rootBest=null;
      const fieldsAt = ply => { while(fieldBufs.length<=ply) fieldBufs.push([new Int16Array(NCELL), new Int16Array(NCELL)]); return fieldBufs[ply]; };
      const ttKey = () => (g.k1 & 0x1fffff) * 4294967296 + (g.k2>>>0);
      // Positions already seen (game so far + current search line). Going
      // back to one is scored as that position's own evaluation minus a
      // small fee per earlier visit, charged to whoever went back: a retreat
      // that is really better still gets played, but shuffling between
      // equal positions costs more each time, so the AI never loops.
      // (A flat -300 here made it dump walls rather than step back.)
      const seen=new Map();
      if(opts.rep){ for(const k of (history||[])) seen.set(k,(seen.get(k)||0)+1); }
      const REP_PEN = opts.repPen ?? 15;
      const WALL_VALUE = opts.wallTable || [0,9,17,24,30,35,39,42,44,46,48];

      // f: both distance fields, or null with the two pawn distances given
      // (leaves only need those, unless the attack term is on).
      function evaluate(f, pl, d0, d1){
        const op=1-pl;
        const dMe = f ? f[pl][g.p[pl]] : (pl===0 ? d0 : d1), dOp = f ? f[op][g.p[op]] : (pl===0 ? d1 : d0);
        // Pure race once a side is out of walls: whoever is to move wins ties.
        if(g.w[op]===0 && dMe<=dOp) return WIN/2 - dMe;
        if(g.w[pl]===0 && dOp<dMe) return -WIN/2 + dOp;
        // Walls in hand, with diminishing returns: the first few are worth
        // the most (they decide the endgame); dumping the 3rd..10th for a
        // +1 detour is no longer "free".
        let sc = 10*(dOp-dMe) + WALL_VALUE[g.w[pl]] - WALL_VALUE[g.w[op]] + 5;
        // What each side's remaining walls can actually do: greedily drop
        // up to `attackWalls` of them on the other's whole route (choke
        // points near the goal included, not just next to the pawn). A
        // wall costs its owner a turn, so only the steps beyond 1 count.
        // This is what makes the last walls valuable and a half-built
        // fence across the board visible before it closes.
        if(opts.attack){
          sc += 8*(attackValue(f, pl, Math.min(g.w[pl], opts.attackWalls))
                 - attackValue(f, op, Math.min(g.w[op], opts.attackWalls)));
        }
        return sc;
      }

      const atkBufs=[new Int16Array(NCELL), new Int16Array(NCELL), new Int16Array(NCELL)];
      function attackValue(f, attacker, k){
        if(k<=0) return 0;
        const victim=1-attacker, placed=[];
        let fv=f[victim], d0=fv[g.p[victim]], total=0;
        for(let t=0;t<k;t++){
          const view=[]; view[victim]=fv;
          let best=1, bestKey=-1;
          for(const key of blockingWalls(view, victim, 99)){
            const o=key>>6, idx=key&63;
            if(!wallFreeF(g,idx>>3,idx&7,o)) continue;
            const arr=o?g.v:g.h;
            arr[idx]=1;
            const nd=distTo(g,victim,atkBufs[2]);
            arr[idx]=0;
            if(nd<INF && nd-d0>best){ best=nd-d0; bestKey=key; }
          }
          if(bestKey<0) break;
          total += best-1;
          (bestKey>>6 ? g.v : g.h)[bestKey&63]=1;
          placed.push(bestKey);
          fv=distField(g,victim,atkBufs[t]);
          d0=fv[g.p[victim]];
        }
        for(const key of placed) (key>>6 ? g.v : g.h)[key&63]=0;
        return total;
      }

      // Walls for `pl` on some shortest path of the opponent that actually
      // lengthen it, scored by net swing (their gain minus ours).
      // Wall keys that cut an edge of `who`'s shortest-path DAG, walking at
      // most `levels` steps out from their pawn.
      function blockingWalls(f, who, levels){
        const fo=f[who], got=new Set(), cand=[];
        const add=(r,c,o)=>{ if(r<0||c<0||r>7||c>7) return; const key=o*64+r*8+c; if(!got.has(key)){ got.add(key); cand.push(key); } };
        const start=g.p[who], vis=new Uint8Array(NCELL), stack=[start];
        vis[start]=1;
        while(stack.length){
          const i=stack.pop();
          if(fo[i]===0 || fo[start]-fo[i]>=levels) continue;
          const r=(i/9)|0, c=i%9;
          for(let k=0;k<4;k++){
            if(!openDir(g,i,k)) continue;
            const j=i+DSTEP[k];
            if(fo[j]!==fo[i]-1) continue;
            if(k===0){ add(r,c,0); add(r,c-1,0); }
            else if(k===1){ add(r-1,c,0); add(r-1,c-1,0); }
            else if(k===2){ add(r,c,1); add(r-1,c,1); }
            else { add(r,c-1,1); add(r-1,c-1,1); }
            if(!vis[j]){ vis[j]=1; stack.push(j); }
          }
        }
        return cand;
      }

      // The opponent's best single walls against `pl` near pl's pawn:
      // [gain, key] sorted by how much they lengthen pl's path.
      function threats(f, pl, levels, n){
        const op=1-pl;
        if(g.w[op]<=0) return [];
        const d0=f[pl][g.p[pl]], out=[];
        for(const key of blockingWalls(f, pl, levels)){
          const o=key>>6, idx=key&63;
          if(!wallFreeF(g,idx>>3,idx&7,o)) continue;
          const arr=o?g.v:g.h;
          arr[idx]=1;
          const nd=distTo(g,pl,scratch[0]);
          arr[idx]=0;
          if(nd<INF && nd>d0) out.push([nd-d0, key]);
        }
        out.sort((a,b)=>b[0]-a[0]);
        return out.slice(0,n);
      }

      // pawn distances after each scored wall (op, me), valid while wallDistTag[key]===wallTag
      const wallDist=new Int16Array(256), wallDistTag=new Int32Array(128);
      let wallTag=0;
      function wallCandidates(f, pl, limit){
        wallTag++;
        if(g.w[pl]<=0) return [];
        const op=1-pl, fo=f[op];
        const cand=blockingWalls(f, op, 99);
        const dOp0=fo[g.p[op]], dMe0=f[pl][g.p[pl]];
        // A wall that cuts none of my shortest paths leaves my distance as is:
        // skip that BFS (exact, not an approximation).
        const mine=new Set(blockingWalls(f, pl, 99));
        const scored=[];
        for(const key of cand){
          const o=key>>6, idx=key&63, r=idx>>3, c=idx&7;
          if(!wallFreeF(g,r,c,o)) continue;
          const arr=o?g.v:g.h;
          arr[idx]=1;
          const nOp=distTo(g,op,scratch[0]);
          const nMe=nOp>=INF ? INF : mine.has(key) ? distTo(g,pl,scratch[1]) : dMe0;
          arr[idx]=0;
          if(nOp>=INF || nMe>=INF) continue;
          const gainOp=nOp-dOp0;
          if(gainOp<1) continue;
          scored.push([10*(gainOp-(nMe-dMe0)) + gainOp, key]);
          wallDist[key]=nOp; wallDist[128+key]=nMe; wallDistTag[key]=wallTag;
        }
        scored.sort((a,b)=>b[0]-a[0]);
        const out=scored.slice(0,limit).map(x=>x[1]);
        // Defensive walls: occupy or cross the slot of the opponent's
        // strongest threat against us, as long as it doesn't cost us steps.
        if(opts.defend){
          for(const [gain, tk] of threats(f, pl, 4, 3)){
            if(gain<2) break;
            const to=tk>>6, ti=tk&63, tr=ti>>3, tc=ti&7;
            const counters = to===0
              ? [[tr,tc,1],[tr,tc-1,0],[tr,tc+1,0]]
              : [[tr,tc,0],[tr-1,tc,1],[tr+1,tc,1]];
            for(const [r,c,o] of counters){
              const key=o*64+r*8+c;
              if(out.includes(key) || !wallFreeF(g,r,c,o)) continue;
              const arr=o?g.v:g.h, idx=r*8+c;
              arr[idx]=1;
              const nMe=distTo(g,pl,scratch[1]);
              const nOp=nMe<INF ? distTo(g,op,scratch[0]) : INF;
              arr[idx]=0;
              if(nMe!==dMe0 || nOp>=INF) continue;
              out.push(key);
            }
          }
        }
        return out;
      }

      // Move code: pawn step = destination cell (0..80), wall = 100+key.
      // a wall key that `pl` may place here (free slot, both paths still open)
      function wallLegal(key, pl){
        const o=key>>6, idx=key&63;
        if(g.w[pl]<=0 || !wallFreeF(g,idx>>3,idx&7,o)) return false;
        const arr=o?g.v:g.h;
        arr[idx]=1;
        const ok=distTo(g,0,scratch[0])<INF && distTo(g,1,scratch[1])<INF;
        arr[idx]=0;
        return ok;
      }
      function genMoves(f, pl, wallLimit, first, ply, steps){
        const walls=wallCandidates(f,pl,wallLimit).map(k=>100+k);
        let moves = steps.length ? [steps[0], ...walls, ...steps.slice(1)] : walls;
        const front=[];
        const kl=killers[ply]||[];
        for(const m of [first, kl[0], kl[1]]){
          if(m==null || front.includes(m)) continue;
          if(moves.includes(m)) front.push(m);
        }
        // the rest: walls by history score (stable, so the static order breaks ties)
        let rest = front.length ? moves.filter(m=>!front.includes(m)) : moves;
        if(ply>0){ const hb=pl*228; rest = rest.map((m,i)=>[m, m>=100 ? hist[hb+m] : 0, i]).sort((a,b)=>(b[1]-a[1])||(a[2]-b[2])).map(x=>x[0]); }
        return front.length ? [...front, ...rest] : rest;
      }
      function doMove(m){
        const pl=g.turn;
        if(m<100){
          g.k1^=ZP[pl][0][g.p[pl]]^ZP[pl][0][m]; g.k2^=ZP[pl][1][g.p[pl]]^ZP[pl][1][m];
          const from=g.p[pl]; g.p[pl]=m; g.turn=1-pl;
          g.k1^=ZT[0][0]; g.k2^=ZT[1][0];
          return from;
        }
        const key=m-100;
        (key>>6 ? g.v : g.h)[key&63]=1;
        g.k1^=ZW[0][key]^ZL[pl][0][g.w[pl]]; g.k2^=ZW[1][key]^ZL[pl][1][g.w[pl]];
        g.w[pl]--;
        g.k1^=ZL[pl][0][g.w[pl]]^ZT[0][0]; g.k2^=ZL[pl][1][g.w[pl]]^ZT[1][0];
        g.turn=1-pl;
        return -1;
      }
      function undoMove(m, from){
        const pl=1-g.turn;
        g.k1^=ZT[0][0]; g.k2^=ZT[1][0];
        if(m<100){
          g.k1^=ZP[pl][0][m]^ZP[pl][0][from]; g.k2^=ZP[pl][1][m]^ZP[pl][1][from];
          g.p[pl]=from;
        } else {
          const key=m-100;
          (key>>6 ? g.v : g.h)[key&63]=0;
          g.k1^=ZL[pl][0][g.w[pl]]; g.k2^=ZL[pl][1][g.w[pl]];
          g.w[pl]++;
          g.k1^=ZW[0][key]^ZL[pl][0][g.w[pl]]; g.k2^=ZW[1][key]^ZL[pl][1][g.w[pl]];
        }
        g.turn=pl;
      }

      function leafEval(pl, ply){
        if(opts.attack){ const f=fieldsAt(ply); distField(g,0,f[0]); distField(g,1,f[1]); return evaluate(f,pl); }
        return evaluate(null, pl, distTo(g,0,scratch[0]), distTo(g,1,scratch[1]));
      }
      function negamax(depth, alpha, beta, ply){
        nodes++;
        if(canAbort && (nodes&63)===0 && Date.now()>deadline){ aborted=true; return 0; }
        const pl=g.turn, op=1-pl;
        if(atGoal(g,op)) return -WIN + ply;
        const key=ttKey();
        if(ply>0 && seen.has(key)){
          return leafEval(pl, ply) + REP_PEN*seen.get(key);
        }
        const te=TT.get(key);
        let ttMove=null;
        if(te){
          ttMove=te.m;
          if(ply>0 && te.d>=depth){
            if(te.f===0) return te.s;
            if(te.f===1 && te.s>=beta) return te.s;
            if(te.f===2 && te.s<=alpha) return te.s;
          }
        }
        if(depth===0) return leafEval(pl, ply);
        const f=fieldsAt(ply);
        distField(g,0,f[0]); distField(g,1,f[1]);
        // Out-of-walls race positions are already exact in evaluate().
        const ev=evaluate(f,pl);
        if(Math.abs(ev)>=WIN/2-200 && ply>0) return ev;
        // Staged move generation: the hash move, the killers and the best pawn
        // step go first, and the (costly) wall candidates are only scored if
        // none of those already refutes the position.
        const steps=pawnMovesFast(g,pl).sort((a,b)=>f[pl][a]-f[pl][b]);
        const pre=[], kl=killers[ply]||[];
        for(const m of [ply===0 ? (rootBest ?? ttMove) : ttMove, kl[0], kl[1], steps[0]]){
          if(m==null || pre.includes(m)) continue;
          if(m<100 ? steps.includes(m) : wallLegal(m-100, pl)) pre.push(m);
        }
        const alpha0=alpha;
        let best=-Infinity, bestMove=null;
        seen.set(key,(seen.get(key)||0)+1);
        let first=true, stage=0, moves=pre;
        for(let mi=0;;mi++){
          if(mi>=moves.length){
            if(stage) break;
            stage=1; mi=-1;
            moves=genMoves(f, pl, ply===0 ? 40 : 14, null, ply, steps).filter(m=>!pre.includes(m));
            continue;
          }
          const m=moves[mi];
          let sc;
          // frontier wall: its two path lengths are known from the candidate
          // scoring, so evaluate it in place instead of two more BFS
          if(depth===1 && m>=100 && stage && !opts.attack && wallDistTag[m-100]===wallTag){
            nodes++;
            const from=doMove(m), dOpN=wallDist[m-100], dMeN=wallDist[128+m-100];
            sc=-evaluate(null, op, pl===0 ? dMeN : dOpN, pl===0 ? dOpN : dMeN);
            undoMove(m, from);
            first=false;
            if(sc>best){ best=sc; bestMove=m; if(ply===0) rootBest=m; }
            if(sc>alpha) alpha=sc;
            if(alpha>=beta){ const kl2=killers[ply]||(killers[ply]=[]); if(kl2[0]!==m){ kl2[1]=kl2[0]; kl2[0]=m; } hist[pl*228+m]+=1; break; }
            continue;
          }
          const from=doMove(m);
          // principal variation search: prove the rest worse with a null window
          if(first) sc=-negamax(depth-1,-beta,-alpha,ply+1);
          else {
            sc=-negamax(depth-1,-alpha-1,-alpha,ply+1);
            if(!aborted && sc>alpha && sc<beta) sc=-negamax(depth-1,-beta,-alpha,ply+1);
          }
          first=false;
          undoMove(m, from);
          if(aborted){ break; }
          if(sc>best){ best=sc; bestMove=m; if(ply===0) rootBest=m; }
          if(sc>alpha) alpha=sc;
          if(alpha>=beta){
            if(m>=100){ const kl=killers[ply]||(killers[ply]=[]); if(kl[0]!==m){ kl[1]=kl[0]; kl[0]=m; } hist[pl*228+m]+=depth*depth; }
            break;
          }
        }
        const cnt=seen.get(key)-1;
        if(cnt) seen.set(key,cnt); else seen.delete(key);
        if(aborted) return 0;
        if(Math.abs(best)<WIN-1000){
          TT.set(key, {d:depth, s:best, f: best<=alpha0 ? 2 : best>=beta ? 1 : 0, m:bestMove});
        }
        return best;
      }

      // Instant win beats any search.
      const pl0=g.turn;
      for(const to of pawnMovesFast(g,pl0)){
        if(((to/9)|0) === (pl0===0 ? 8 : 0)){ scope.lastSearch = {depth:1, nodes:1, score:WIN}; return {type:'step', pos:{r:(to/9)|0, c:to%9}}; }
      }
      let chosen=null, reached=0, score=0, prev=null, evenPick=null;
      for(let d=1; d<=maxDepth; d++){
        canAbort = d>1;
        aborted=false;
        rootBest=chosen;
        const sc=negamax(d,-Infinity,Infinity,0);
        if(aborted) break;
        if(reached) prev=score;
        chosen=rootBest; reached=d; score=sc;
        if(d%2===0) evenPick=chosen;
        if(Math.abs(sc)>=WIN-1000 || Date.now()>deadline) break;
      }
      if(opts.even && reached%2===1 && reached>1 && Math.abs(score)<WIN-1000 && evenPick!=null) chosen=evenPick;
      // score: from the side to move's view; WIN/2-ish = decided race.
      // Odd depths flatter the side to move (it gets the last move), even
      // depths the other side: a single depth's score swings by 20-30 per
      // ply, which made every move look like a blunder. Report the mean of
      // the last two depths (the move choice is unchanged).
      const shown = prev!==null && Math.abs(score)<WIN/2-200 && Math.abs(prev)<WIN/2-200 ? (score+prev)/2 : score;
      scope.lastSearch = {depth: reached, nodes, score: chosen==null ? -WIN : shown, raw: score};
      if(chosen==null) return null;
      if(chosen<100) return {type:'step', pos:{r:(chosen/9)|0, c:chosen%9}};
      const key=chosen-100, idx=key&63;
      return {type:'wall', r:idx>>3, c:idx&7, o:(key>>6)?'V':'H'};
    }

    scope.aiChooseMove = aiChooseMove;
    scope.positionKey = positionKey;
    if(typeof WorkerGlobalScope!=='undefined' && scope instanceof WorkerGlobalScope){
      // Pondering: {ponder:{s, history, opts, time}} searches the player's
      // position in short slices (so requests still get through) until the
      // time is up, the table is full or {ponder:null} / an AI move request
      // (opts.keepTT) ends it. Other requests (analysis, hints) run in between.
      let ponder = null;
      const ponderSlice = () => {
        const p = ponder;
        if(!p) return;
        if(Date.now() > p.until || TTkeep.size > TT_CAP*0.9){ ponder = null; return; }
        aiChooseMove(p.s, 400, 30, p.history, Object.assign({}, p.opts, {keepTT:true}));
        setTimeout(ponderSlice, 0);
      };
      scope.onmessage = e => {
        const d = e.data;
        if('ponder' in d){
          ponder = d.ponder ? Object.assign({until: Date.now() + d.ponder.time}, d.ponder) : null;
          if(ponder) setTimeout(ponderSlice, 0);
          return;
        }
        const {id, s, time, depth, history, opts} = d;
        if(opts && opts.keepTT) ponder = null;
        const mv = aiChooseMove(s, time, depth, history, opts);
        scope.postMessage({id, mv, info: scope.lastSearch});
      };
    }
  }

