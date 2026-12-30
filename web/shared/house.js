// House rules: what people play besides the usual rules. A game says which there are, and this keeps the choice, draws the window it is made in and names it.
// A game under house rules counts in no Elo, and its records and numbers stand apart (stage.js, records.js).
//   const house = House({ id, store, rules, fix(v, key), start(v) -> what the game's start() takes })
//     rules: [{ key, name, about, options: [[value, word, tag]] }]   the first option is the usual rule; two options make a switch, more a row of choices. tag: how it is called on a record (else the word)
//     fix(v, key): v where the choice just made (key) does not go with another one: gives v without the other
//   house.on, house.begin() -> undefined without house rules; house.tags(v) -> names; house.row: its line in the lobby; house.code, house.read(code): for a link
(() => {
  'use strict';
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter(k => k != null)); return e; };
  window.House = ({ id, store, rules, fix = v => v, start }) => {
    const usual = Object.fromEntries(rules.map(r => [r.key, r.options[0][0]])), ok = (k, v) => !!rules.find(r => r.key === k)?.options.some(o => o[0] === v);
    const clean = v => { const o = { ...usual }; if (v && typeof v === 'object') for (const r of rules) if (Object.hasOwn(v, r.key) && ok(r.key, String(v[r.key]))) o[r.key] = String(v[r.key]); return o; };
    let v = { ...usual }; try { v = clean(JSON.parse(localStorage.getItem(store + 'house') || 'null')); } catch { }
    const others = x => rules.filter(r => x[r.key] !== usual[r.key]), tags = x => others(clean(x)).map(r => { const o = r.options.find(o => o[0] === clean(x)[r.key]); return o[2] || o[1]; });
    // few people want them: a small line among the settings that are folded away (Stage.parts.foldRows, which names them when they are on)
    const said = el('span', 'hr-now'), row = el('button', 'prep-more hr-link', el('span', null, '하우스룰'), said); row.type = 'button'; row.onclick = () => open();
    const paint = () => { const t = tags(v); row.classList.toggle('on', t.length > 0); said.replaceChildren(...t.map(x => el('b', null, x))); };
    function set(x, visit) { v = clean(x); if (!visit) try { localStorage.setItem(store + 'house', JSON.stringify(v)); } catch { } paint(); api.onchange?.(); }
    // the window, as plain as the other settings: a line for each rule, with its choices or a switch; what it means stands under those that are on
    let dlg = null, draw = null;
    function build() {
      dlg = Fx.dialog('하우스룰', { cls: 'dlg-house' }); const lines = [], pick = (r, x) => { set(fix({ ...v, [r.key]: x }, r.key)); draw(); try { Fx.sound?.play('pick'); } catch { } };
      for (const r of rules) {
        const two = r.options.length === 2, ctl = el(two ? 'input' : 'div', two ? '' : 'seg'), about = el('small', 'hr-about', r.about), btns = [], line = el(two ? 'label' : 'div', 'hr-line' + (two ? ' sw' : ''), el('span', 'lbl', two ? r.options[1][2] || r.options[1][1] : r.name), ctl, about);
        if (two) { ctl.type = 'checkbox'; ctl.setAttribute('role', 'switch'); ctl.onchange = () => pick(r, r.options[+ctl.checked][0]); }
        else { ctl.setAttribute('role', 'group'); ctl.setAttribute('aria-label', r.name); for (const [x, word] of r.options) { const b = el('button', null, word); b.type = 'button'; b.onclick = () => pick(r, x); ctl.append(b); btns.push([b, x]); } }
        lines.push(() => { const on = v[r.key] !== usual[r.key]; about.hidden = !on; if (two) ctl.checked = on; for (const [b, x] of btns) b.setAttribute('aria-pressed', String(v[r.key] === x)); }); dlg.body.append(line);
      }
      draw = () => { for (const f of lines) f(); reset.hidden = !others(v).length; };
      dlg.body.append(el('p', 'hr-note', '하우스룰은 Elo에 반영되지 않고, 기록과 승률은 따로 모아요')); dlg.actions([{ label: '기본 규칙', keep: true, run() { set({}); draw(); } }, { label: '이대로 두기', primary: true }]); const reset = dlg.foot.querySelector('.btn:not(.primary)');
    }
    function open() { if (!dlg) build(); draw(); dlg.open(); }
    const api = {
      row, open, clean, tags, usual, onchange: null, get value() { return v; }, set, get on() { return others(v).length > 0; }, begin: () => others(v).length ? start(v) : undefined,
      get code() { return others(v).map(r => r.key + '.' + v[r.key]).join('_'); }, read(code) { set(Object.fromEntries(String(code).split('_').map(x => x.split('.'))), true); },      // only for this visit
    };
    paint(); return api;
  };
})();
