// House rules: what people play besides the usual rules. A game says which there are, and this keeps the choice, draws the window it is made in and names it.
// A game under house rules is for two at one device or online (the AIs do not know them), counts in no Elo, and its records and numbers stand apart (stage.js, records.js).
//   const house = House({ id, store, rules, fix(v, key), picture(v) -> svg, start(v) -> what the game's start() takes })
//     rules: [{ key, name, about, sign: svg paths, options: [[value, word, tag]] }]   the first option is the usual rule; two options make a switch, more a row of choices. tag: how it is called on a record (else the word)
//     fix(v, key): v where the choice just made (key) does not go with another one: gives v without the other
//   house.on, house.begin() -> undefined without house rules; house.tags(v) -> names; house.row: its line in the lobby; house.code, house.read(code): for a link
(() => {
  'use strict';
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter(k => k != null)); return e; }, svg = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  window.House = ({ id, store, rules, fix = v => v, picture, start }) => {
    const usual = Object.fromEntries(rules.map(r => [r.key, r.options[0][0]])), ok = (k, v) => !!rules.find(r => r.key === k)?.options.some(o => o[0] === v);
    const clean = v => { const o = { ...usual }; if (v && typeof v === 'object') for (const r of rules) if (Object.hasOwn(v, r.key) && ok(r.key, String(v[r.key]))) o[r.key] = String(v[r.key]); return o; };
    let v = { ...usual }; try { v = clean(JSON.parse(localStorage.getItem(store + 'house') || 'null')); } catch { }
    const others = x => rules.filter(r => x[r.key] !== usual[r.key]), tags = x => others(clean(x)).map(r => { const o = r.options.find(o => o[0] === clean(x)[r.key]); return o[2] || o[1]; });
    const said = el('span', 'hr-now'), row = el('button', 'field hr-row', el('span', 'hr-lbl', '하우스룰'), said); row.type = 'button'; row.onclick = () => open();
    const paint = () => { const t = tags(v); row.classList.toggle('on', t.length > 0); said.replaceChildren(...(t.length ? t.map(x => el('b', null, x)) : [el('small', null, '없음')])); };
    function set(x, visit) { v = clean(x); if (!visit) try { localStorage.setItem(store + 'house', JSON.stringify(v)); } catch { } paint(); api.onchange?.(); }
    let dlg = null, draw = null;
    function build() {
      dlg = Fx.dialog('하우스룰', { cls: 'dlg-house' }); const pic = el('div', 'hr-pic'), list = el('div', 'hr-list'), cards = [];
      const pick = (r, x) => { const was = v; set(fix({ ...v, [r.key]: x }, r.key)); draw(was); try { Fx.sound?.play('pick'); } catch { } };
      for (const r of rules) {
        const two = r.options.length === 2, head = el(two ? 'button' : 'div', 'hr-head'), sign = el('i', 'hr-sign'); sign.innerHTML = svg(r.sign); head.append(sign, el('span', 'hr-say', el('b', null, r.name), el('small', null, r.about))); const card = el('div', 'hr-card', head), btns = [];
        if (two) { head.type = 'button'; head.setAttribute('role', 'switch'); head.append(el('u', 'hr-sw')); head.onclick = () => pick(r, r.options[v[r.key] === r.options[1][0] ? 0 : 1][0]); }
        else { const seg = el('div', 'seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', r.name); for (const [x, word] of r.options) { const b = el('button', null, word); b.type = 'button'; b.onclick = () => pick(r, x); seg.append(b); btns.push([b, x]); } card.append(seg); }
        cards.push(() => { const on = v[r.key] !== usual[r.key]; card.classList.toggle('on', on); if (two) head.setAttribute('aria-checked', on); for (const [b, x] of btns) b.setAttribute('aria-pressed', String(v[r.key] === x)); }); list.append(card);
      }
      let shown = ''; draw = () => { for (const f of cards) f(); const html = picture?.(v) || ''; if (html !== shown) { shown = html; const n = el('div'); n.innerHTML = html; pic.replaceChildren(n); } reset.disabled = !others(v).length; };
      dlg.body.append(pic, list, el('p', 'hr-note', 'AI는 아직 이 규칙을 몰라서 둘이서나 온라인으로만 둘 수 있어요. Elo에는 반영되지 않고, 기록과 승률은 따로 모아요'));
      dlg.actions([{ label: '기본 규칙으로', keep: true, run() { set({}); draw(); } }, { label: '이대로 두기', primary: true }]); const reset = dlg.foot.querySelector('.btn:not(.primary)');
    }
    function open() { if (!dlg) build(); draw(); dlg.open(); }
    const api = {
      row, open, clean, tags, usual, onchange: null, get value() { return v; }, set, get on() { return others(v).length > 0; }, begin: () => others(v).length ? start(v) : undefined,
      get code() { return others(v).map(r => r.key + '.' + v[r.key]).join('_'); }, read(code) { set(Object.fromEntries(String(code).split('_').map(x => x.split('.'))), true); },      // only for this visit
    };
    paint(); return api;
  };
})();
