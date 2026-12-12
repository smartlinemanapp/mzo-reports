// UI overhaul QA for one or more report pages.
// Usage (from the repo root):
//   PAGES=withheld.html,jjm.html OUT=<dir> node <browser.mjs> http://localhost:3001/index.html --script <this file> --timeout 60000
// For each page: OLD (git HEAD) vs NEW (working tree), dark + light, at 1280px:
//   numbers  = multiset of every number in the visible text (must be identical old vs new)
//   contrast = text elements failing WCAG AA (4.5:1, 3:1 for large text)
// NEW only at 390px: horizontal overflow. Screenshots of NEW: 390 + 1280, dark + light.
// Also reports non-GET requests (must be none) and page errors.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync } from 'child_process';
import { createHash } from 'crypto';

const REPO = 'D:/Dipankar/MyCodes/AI Projects/mzo_report_pwa';
const PAGES = (process.env.PAGES || '').split(',').filter(Boolean);
const OUT = process.env.OUT || path.join(os.tmpdir(), 'mzo_ui_qa');
const WAIT = Number(process.env.WAIT || 8000);
const H = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);

function contrastScan() {
  const lum = (c) => { const v = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map((x) => parseFloat(x)); return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; };
  const bgOf = (el) => { const layers = []; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage && cs.backgroundImage !== 'none') return null; const b = parse(cs.backgroundColor); if (b && b.a > 0) { layers.push(b); if (b.a >= 1) break; } } let base = [255, 255, 255]; for (let i = layers.length - 1; i >= 0; i--) { const L = layers[i]; base = base.map((v, k) => L.rgb[k] * L.a + v * (1 - L.a)); } return base; };
  let bad = 0, total = 0; const samples = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  while (walker.nextNode()) {
    const t = walker.currentNode; if (!t.textContent.trim()) continue;
    const el = t.parentElement; if (!el || seen.has(el)) continue; seen.add(el);
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight * 3) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.3) continue;
    if (el.closest('canvas, svg, script, style, .modal:not(.show), [hidden], #mzo-autosync-badge')) continue;
    const fg = parse(cs.color); const bg = bgOf(el); if (!fg || !bg) continue;
    const f = fg.rgb.map((v, k) => v * fg.a + bg[k] * (1 - fg.a));
    const L1 = lum(f), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const large = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && parseInt(cs.fontWeight, 10) >= 700);
    total++;
    if (ratio < (large ? 3 : 4.5)) {
      bad++;
      if (samples.length < 8) {
        const sel = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
        samples.push(t.textContent.trim().slice(0, 20) + ' | ' + sel + ' | ' + ratio.toFixed(1));
      }
    }
  }
  return { bad, total, samples };
}

function numbers() {
  const badge = document.getElementById('mzo-autosync-badge');
  if (badge) badge.remove();
  const txt = document.body.innerText || '';
  return (txt.match(/\d[\d,.]*%?/g) || []).sort().join(' ');
}

export default async function run(page) {
  fs.mkdirSync(OUT, { recursive: true });
  await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistrations(); await Promise.all(r.map((x) => x.unregister())); });
  await page.addInitScript(() => {
    try { Object.defineProperty(navigator.serviceWorker, 'register', { value: () => Promise.reject(new Error('qa')) }); } catch (e) {}
    try { localStorage.setItem('mzo_nsc_urgent_seen_day', new Date().toDateString()); localStorage.setItem('mzo_withheld_notice_day', new Date().toDateString()); localStorage.setItem('mzo_defective_notice_day', new Date().toDateString()); } catch (e) {}
  });
  const posts = []; page.on('request', (r) => { if (!['GET', 'HEAD', 'OPTIONS'].includes(r.method())) posts.push(r.method() + ' ' + r.url().slice(0, 90)); });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
  let oldBody = null;
  await page.route(/localhost:3001\/.*\.html(\?.*)?$/, (route) => {
    if (oldBody != null && route.request().resourceType() === 'document') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: oldBody });
    return route.continue();
  });
  const res = {};
  for (const p of PAGES) {
    let old = '';
    try { old = execSync(`git show HEAD:${p}`, { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); } catch (e) { old = ''; }
    const r = { numbersMatch: {}, contrast: {}, overflow390: {}, samples: {} };
    // Warm-up: load once so the dataset is cached before old/new are measured.
    oldBody = null;
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('http://localhost:3001/' + p, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(WAIT * 2);
    let oldRef = null;
    for (const theme of ['light', 'dark']) {
      const got = {};
      for (const mode of ['old', 'new']) {
        if (mode === 'old' && (!old || oldRef)) { if (oldRef) got.old = oldRef; continue; }
        oldBody = mode === 'old' ? old : null;
        await page.evaluate((t) => localStorage.setItem('theme', t), theme);
        await page.setViewportSize({ width: 1280, height: 900 });
        try { await page.goto('http://localhost:3001/' + p, { waitUntil: 'domcontentloaded', timeout: 45000 }); } catch (e) { got[mode] = { err: 'load: ' + e.message.slice(0, 80) }; continue; }
        await page.waitForTimeout(WAIT);
        await page.evaluate(() => document.querySelectorAll('#mzo-app-update-overlay,#mzo-error-card').forEach((e) => e.remove()));
        const c = await page.evaluate(contrastScan);
        const themeAttr = await page.evaluate(() => document.documentElement.getAttribute('data-mzo-theme') || 'none');
        got[mode] = { c, themeAttr };
        if (mode === 'new') {
          await page.screenshot({ path: `${OUT}/${p.replace(/\W/g, '_')}_1280_${theme}.png` });
        }
        got[mode].nums = await page.evaluate(numbers);
        if (mode === 'old') {
          oldRef = got.old;
          await page.setViewportSize({ width: 390, height: 844 });
          await page.goto('http://localhost:3001/' + p, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
          await page.waitForTimeout(WAIT);
          oldRef.overflow390 = await page.evaluate(() => document.documentElement.scrollWidth);
          oldBody = null;
        }
      }
      oldBody = null;
      r.contrast[theme] = (got.old && got.old.c ? got.old.c.bad + '/' + got.old.c.total : '-') + ' -> ' + (got.new && got.new.c ? got.new.c.bad + '/' + got.new.c.total : '-') + ' (theme attr ' + (got.new && got.new.themeAttr) + ')';
      r.samples[theme] = got.new && got.new.c ? got.new.c.samples : [];
      if (got.old && got.new && got.old.nums != null && got.new.nums != null) {
        r.numbersMatch[theme] = got.old.nums === got.new.nums ? 'yes (' + got.new.nums.split(' ').length + ' numbers)' : 'NO old ' + H(got.old.nums) + ' new ' + H(got.new.nums);
        if (got.old.nums !== got.new.nums) {
          const a = got.old.nums.split(' '), b = got.new.nums.split(' ');
          r.numbersMatch[theme] += ' onlyOld=' + a.filter((x) => !b.includes(x)).slice(0, 8).join(',') + ' onlyNew=' + b.filter((x) => !a.includes(x)).slice(0, 8).join(',');
        }
      }
      // phone
      await page.setViewportSize({ width: 390, height: 844 });
      try { await page.goto('http://localhost:3001/' + p, { waitUntil: 'domcontentloaded', timeout: 45000 }); } catch (e) {}
      await page.waitForTimeout(WAIT);
      await page.evaluate(() => document.querySelectorAll('#mzo-app-update-overlay,#mzo-error-card').forEach((e) => e.remove()));
      r.overflow390[theme] = 'old ' + (oldRef ? oldRef.overflow390 : '-') + ' -> new ' + await page.evaluate(() => document.documentElement.scrollWidth);
      await page.screenshot({ path: `${OUT}/${p.replace(/\W/g, '_')}_390_${theme}.png` });
    }
    res[p] = r;
  }
  await page.evaluate(() => localStorage.setItem('theme', 'dark'));
  return { res, posts, errs, screenshots: OUT };
}
