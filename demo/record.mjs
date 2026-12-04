// Grava o vídeo de demonstração do LumiKeyboard a partir do preview (index.html), em inglês ou português.
// Uso: node demo/record.mjs <saída.mp4> <en|pt>     ex.: node demo/record.mjs demo/lumikeyboard-demo-en.mp4 en
// Precisa de: chromium e ffmpeg no PATH, Node 22+ (WebSocket nativo).
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const OUT = process.argv[2] || 'lumikeyboard-demo.mp4';
const LANG = process.argv[3] || 'en';
const PAGE = pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'index.html')).href + `?ui=${LANG}`;
// roteiro nos dois idiomas: legendas, o que é digitado e a palavra que a demonstração escolhe
const TXT = {
  en: { langs: ['en', 'es', 'pt'], intro: '<b>LumiKeyboard</b> — a windows phone style keyboard',
        fix: 'autocorrect fixes typos and apostrophes', sentence: 'im almost there, dont start teh movie',
        undo: '⌫ right after a correction undoes it', undoText: 'this is lumi ',
        sug: 'tap a suggestion to finish the word', sugText: 'see you tomo', sugPick: 'tomorrow',
        acc: 'hold a letter for accents', accWord: ['caf', 'e', 'é'], emoji: 'emoji, with your recent ones first',
        lang: 'swipe the space bar to switch languages', color: 'in your accent color', end: '<b>LumiKeyboard</b> · open source' },
  pt: { langs: ['pt', 'es', 'en'], intro: '<b>LumiKeyboard</b> — um teclado no estilo windows phone',
        fix: 'o corretor arruma acentos e erros de digitação', sentence: 'voce vai no aniversario do pedro sabado',
        undo: '⌫ logo depois de uma correção desfaz', undoText: 'eu tbm ',
        sug: 'toque numa sugestão pra completar a palavra', sugText: 'ate amanh', sugPick: 'amanhã',
        acc: 'segure uma letra pros acentos', accWord: ['ol', 'a', 'á'], emoji: 'emoji, com os recentes primeiro',
        lang: 'deslize na barra de espaço pra trocar de idioma', color: 'na sua cor de realce', end: '<b>LumiKeyboard</b> · open-source' },
}[LANG];
const W = 540, H = 960, DPR = 2; // vídeo 1080x1920 (vertical)
const work = mkdtempSync(join(tmpdir(), 'lumikeyboard-demo-'));
const frames = join(work, 'frames'); mkdirSync(frames);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- Chromium + CDP ----
const port = 9335;
const chrome = spawn('chromium', [`--headless=new`, `--remote-debugging-port=${port}`, `--user-data-dir=${join(work, 'profile')}`,
  `--window-size=${W},${H}`, '--hide-scrollbars', '--mute-audio', '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 50 && !targets; i++) { await sleep(200); try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch {} }
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let seq = 0; const waiting = new Map(), handlers = {};
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result); waiting.delete(m.id); } else if (m.method) handlers[m.method]?.(m.params); };
const cdp = (method, params = {}) => new Promise(r => { const id = ++seq; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const js = async expr => (await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }))?.result?.value;
await cdp('Page.enable');
await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: false });

// ---- gravação: screencast com o horário de cada quadro ----
const shots = [];
handlers['Page.screencastFrame'] = p => {
  const f = join(frames, `${String(shots.length).padStart(5, '0')}.jpg`);
  writeFileSync(f, Buffer.from(p.data, 'base64'));
  shots.push({ f, t: p.metadata.timestamp });
  cdp('Page.screencastFrameAck', { sessionId: p.sessionId });
};

// ---- palco: legenda + círculo de toque; esconde os ajustes do preview e "envia" o que foi digitado ----
const STAGE = `(() => {
  const s=document.createElement('style'); s.textContent=\`
    #cap{position:fixed;left:0;right:0;bottom:26px;text-align:center;color:#fff;font:300 22px Selawik,'Segoe UI',sans-serif;letter-spacing:.3px;opacity:0;transition:opacity .35s;z-index:99;pointer-events:none}
    #cap b{color:var(--accent);font-weight:400}
    #dot{position:fixed;width:40px;height:40px;margin:-20px 0 0 -20px;border-radius:50%;background:rgba(255,255,255,.35);border:2px solid rgba(255,255,255,.7);pointer-events:none;z-index:100;opacity:0;transform:scale(.6);transition:opacity .12s, transform .12s}
    #dot.on{opacity:1;transform:scale(1)}
    .opts{display:none}
    .phone{transform:scale(1.12);margin-top:-36px}\`;
  document.head.append(s);
  const c=document.createElement('div'); c.id='cap'; document.body.append(c);
  const d=document.createElement('div'); d.id='dot'; document.body.append(d);
  addEventListener('pointerdown',e=>{d.style.left=e.clientX+'px';d.style.top=e.clientY+'px';d.classList.add('on')},true);
  addEventListener('pointermove',e=>{d.style.left=e.clientX+'px';d.style.top=e.clientY+'px'},true);
  addEventListener('pointerup',()=>d.classList.remove('on'),true);
  window.cap=t=>{ c.style.opacity=0; setTimeout(()=>{ c.innerHTML=t; c.style.opacity=t?1:0; },250); };
  window.sendDemo=()=>{ const b=document.createElement('div'); b.className='b me'; b.textContent=text.trim(); document.querySelector('.msgs').append(b);
    text=''; fix=null; autoSpace=false; shift=1; render(); };
})()`;

// ---- dedo de mentira: eventos de mouse reais (popup da tecla, segurar, deslizar) ----
const center = async sel => js(`(() => { const e=${sel}; if(!e) return null; e.scrollIntoView({block:"nearest", inline:"nearest"}); const r=e.getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]; })()`);
const mouse = (type, x, y, extra = {}) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });
async function tap(sel, hold = 70, after = 60) {
  const p = await center(sel); if (!p) throw new Error('não achei: ' + sel);
  await mouse('mouseMoved', ...p, { buttons: 0 }); await mouse('mousePressed', ...p); await sleep(hold); await mouse('mouseReleased', ...p); await sleep(after);
}
const key = k => `document.querySelector('.k[data-k=${JSON.stringify(k)}]')`;
async function typeKeys(s) { for (const ch of s) await tap(key(ch === ' ' ? 'space' : ch.toLowerCase())); }
const sug = w => `[...document.querySelectorAll('#sug span')].find(e=>e.textContent===${JSON.stringify(w)})`;
async function holdPick(k, alt) { // segura a tecla, desliza até o acento e solta
  const p = await center(key(k)); await mouse('mouseMoved', ...p, { buttons: 0 }); await mouse('mousePressed', ...p); await sleep(650);
  const a = await center(`[...document.querySelectorAll('.alts span')].find(e=>e.textContent===${JSON.stringify(alt)})`);
  for (let i = 1; i <= 6; i++) { await mouse('mouseMoved', p[0] + (a[0] - p[0]) * i / 6, p[1] + (a[1] - p[1]) * i / 6); await sleep(40); }
  await sleep(300); await mouse('mouseReleased', ...a); await sleep(200);
}
const cap = t => js(`cap(${JSON.stringify(t)})`);
const send = async () => { await sleep(900); await tap(key('⏎'), 70, 0); await js('sendDemo()'); await sleep(700); };

// ================= roteiro =================
await cdp('Page.navigate', { url: PAGE }); await sleep(800);
await js(`localStorage.clear(); localStorage.setItem('kb.langs', ${JSON.stringify(JSON.stringify(TXT.langs))}); localStorage.setItem('kb.lang', ${JSON.stringify(JSON.stringify(TXT.langs[0]))}); localStorage.setItem('kb.accent', '"#1ba1e2"')`);
await cdp('Page.reload'); await sleep(1500); // dicionários carregados
await js(STAGE); await sleep(300);
await cdp('Page.startScreencast', { format: 'jpeg', quality: 88, everyNthFrame: 1 });
await cap(TXT.intro); await sleep(2200);

await cap(TXT.fix); await sleep(500);
await typeKeys(TXT.sentence + ' '); await send();

await cap(TXT.undo); await sleep(500);
await typeKeys(TXT.undoText); await sleep(1100);
await tap(key('⌫')); await sleep(1300); await send();

await cap(TXT.sug); await sleep(500);
await typeKeys(TXT.sugText); await sleep(900);
await tap(sug(TXT.sugPick), 90, 0); await sleep(500); await send();

await cap(TXT.acc); await sleep(500);
await typeKeys(TXT.accWord[0]); await holdPick(TXT.accWord[1], TXT.accWord[2]); await send();

await cap(TXT.emoji); await sleep(400);
await tap(key('☺')); await sleep(700);
await tap(`document.querySelectorAll('.tabs span')[4]`); await sleep(600);
await tap(`[...document.querySelectorAll('.emo span')].find(e=>e.textContent==='☕')`); await sleep(400);
await tap(`document.querySelectorAll('.tabs span')[1]`); await sleep(600);
await tap(`[...document.querySelectorAll('.emo span')].find(e=>e.textContent==='😊')`); await sleep(400);
await tap(`document.querySelectorAll('.tabs span')[0]`); await sleep(900);
await tap(key('abc')); await sleep(300); await send();

await cap(TXT.lang); await sleep(500);
{ const p = await center(key('space')); await mouse('mousePressed', ...p); for (let i = 1; i <= 8; i++) { await mouse('mouseMoved', p[0] + i * 12, p[1]); await sleep(30); } await mouse('mouseReleased', p[0] + 96, p[1]); }
await sleep(1100);
await typeKeys('hasta manana '); await send();

await cap(TXT.color); await sleep(400);
for (const c of ['#e51400', '#60a917', '#f0a30a', '#aa00ff', '#1ba1e2']) { await js(`setAccent('${c}')`); await sleep(650); }
await cap(TXT.end); await sleep(2200);

await cdp('Page.stopScreencast'); await sleep(300);
ws.close(); chrome.kill();

// ---- monta o MP4: cada quadro dura até o próximo ----
const list = shots.map((s, i) => `file '${s.f}'\nduration ${Math.max(0.001, ((shots[i + 1]?.t ?? s.t + 0.5) - s.t)).toFixed(4)}`).join('\n') + `\nfile '${shots.at(-1).f}'\n`;
writeFileSync(join(work, 'list.txt'), list);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(work, 'list.txt'),
  '-vf', 'fps=30,scale=1080:1920:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-movflags', '+faststart', OUT], { stdio: 'inherit' });
rmSync(work, { recursive: true, force: true });
console.log(`ok: ${OUT} (${shots.length} quadros)`);
