// The "기보 공유" window of the Quoridor page: the game as a picture (final position, both pawns' ways, who placed which wall,
// the win-chance curve), as a short link that opens it again, or as compact text.
//   QuoridorShare.open(game)
//   game = { names: [1P, 2P], winner: 0 | 1 | null, first, count, url, left: [walls, walls], curve: [1P win chance, ...] or [],
//            way: [[cell, ...], [cell, ...]], walls: [{ r, c, o: 'H' | 'V', by }], moves: ['e2', 'e3h', ...] }
// Cells are r * 9 + c with the first player's start row at the bottom, as the board labels them (a1 = bottom left).
(function () {
  const T = s => (window.I18n && I18n.t ? I18n.t(s) : s);
  const C = { bg: '#0d1016', card: '#141821', cell: '#1f2531', line: '#2a3140', ink: '#eef1f6', dim: '#8c95a6', p: ['#5b93ff', '#ff5d7a'] };
  const FONT = "system-ui, -apple-system, 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', sans-serif";
  const W = 1080, H = 1440, PAD = 72, CELL = 88, GAP = 18, STEP = CELL + GAP, B = CELL * 9 + GAP * 8, BX = (W - B) / 2, BY = 268;
  const title = g => (g.winner === null ? T(`${g.count}수`) : T(`${g.names[g.winner]} 승리`));

  function draw(g) {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d'), font = (w, s) => { x.font = `${w} ${s}px ${FONT}`; };
    const text = (s, px, py, color, align = 'left', max) => { x.fillStyle = color; x.textAlign = align; x.fillText(s, px, py, max); };
    const box = (a, b, w, h, r, color) => { x.fillStyle = color; x.beginPath(); x.roundRect(a, b, w, h, r); x.fill(); };
    const at = cell => { const r = Math.floor(cell / 9), c = cell % 9; return [BX + (8 - c) * STEP + CELL / 2, BY + (8 - r) * STEP + CELL / 2]; };
    x.fillStyle = C.bg; x.fillRect(0, 0, W, H); x.textBaseline = 'alphabetic';

    // the result first, then who played whom
    font(800, 62); text(title(g), PAD, 118, g.winner === null ? C.ink : C.p[g.winner], 'left', W - 2 * PAD - 220);
    font(700, 32); text(g.winner === null ? '' : T(`${g.count}수`), W - PAD, 114, C.dim, 'right');
    font(700, 32);
    const chip = (c, px, align) => {
      const w = Math.min(400, x.measureText(g.names[c]).width), a = align === 'right' ? px - w - 34 : px;
      x.fillStyle = C.p[c]; x.beginPath(); x.arc(a + 11, 178, 11, 0, 7); x.fill(); text(g.names[c], a + 34, 189, C.ink, 'left', 400); return a + 34 + w;
    };
    const end = chip(0, PAD); font(600, 28); text('vs', end + 22, 188, C.dim); font(700, 32); chip(1, end + 74);

    // board, goal edges, the ways the pawns went
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) box(BX + c * STEP, BY + r * STEP, CELL, CELL, 14, C.cell);
    box(BX, BY - 14, B, 6, 3, C.p[0]); box(BX, BY + B + 8, B, 6, 3, C.p[1]);
    font(700, 20);
    for (let i = 0; i < 9; i++) { text('abcdefghi'[i], BX + i * STEP + CELL - 12, BY + 8 * STEP + CELL - 12, '#566075', 'right'); text(String(9 - i), BX + 12, BY + i * STEP + 28, '#566075'); }
    for (const c of [0, 1]) {
      const way = g.way[c]; if (way.length < 2) continue;
      x.save(); x.globalAlpha = .5; x.strokeStyle = C.p[c]; x.lineWidth = 9; x.lineJoin = x.lineCap = 'round'; x.beginPath();
      way.forEach((cell, i) => { const [a, b] = at(cell), o = c ? 9 : -9; i ? x.lineTo(a + o, b + o) : x.moveTo(a + o, b + o); }); x.stroke(); x.restore();
      const [a, b] = at(way[0]); x.strokeStyle = C.p[c]; x.lineWidth = 4; x.beginPath(); x.arc(a, b, 13, 0, 7); x.fillStyle = C.cell; x.fill(); x.stroke();
    }
    for (const w of g.walls) {
      const px = BX + (7 - w.c) * STEP, py = BY + (7 - w.r) * STEP;
      if (w.o === 'H') box(px + 4, py + CELL + 2, 2 * CELL + GAP - 8, GAP - 4, 7, C.p[w.by]); else box(px + CELL + 2, py + 4, GAP - 4, 2 * CELL + GAP - 8, 7, C.p[w.by]);
    }
    for (const c of [0, 1]) {
      const [a, b] = at(g.way[c][g.way[c].length - 1]);
      x.fillStyle = C.p[c]; x.beginPath(); x.arc(a, b, 30, 0, 7); x.fill(); x.strokeStyle = 'rgba(255,255,255,.75)'; x.lineWidth = 4; x.beginPath(); x.arc(a, b, 16, 0, 7); x.stroke();
    }

    // win-chance curve of 1P: above the middle blue leads, below it red does
    const gy = BY + B + 44, gh = 84, n = g.curve.length - 1;
    if (n > 1) {
      const px = i => PAD + i * (W - 2 * PAD) / n, py = q => gy + 4 + (1 - q) * (gh - 8), path = () => { x.beginPath(); g.curve.forEach((q, i) => (i ? x.lineTo(px(i), py(q)) : x.moveTo(px(0), py(q)))); };
      for (const c of [0, 1]) {
        x.save(); x.beginPath(); x.rect(PAD, c ? gy + gh / 2 : gy, W - 2 * PAD, gh / 2); x.clip();
        path(); x.lineTo(px(n), gy + gh / 2); x.lineTo(px(0), gy + gh / 2); x.closePath(); x.globalAlpha = .28; x.fillStyle = C.p[c]; x.fill();
        x.globalAlpha = 1; path(); x.strokeStyle = C.p[c]; x.lineWidth = 5; x.lineJoin = 'round'; x.stroke(); x.restore();
      }
      x.fillStyle = C.line; x.fillRect(PAD, gy + gh / 2 - 1, W - 2 * PAD, 2);
    }
    font(600, 25); text(g.url.replace(/^https?:\/\//, '').replace(/#.*$/, ''), PAD, H - 34, C.dim);
    text(T(`남은 벽 ${g.left[0]}개`), W - PAD - 250, H - 34, C.p[0], 'right'); text(T(`남은 벽 ${g.left[1]}개`), W - PAD, H - 34, C.p[1], 'right');
    return cv;
  }

  // five turns a line; walls as e3h (가로) / e3v (세로)
  function asText(g) {
    const turns = []; for (let i = 0; i < g.moves.length; i += 2) turns.push(`${i / 2 + 1}. ${g.moves[i]}${g.moves[i + 1] ? ' ' + g.moves[i + 1] : ''}`);
    const rows = []; for (let i = 0; i < turns.length; i += 5) rows.push(turns.slice(i, i + 5).join('  '));
    return [`${T('쿼리도')} · ${title(g)}${g.winner === null ? '' : ' · ' + T(`${g.count}수`)}`, `${g.names[g.first]} vs ${g.names[1 - g.first]}`, '', ...rows, '', g.url].join('\n');
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch {}
    const a = document.createElement('textarea'); a.value = t; a.setAttribute('readonly', ''); a.style.cssText = 'position:fixed;top:0;left:0;opacity:0'; document.body.append(a); a.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {} a.remove(); return ok;
  }

  let dlg = null, game = null, blob = null;
  const ICON = {
    img: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m4 17 5-4 3.5 2.5L16 12l4.5 4"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1"/>',
    text: '<path d="M5 6h14M5 10.500h14M5 15h9M5 19h6"/>',
  };
  const CSS = `
.dlg-share .dlg-card{max-width:430px}
.qs-pic{display:block;width:100%;aspect-ratio:3/4;max-height:56vh;object-fit:contain;border-radius:16px;background:${C.bg}}
.qs-acts{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:14px}
.qs-acts button{display:grid;justify-items:center;gap:6px;min-height:68px;padding:11px 4px;border:1px solid var(--line);border-radius:14px;background:var(--surface-2);color:var(--ink);font:inherit;font-size:13px;font-weight:700;cursor:pointer}
.qs-acts button:first-child{background:var(--p1);border-color:transparent;color:#fff}
.qs-acts button:focus-visible{outline:2px solid var(--p1);outline-offset:2px}
.qs-acts button:active{transform:scale(.98)}
.qs-acts svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}`;
  function build() {
    const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
    dlg = window.Fx.dialog('기보 공유', { cls: 'dlg-share' });
    const pic = document.createElement('img'); pic.className = 'qs-pic'; pic.alt = '마지막 국면, 두 말이 지나온 길, 승률 변화';
    const row = document.createElement('div'); row.className = 'qs-acts';
    const act = (icon, label, run) => {
      const b = document.createElement('button'); b.type = 'button'; b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[icon]}</svg><span></span>`;
      const s = b.lastElementChild; s.textContent = label; let t = 0;
      b.onclick = async () => { const said = await run(); if (!said) return; s.textContent = said; clearTimeout(t); t = setTimeout(() => { s.textContent = label; }, 1600); };
      row.append(b);
    };
    const phone = matchMedia('(pointer: coarse)').matches && !!navigator.canShare;
    act('img', phone ? '이미지 공유' : '이미지 복사', async () => {
      const file = new File([blob], 'quoridor.png', { type: 'image/png' });
      if (phone && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], text: game.url }); } catch {} return ''; }
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); return '복사됨'; } catch {}
      const a = document.createElement('a'); a.href = pic.src; a.download = 'quoridor.png'; a.click(); return '저장됨';
    });
    act('link', '링크 복사', async () => (await copyText(game.url) ? '복사됨' : '복사 안 됨'));
    act('text', '글로 복사', async () => (await copyText(asText(game)) ? '복사됨' : '복사 안 됨'));
    dlg.body.append(pic, row); dlg.pic = pic;
  }
  window.QuoridorShare = {
    draw, asText,
    open(g) {
      if (!dlg) build();
      game = g;
      draw(g).toBlob(b => { blob = b; if (dlg.pic.src) URL.revokeObjectURL(dlg.pic.src); dlg.pic.src = URL.createObjectURL(b); dlg.open(); }, 'image/png');
    },
  };
})();
