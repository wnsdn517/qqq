// Mobile layout audit: opens every game page at 390x844 (and 320x640 with --narrow), reports horizontal overflow and
// elements poking outside the viewport, and saves screenshots. Needs Chrome and a static server on web/ (default http://localhost:8790).
//   node tools/layout-audit.mjs [baseUrl=http://localhost:8790] [outDir=audit] [--narrow] [ids...]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const narrow = process.argv.includes('--narrow');
const base = args[0] || 'http://localhost:8790', out = args[1] || 'audit';
const sw = readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8');
const pages = sw.match(/const PAGES = \['\.\/', \.\.\.'([^']+)'/)[1].split(' ');
const ids = args.slice(2).length ? args.slice(2) : pages;
mkdirSync(out, { recursive: true });
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const prof = mkdtempSync(path.join(os.tmpdir(), 'audit-'));
const proc = spawn(chrome, ['--headless=new', '--disable-gpu', '--remote-debugging-port=9333', '--user-data-dir=' + prof, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 2500));
const tabs = await (await fetch('http://localhost:9333/json')).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let seq = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const cdp = (method, params = {}) => new Promise(r => { const id = ++seq; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const W = narrow ? 320 : 390, H = narrow ? 640 : 844;
await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true });
await cdp('Page.enable');
const probe = `(() => {
  const vw = innerWidth, bad = [];
  const scrollable = el => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll') && p.scrollWidth > p.clientWidth) return true; } return false; };
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el); if (cs.position === 'fixed' || cs.visibility === 'hidden' || cs.display === 'none') continue;
    if ((r.right > vw + 1 || r.left < -1) && !scrollable(el)) bad.push((el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/)[0] : '')) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
  }
  return { docW: document.documentElement.scrollWidth, vw, shell: document.body.classList.contains('shell'), pill: !!document.querySelector('.op-pill'), bad: [...new Set(bad)].slice(0, 6) };
})()`;
const report = [];
for (const id of ids) {
  await cdp('Page.navigate', { url: base + '/' + id + '.html' });
  await new Promise(r => setTimeout(r, 2600));
  const r = await cdp('Runtime.evaluate', { expression: probe, returnByValue: true });
  const v = r.result?.result?.value || {};
  const shot = await cdp('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(out, id + (narrow ? '-n' : '') + '.png'), Buffer.from(shot.result.data, 'base64'));
  const over = v.docW > v.vw + 1 || (v.bad && v.bad.length);
  report.push({ id, docW: v.docW, over: !!over, shell: v.shell, pill: v.pill, bad: v.bad });
  console.log((over ? 'OVER ' : 'ok   ') + id + (over ? '  docW=' + v.docW + ' ' + (v.bad || []).join('; ') : ''));
}
writeFileSync(path.join(out, 'report' + (narrow ? '-n' : '') + '.json'), JSON.stringify(report, null, 1));
ws.close(); proc.kill();
