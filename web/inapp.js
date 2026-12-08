// In-app browser notice. KakaoTalk's built-in browser breaks parts of the games (touch, sound,
// saved records), so inside it we suggest Chrome with a short animated sheet. Shown only when
// the page is opened in KakaoTalk, and dismissible for the rest of the session.
(() => {
  if (!navigator.userAgent.includes('KAKAOTALK')) return;
  if (sessionStorage.getItem('qqq-kakao-dismissed')) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const T = k => (window.I18n && I18n.t ? I18n.t(k) : k);
  const ua = navigator.userAgent;
  const isIOS = /iphone|ipad|ipod/i.test(ua);
  const url = location.href;
  // Android: hand the page to Chrome by intent; iOS and others: Kakao's own "open in external browser" scheme
  const openHref = isIOS
    ? `kakaotalk://web/openExternal?url=${encodeURIComponent(url)}`
    : `intent://${location.host}${location.pathname}${location.search}${location.hash}#Intent;scheme=${location.protocol.slice(0, -1)};package=com.android.chrome;end`;

  // Chrome logo: three 120-degree arcs (red, yellow, green) around a white ring and a blue centre
  const arc = (a0, a1, r) => {
    const p = a => [24 + r * Math.cos(a), 24 + r * Math.sin(a)];
    const [x0, y0] = p(a0), [x1, y1] = p(a1);
    return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  };
  const d = Math.PI / 180;
  const CHROME = `<svg class="kk-chrome" viewBox="0 0 48 48" aria-hidden="true">
    <path d="${arc(180 * d, 300 * d, 16)}" fill="none" stroke="#DB4437" stroke-width="9"/>
    <path d="${arc(300 * d, 420 * d, 16)}" fill="none" stroke="#F4B400" stroke-width="9"/>
    <path d="${arc(60 * d, 180 * d, 16)}" fill="none" stroke="#0F9D58" stroke-width="9"/>
    <circle cx="24" cy="24" r="11" fill="#fff"/>
    <circle cx="24" cy="24" r="7.5" fill="#4285F4"/>
  </svg>`;
  const GLOBE = `<svg class="kk-globe" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="#4285F4" stroke-width="1.8"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" fill="none" stroke="#4285F4" stroke-width="1.8"/></svg>`;

  const css = `
.kk{position:fixed;inset:0;z-index:10000;display:flex;align-items:flex-end;justify-content:center;font-family:system-ui,-apple-system,'Noto Sans KR',sans-serif}
.kk-bg{position:absolute;inset:0;background:rgb(0 0 0 / .45);animation:kkFade .25s ease-out both}
.kk-sheet{position:relative;width:min(440px,100%);margin:0;padding:26px 22px calc(22px + env(safe-area-inset-bottom));border-radius:22px 22px 0 0;background:var(--surface,#fff);color:var(--ink,#1b1d24);box-shadow:0 -18px 50px -18px rgb(0 0 0 / .5);animation:kkUp .45s cubic-bezier(.2,.9,.25,1.08) both;text-align:center}
@media (min-width:760px){.kk{align-items:center}.kk-sheet{border-radius:22px;animation-name:kkPop}}
.kk-orb{position:relative;width:68px;height:68px;margin:0 auto 14px;border-radius:50%;background:#fff;box-shadow:0 8px 24px -10px rgb(0 0 0 / .4);display:grid;place-items:center}
.kk-orb svg{position:absolute;width:44px;height:44px;inset:0;margin:auto}
.kk-globe{animation:kkSpin .9s cubic-bezier(.3,.7,.3,1) both,kkOut .3s ease-in .85s forwards}
.kk-chrome{width:50px;height:50px;opacity:0;animation:kkMorph .55s cubic-bezier(.2,.9,.25,1.2) .85s both}
.kk-orb::before{content:"";position:absolute;inset:-8px;border-radius:50%;border:2px solid #4285F4;opacity:0;animation:kkRing 1.8s ease-out 1.4s infinite}
h3{margin:0 0 8px;font-size:19px;font-weight:800}
.kk p{margin:0 0 18px;font-size:14.5px;line-height:1.55;color:var(--dim,#5d6373)}
.kk-btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:50px;margin:0 0 10px;border:0;border-radius:14px;font:inherit;font-size:16px;font-weight:800;text-decoration:none;cursor:pointer;animation:kkRow .42s cubic-bezier(.2,.9,.25,1) both}
.kk-go{background:#4285F4;color:#fff}
.kk-copy{background:var(--surface-2,#eef0f5);color:var(--ink,#1b1d24)}
.kk-copy.done{background:#0F9D58;color:#fff}
.kk-btn.go{animation-delay:.15s}.kk-btn.copy{animation-delay:.23s}
.kk-hint{margin:6px 0 0;font-size:12.5px;color:var(--dim,#5d6373)}
.kk-later{margin-top:12px;background:none;border:0;font:inherit;font-size:14px;color:var(--dim,#5d6373);cursor:pointer;padding:6px}
.kk.out{animation:kkFade .2s ease-in forwards}
.kk.out .kk-sheet{animation:kkDown .22s ease-in forwards}
@keyframes kkFade{from{opacity:0}to{opacity:1}}
@keyframes kkUp{from{transform:translateY(100%)}to{transform:none}}
@keyframes kkPop{from{transform:scale(.9);opacity:0}to{transform:none;opacity:1}}
@keyframes kkDown{to{transform:translateY(100%)}}
@keyframes kkRow{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes kkSpin{from{transform:rotate(0) scale(1)}to{transform:rotate(360deg) scale(1)}}
@keyframes kkOut{to{opacity:0;transform:rotate(360deg) scale(.6)}}
@keyframes kkMorph{from{opacity:0;transform:rotate(-150deg) scale(.4)}to{opacity:1;transform:none}}
@keyframes kkRing{0%{transform:scale(.9);opacity:.6}100%{transform:scale(1.45);opacity:0}}
${reduce ? '.kk *,.kk{animation:none!important}.kk-globe{display:none}.kk-chrome{opacity:1}' : ''}`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const root = el('div', 'kk');
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true');
  const bg = el('div', 'kk-bg');
  const sheet = el('div', 'kk-sheet');
  const orb = el('div', 'kk-orb');
  orb.innerHTML = GLOBE + CHROME;
  const h = el('h3', '', T('크롬에서 열어주세요'));
  const p = el('p', '', T('이 게임은 크롬(Chrome)에 최적화되어 있어요. 카카오톡 안에서는 터치, 소리, 기록 저장이 제대로 작동하지 않을 수 있어요.'));
  const go = el('a', 'kk-btn kk-go go', T('외부 브라우저로 열기'));
  go.href = openHref;
  const copy = el('button', 'kk-btn kk-copy copy', T('주소 복사'));
  copy.type = 'button';
  copy.addEventListener('click', async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch (e) {
      const ta = el('textarea'); ta.value = url; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); try { ok = document.execCommand('copy'); } catch (e2) {} ta.remove();
    }
    if (ok) { copy.classList.add('done'); copy.textContent = T('복사했어요'); }
  });
  sheet.append(orb, h, p, go, copy);
  if (isIOS) sheet.appendChild(el('p', 'kk-hint', T('Safari에서 열려면: 주소를 복사한 뒤 Safari 주소창에 붙여넣으세요.')));
  const later = el('button', 'kk-later', T('그냥 계속하기'));
  later.type = 'button';
  const close = () => {
    try { sessionStorage.setItem('qqq-kakao-dismissed', '1'); } catch (e) {}
    root.classList.add('out');
    setTimeout(() => root.remove(), reduce ? 0 : 240);
  };
  later.addEventListener('click', close);
  bg.addEventListener('click', close);
  sheet.appendChild(later);
  root.append(bg, sheet);
  document.body.appendChild(root);
})();
