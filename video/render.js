'use strict';
/**
 * Gera os vídeos do ClubPay a partir de video/clubpay-video.html, quadro a quadro.
 *
 *   npm run video
 *
 * Requer (só para gerar o vídeo, não para rodar o site): Playwright com Chromium, ffmpeg e Python 3 com numpy.
 *
 * Áudio: efeitos sonoros e música são sintetizados por video/audio.py nos momentos da animação;
 * a narração vem de video/narracao/s1.wav … s9.wav (video/narrate.py). Antes de gravar, a duração
 * de cada cena é ajustada à fala correspondente (data-start/data-end em clubpay-video.html).
 *
 * Trilha sonora opcional (uma música sua, com licença de uso):
 *   MUSICA_ARQUIVO=trilha.mp3   a música (fica fora do repositório)
 *   MUSICA_INICIO=0.163         segundo da música que corresponde ao início do vídeo (um tempo forte)
 *   MUSICA_BATIDAS=cortes.json  lista de tempos fortes, já no tempo do vídeo; cada troca de cena
 *                               cai no primeiro tempo forte depois do fim da fala
 *   MUSICA_VOLUME=0.8           volume da música entre as falas, em relação à voz (abaixa sozinha durante a fala)
 * Saídas:
 *   public/video/clubpay-demo.mp4           paisagem 1280×720 (usado na página inicial)
 *   public/video/clubpay-demo-poster.jpg    imagem de capa do player
 *   public/video/clubpay-demo-vertical.mp4  retrato 720×1280 (Reels/Stories)
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawn, execFileSync } = require('node:child_process');
const { chromium } = require('playwright');

const FPS = 30;
const root = path.join(__dirname, '..');
const outDir = path.join(root, 'public', 'video');
const htmlFile = path.join(__dirname, 'clubpay-video.html');
const src = 'file://' + htmlFile;
const narrDir = path.join(__dirname, 'narracao');
const tmpDir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'clubpay-video-'));
const SPEECH_DELAY = 0.35, TAIL = 1.0, MIN_SCENE = 5.0;

function durationOf(file) {
  return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
}

/** Ajusta a duração de cada cena à narração: fala + respiro, nunca menos que MIN_SCENE. */
function fitScenesToNarration() {
  let html = fs.readFileSync(htmlFile, 'utf8');
  let i = 0, t = 0;
  const grid = process.env.MUSICA_BATIDAS ? JSON.parse(fs.readFileSync(process.env.MUSICA_BATIDAS, 'utf8')) : null;
  const snap = (x) => { const g = grid && grid.find((v) => v >= x - 0.02); return g === undefined || g === null ? x : g; };
  html = html.replace(/<section class="scene" data-start="[\d.]+" data-end="([\d.]+)"/g, (m, end) => {
    i++;
    const f = path.join(narrDir, `s${i}.wav`);
    const len = fs.existsSync(f) ? Math.max(MIN_SCENE, Math.ceil((durationOf(f) + SPEECH_DELAY + TAIL) * 10) / 10) : null;
    if (len === null) return m;
    const a = t; t = grid ? Math.round(snap(t + len) * 1000) / 1000 : Math.round((t + len) * 10) / 10;
    return `<section class="scene" data-start="${a}" data-end="${t}"`;
  });
  fs.writeFileSync(htmlFile, html);
}

function ffmpeg(args) {
  const p = spawn('ffmpeg', args, { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((resolve, reject) => p.on('close', (c) => (c ? reject(new Error(`ffmpeg saiu com ${c}`)) : resolve())));
  return { stdin: p.stdin, done };
}

async function renderOne(browser, { width, height, file, poster, audio }) {
  const silent = path.join(tmpDir, path.basename(file));
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.goto(src);
  await page.evaluate(() => document.fonts.ready);
  const duration = await page.evaluate(() => window.DURATION);
  const frames = Math.round(duration * FPS);
  if (poster) poster.frame = Math.round((await page.evaluate(() => window.sceneTimes()[4].a + 4.5)) * FPS);
  const enc = ffmpeg(['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-pix_fmt', 'yuv420p', '-an', silent]);
  for (let i = 0; i < frames; i++) {
    await page.evaluate((t) => window.render(t), i / FPS);
    const png = await page.screenshot({ type: 'png' });
    if (!enc.stdin.write(png)) await new Promise((r) => enc.stdin.once('drain', r));
    if (poster && i === poster.frame) fs.writeFileSync(poster.file, await page.screenshot({ type: 'jpeg', quality: 82 }));
  }
  enc.stdin.end();
  await enc.done;
  await page.close();
  // junta o vídeo com a trilha (AAC, volume normalizado para web/redes sociais)
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', silent, '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy',
    '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000', '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-shortest', '-movflags', '+faststart', file]);
  console.log(`✓ ${path.relative(root, file)} (${frames} quadros, ${(fs.statSync(file).size / 1e6).toFixed(1)} MB)`);
}

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  fitScenesToNarration();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(src);
    const events = path.join(tmpDir, 'eventos.json'), scenes = path.join(tmpDir, 'cenas.json'), audio = path.join(tmpDir, 'trilha.wav');
    fs.writeFileSync(events, JSON.stringify(await page.evaluate(() => window.soundEvents())));
    fs.writeFileSync(scenes, JSON.stringify(await page.evaluate(() => window.sceneTimes())));
    await page.close();
    execFileSync(process.env.PYTHON || 'python3', [path.join(__dirname, 'audio.py'), events, scenes, audio], { stdio: 'inherit' });
    await renderOne(browser, { width: 1280, height: 720, file: path.join(outDir, 'clubpay-demo.mp4'), audio,
      poster: { file: path.join(outDir, 'clubpay-demo-poster.jpg') } });
    await renderOne(browser, { width: 720, height: 1280, file: path.join(outDir, 'clubpay-demo-vertical.mp4'), audio });
  } finally {
    await browser.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
