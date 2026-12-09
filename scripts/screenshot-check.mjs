// usage: CHROME_BIN=<chrome> node scripts/screenshot-check.mjs <base-url> <out-dir>
// Loads the welcome page in light/dark x desktop/phone in headless Chrome, saves screenshots,
// and asserts the skin actually rendered (catches Element renaming a class or token we rely on).
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const [base, outDir] = process.argv.slice(2);
if (!base || !outDir) { console.error('usage: screenshot-check.mjs <base-url> <out-dir>'); process.exit(2); }
mkdirSync(outDir, { recursive: true });

const chrome = process.env.CHROME_BIN || 'google-chrome';
const port = 9300 + Math.floor(Math.random() * 500);
const proc = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${port}`,
  `--user-data-dir=${mkdtempSync(tmpdir() + '/shot-')}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let targets;
for (let i = 0; i < 60; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(250); } }
if (!targets) { console.error('could not start Chrome'); proc.kill(); process.exit(2); }
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
// Every DevTools call has a deadline, so a stuck page fails with a reason instead of hanging CI.
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const i = ++id;
  const timer = setTimeout(() => { pending.delete(i); reject(new Error(`DevTools call timed out: ${method}`)); }, 20000);
  pending.set(i, (d) => { clearTimeout(timer); resolve(d); });
  ws.send(JSON.stringify({ id: i, method, params }));
});
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.result?.value;

// Everything is evaluated in-page and returned as plain data.
const inspect = `(() => {
  const q = (s) => document.querySelector(s);
  const cs = (el) => el && getComputedStyle(el);
  const login = q('.mx_WelcomePage_body a[href="#/login"]');
  const welcome = q('.mx_Welcome');
  const logo = q('.mx_WelcomePage_body img');
  return {
    h1: q('.mx_WelcomePage_body h1')?.textContent ?? null,
    loginBg: cs(login)?.backgroundColor ?? null,
    authBgImage: cs(q('.mx_AuthPage'))?.backgroundImage ?? null,
    glassBg: cs(welcome?.parentElement)?.backgroundColor ?? null,
    footerBg: cs(q('.mx_AuthFooter'))?.backgroundColor ?? null,
    logoLoaded: !!logo && logo.complete && logo.naturalWidth > 0,
    darkTheme: document.body.className.includes('cpd-theme-dark') || document.documentElement.className.includes('cpd-theme-dark'),
    hScroll: document.documentElement.scrollWidth > window.innerWidth,
  };
})()`;

const cases = [
  { name: 'desktop-light', w: 1280, h: 800, scheme: 'light' },
  { name: 'desktop-dark', w: 1280, h: 800, scheme: 'dark' },
  { name: 'phone-light', w: 390, h: 844, scheme: 'light' },
  { name: 'phone-dark', w: 390, h: 844, scheme: 'dark' },
];
const failures = [];
let wedged = false; // after a capture timeout Chrome is stuck; stop instead of piling up timeouts
for (const c of cases) {
  if (wedged) { failures.push(`${c.name}: skipped, Chrome stopped responding in an earlier case`); continue; }
  try {
  await send('Emulation.setDeviceMetricsOverride', { width: c.w, height: c.h, deviceScaleFactor: 2, mobile: c.w < 600 });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: c.scheme }] });
  await send('Page.navigate', { url: 'about:blank' });
  await send('Page.navigate', { url: `${base}/#/welcome` });
  let found = false;
  for (let i = 0; i < 30 && !found; i++) { found = await evaluate(`!!document.querySelector('.mx_WelcomePage_body h1')`); if (!found) await sleep(500); }
  await sleep(1000); // let the logo and theme settle
  const r = found ? await evaluate(inspect) : null;
  const check = (ok, msg) => { if (!ok) failures.push(`${c.name}: ${msg}`); };
  check(found, 'welcome page never rendered (.mx_WelcomePage_body h1)');
  if (r) {
    check(r.h1?.includes('Forest Network'), `heading is ${JSON.stringify(r.h1)}`);
    check(r.loginBg === 'rgb(83, 89, 70)', `sign-in button background is ${r.loginBg}, expected olive rgb(83, 89, 70)`);
    check(r.authBgImage?.includes('linear-gradient') && !r.authBgImage.includes('url('), `start-screen background is ${r.authBgImage}`);
    check(r.glassBg === 'rgba(0, 0, 0, 0)', `glass wrapper not transparent: ${r.glassBg}`);
    check(r.footerBg === 'rgba(0, 0, 0, 0)', `footer not transparent: ${r.footerBg}`);
    check(r.logoLoaded, 'logo image did not load');
    check(r.darkTheme === (c.scheme === 'dark'), `theme mismatch (dark=${r.darkTheme}, wanted ${c.scheme})`);
    check(!r.hScroll, 'page scrolls horizontally');
  }
  // Screenshot last: the assertions above are cheap and say what is wrong. Unskinned Element's blur
  // effects can make software-rendered capture very slow, so a timeout here is reported, not fatal to the others' reasons.
  try {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`${outDir}/${c.name}.png`, Buffer.from(shot.result.data, 'base64'));
  } catch (e) { failures.push(`${c.name}: ${e.message}`); wedged = true; }
  } catch (e) { failures.push(`${c.name}: ${e.message}`); }
  console.log(`${c.name}: ${failures.some((f) => f.startsWith(c.name)) ? 'FAIL' : 'ok'}`);
}
ws.close(); proc.kill();
if (failures.length) { console.error('\n' + failures.map((f) => 'FAIL ' + f).join('\n')); process.exit(1); }
console.log('screenshot check passed; images in ' + outDir);
