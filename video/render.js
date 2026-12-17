'use strict';
/**
 * Gera os vídeos do ClubPay a partir de video/clubpay-video.html, quadro a quadro.
 *
 *   npm run video
 *
 * Requer (só para gerar o vídeo, não para rodar o site): Playwright com Chromium e ffmpeg.
 * Saídas:
 *   public/video/clubpay-demo.mp4           paisagem 1280×720 (usado na página inicial)
 *   public/video/clubpay-demo-poster.jpg    imagem de capa do player
 *   public/video/clubpay-demo-vertical.mp4  retrato 720×1280 (Reels/Stories)
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');

const FPS = 30;
const root = path.join(__dirname, '..');
const outDir = path.join(root, 'public', 'video');
const src = 'file://' + path.join(__dirname, 'clubpay-video.html');

function ffmpeg(args) {
  const p = spawn('ffmpeg', args, { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((resolve, reject) => p.on('close', (c) => (c ? reject(new Error(`ffmpeg saiu com ${c}`)) : resolve())));
  return { stdin: p.stdin, done };
}

async function renderOne(browser, { width, height, file, poster }) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.goto(src);
  await page.evaluate(() => document.fonts.ready);
  const duration = await page.evaluate(() => window.DURATION);
  const frames = Math.round(duration * FPS);
  const enc = ffmpeg(['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', file]);
  for (let i = 0; i < frames; i++) {
    await page.evaluate((t) => window.render(t), i / FPS);
    const png = await page.screenshot({ type: 'png' });
    if (!enc.stdin.write(png)) await new Promise((r) => enc.stdin.once('drain', r));
    if (poster && i === Math.round(poster.at * FPS)) fs.writeFileSync(poster.file, await page.screenshot({ type: 'jpeg', quality: 82 }));
  }
  enc.stdin.end();
  await enc.done;
  await page.close();
  console.log(`✓ ${path.relative(root, file)} (${frames} quadros, ${(fs.statSync(file).size / 1e6).toFixed(1)} MB)`);
}

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  try {
    await renderOne(browser, { width: 1280, height: 720, file: path.join(outDir, 'clubpay-demo.mp4'),
      poster: { at: 31.5, file: path.join(outDir, 'clubpay-demo-poster.jpg') } });
    await renderOne(browser, { width: 720, height: 1280, file: path.join(outDir, 'clubpay-demo-vertical.mp4') });
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
