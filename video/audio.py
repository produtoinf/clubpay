#!/usr/bin/env python3
"""
Trilha de áudio do vídeo do ClubPay: narração + efeitos sonoros (música de fundo opcional, com MUSICA=1).

Tudo é sintetizado aqui (sem amostras de terceiros), exceto a narração, que vem de
video/narracao/s1.wav … s9.wav (gerada por video/narrate.py ou gravada por você).

Uso: python3 video/audio.py eventos.json cenas.json saida.wav
  eventos.json  lista [{t, kind}] exportada por window.soundEvents() da animação
  cenas.json    lista [{a, b}] com início/fim de cada cena (window.sceneTimes())
"""
import json, os, subprocess, sys, wave
import numpy as np

SR = 48000
HERE = os.path.dirname(os.path.abspath(__file__))
rng = np.random.default_rng(7)


def env(n, attack=0.002, decay=0.08):
    t = np.arange(n) / SR
    a = np.clip(t / max(attack, 1e-4), 0, 1)
    return a * np.exp(-t / decay)


def tone(freq, dur, decay=0.2, attack=0.003, harmonics=((1, 1.0),)):
    n = int(dur * SR); t = np.arange(n) / SR
    s = sum(g * np.sin(2 * np.pi * freq * h * t) for h, g in harmonics)
    return s * env(n, attack, decay)


def lowpass(x, cutoff):
    a = np.exp(-2 * np.pi * cutoff / SR); y = np.empty_like(x); acc = 0.0
    for i, v in enumerate(x):
        acc = (1 - a) * v + a * acc; y[i] = acc
    return y


def highpass(x, cutoff):
    return x - lowpass(x, cutoff)


# ---------- efeitos ----------
def sfx_click():
    n = int(.03 * SR)
    noise = highpass(rng.standard_normal(n), 1500) * env(n, .0005, .006)
    return .55 * noise + .35 * tone(2600, .03, decay=.008)


def sfx_key():
    n = int(.022 * SR)
    f = 3000 + rng.uniform(-400, 400)
    return .16 * highpass(rng.standard_normal(n), 2200) * env(n, .0003, .004) + .06 * tone(f, .022, decay=.005)


def sfx_pop():
    n = int(.12 * SR); t = np.arange(n) / SR
    f = 520 + 900 * (1 - np.exp(-t / .03))
    return .42 * np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, .002, .045)


def sfx_notify():
    a = tone(1318.5, .5, decay=.18, harmonics=((1, 1), (2, .25), (3, .08)))
    b = tone(1975.5, .6, decay=.22, harmonics=((1, 1), (2, .2)))
    out = np.zeros(int(.75 * SR)); out[:len(a)] += .32 * a; o = int(.09 * SR); out[o:o + len(b)] += .3 * b
    return out


def sfx_success():
    out = np.zeros(int(.9 * SR))
    for k, f in enumerate((1046.5, 1318.5, 1568.0)):
        s = tone(f, .6, decay=.25, harmonics=((1, 1), (2, .3))); o = int(k * .075 * SR); out[o:o + len(s)] += .26 * s
    return out


def sfx_stamp():
    thud = lowpass(rng.standard_normal(int(.08 * SR)), 300) * env(int(.08 * SR), .001, .025) * 2.2
    ding = tone(1760, .9, decay=.3, harmonics=((1, 1), (2.76, .35), (5.4, .12)))
    out = np.zeros(len(ding)); out[:len(thud)] += .5 * thud; o = int(.04 * SR); out[o:] += .3 * ding[:len(out) - o]
    return out


def sfx_beep():
    return .25 * tone(1850, .14, decay=.06, attack=.004)


def sfx_whoosh():
    n = int(.55 * SR); t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    shaped = lowpass(noise, 1800) - lowpass(noise, 250)
    e = np.sin(np.pi * np.clip(t / .55, 0, 1)) ** 2
    return .35 * shaped * e


SFX = {'click': sfx_click, 'key': sfx_key, 'pop': sfx_pop, 'notify': sfx_notify, 'success': sfx_success,
       'stamp': sfx_stamp, 'beep': sfx_beep, 'whoosh': sfx_whoosh}
GAIN = {'key': .7, 'whoosh': .55, 'pop': .8}


# ---------- música de fundo (pad suave, acordes originais) ----------
def music(total):
    n = int(total * SR); t = np.arange(n) / SR; out = np.zeros(n)
    # progressão: Cmaj9 – Am9 – Fmaj9 – G6, 4 s cada
    chords = [(130.81, 164.81, 196.0, 246.94, 293.66), (110.0, 130.81, 164.81, 196.0, 246.94),
              (87.31, 130.81, 174.61, 220.0, 261.63), (98.0, 146.83, 196.0, 246.94, 329.63)]
    seg = 4.0
    for i in range(int(np.ceil(total / seg)) + 1):
        c = chords[i % 4]; a = int(i * seg * SR); b = min(n, int((i + 1) * seg * SR + 1.5 * SR))
        if a >= n: break
        tt = np.arange(b - a) / SR
        e = np.clip(tt / 1.2, 0, 1) * np.clip((seg + 1.5 - tt) / 1.5, 0, 1)
        for k, f in enumerate(c):
            det = 1 + .0018 * (k - 2)
            out[a:b] += (.05 / (1 + .3 * k)) * e * (np.sin(2 * np.pi * f * det * tt) + .35 * np.sin(2 * np.pi * f * 2.001 * tt))
    # pulso leve (pluck) em colcheias, dá ritmo sem atrapalhar a voz
    notes = [523.25, 659.25, 783.99, 659.25, 587.33, 659.25, 783.99, 880.0]
    step = .5
    for j in range(int(total / step)):
        s = tone(notes[j % 8], .45, decay=.12, harmonics=((1, 1), (2, .15)))
        o = int(j * step * SR); m = min(len(s), n - o)
        if m > 0: out[o:o + m] += .028 * s[:m]
    fade = np.clip(t / 1.5, 0, 1) * np.clip((total - t) / 2.5, 0, 1)
    return lowpass(out, 5000) * fade


def read_audio(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64)


def main():
    events = json.load(open(sys.argv[1])); scenes = json.load(open(sys.argv[2])); out_path = sys.argv[3]
    total = max(s['b'] for s in scenes); n = int(total * SR) + SR
    sfx = np.zeros(n); voice = np.zeros(n)
    cache = {}
    for e in events:
        k = e['kind']
        s = SFX[k]() if k in ('key',) else cache.setdefault(k, SFX[k]())
        o = int(max(0, e['t']) * SR); m = min(len(s), n - o)
        sfx[o:o + m] += GAIN.get(k, 1.0) * s[:m]
    # narração: cada cena começa a falar 0,35 s depois de entrar
    ndir = os.path.join(HERE, 'narracao')
    for i, sc in enumerate(scenes):
        f = os.path.join(ndir, f's{i + 1}.wav')
        if not os.path.exists(f): continue
        v = read_audio(f); o = int((sc['a'] + .35) * SR); m = min(len(v), n - o)
        voice[o:o + m] += v[:m]
    peak = np.max(np.abs(voice)) or 1; voice = voice / peak * .9
    mix = .9 * voice + .75 * sfx
    track = os.environ.get('MUSICA_ARQUIVO')
    if track:  # trilha sonora externa, presente entre as falas e abaixando sob a voz
        mus = read_audio(track)[int(float(os.environ.get('MUSICA_INICIO', '0')) * SR):]
        if len(mus) < n: mus = np.tile(mus, n // max(len(mus), 1) + 1)
        mus = mus[:n]
        active = lowpass(np.abs(voice), 8) > .012  # trechos com fala
        v_rms = np.sqrt(np.mean(voice[active] ** 2)) if active.any() else .15
        m_rms = np.sqrt(np.mean(mus[:int(total * SR)] ** 2)) or 1
        mus = mus / m_rms * v_rms * float(os.environ.get('MUSICA_VOLUME', '0.8'))  # entre as falas: ~ -2 dB da voz
        t = np.arange(n) / SR
        mus *= np.clip(t / .25, 0, 1) * np.clip((total - t) / 2.5, 0, 1)  # entra rápido, sai em fade
        duck = lowpass(np.where(active, .45, 1.0), 4)  # durante a fala: ~ -9 dB da voz
        mix = mix + .9 * mus * duck
    if os.environ.get('MUSICA') == '1':  # música de fundo opcional (desligada por padrão)
        mus = np.pad(music(total), (0, n - int(total * SR)))
        active = lowpass(np.abs(voice), 6) > .01  # música abaixa (ducking) enquanto há voz
        duck = lowpass(np.where(active, .32, 1.0), 3)
        mix = mix + mus * duck * 1.1
    mix = np.tanh(mix * 1.1) * .92  # limitador suave
    pcm = (np.clip(mix[:int(total * SR)], -1, 1) * 32767).astype(np.int16)
    with wave.open(out_path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
    print(f'áudio: {out_path} ({total:.1f} s)')


if __name__ == '__main__':
    main()
