#!/usr/bin/env python3
"""
Gera a narração do vídeo (video/narracao/s1.wav … s9.wav) a partir de video/narracao.json.

Duas vozes possíveis:

  1) ElevenLabs (voz natural; precisa de conta e chave de API):
       export ELEVENLABS_API_KEY=...        # nunca coloque a chave no repositório
       python3 video/narrate.py --elevenlabs "Raquel"      # nome ou voice_id da voz

  2) Piper pt_BR "faber" (código aberto, roda offline):
       pip install piper-tts
       baixe pt_BR-faber-medium.onnx e .onnx.json de huggingface.co/rhasspy/piper-voices (pt/pt_BR/faber/medium)
       python3 video/narrate.py caminho/para/pt_BR-faber-medium.onnx

Para usar a sua própria voz, grave s1.wav … s9.wav com as falas de narracao.json e
coloque em video/narracao/ (não rode este script). O vídeo se ajusta à duração de cada fala.
"""
import json, os, shutil, subprocess, sys, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'narracao')
API = 'https://api.elevenlabs.io/v1'
CLEAN = ('silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,'
         'highpass=f=70,{eq}acompressor=threshold=-18dB:ratio=3:attack=5:release=80,aresample=48000')


def eleven(path, body=None):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode() if body else None,
                                 headers={'xi-api-key': os.environ.get('ELEVENLABS_API_KEY', ''),
                                          'Content-Type': 'application/json', 'Accept': 'audio/mpeg' if body else 'application/json'})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def voice_id(name):
    voices = json.loads(eleven('/voices'))['voices']
    for v in voices:
        if name in (v['voice_id'], v['name']) or v['name'].lower().startswith(name.lower()):
            return v['voice_id'], v['name']
    sys.exit(f'Voz "{name}" não encontrada na sua conta. Disponíveis: ' + ', '.join(v['name'] for v in voices))


def main():
    os.makedirs(OUT, exist_ok=True)
    falas = json.load(open(os.path.join(HERE, 'narracao.json'), encoding='utf-8'))['falas']
    use_eleven = sys.argv[1] == '--elevenlabs'
    if use_eleven:
        vid, vname = voice_id(sys.argv[2] if len(sys.argv) > 2 else 'Raquel')
        print(f'voz ElevenLabs: {vname} ({vid})')
    else:
        model = sys.argv[1]
        piper = shutil.which('piper') or os.path.join(os.path.dirname(sys.executable), 'piper')
    prev = None
    for i, f in enumerate(falas, 1):
        dst = os.path.join(OUT, f's{i}.wav')
        if use_eleven:
            raw = os.path.join(OUT, f'_s{i}.mp3')
            # texto normal: a ElevenLabs lê "ClubPay" e "QR Code" corretamente
            body = {'text': f['texto'], 'model_id': 'eleven_multilingual_v2',
                    'voice_settings': {'stability': 0.5, 'similarity_boost': 0.8, 'style': 0.25, 'use_speaker_boost': True}}
            if prev: body['previous_text'] = prev
            if i < len(falas): body['next_text'] = falas[i]['texto']
            open(raw, 'wb').write(eleven(f'/text-to-speech/{urllib.parse.quote(vid)}?output_format=mp3_44100_128', body))
            prev = f['texto']
            eq = ''
        else:
            raw = os.path.join(OUT, f'_s{i}.wav')
            subprocess.run([piper, '-m', model, '-f', raw, '--length-scale', '1.02', '--sentence-silence', '0.25'],
                           input=f['fala'].encode('utf-8'), check=True, capture_output=True)
            eq = 'equalizer=f=180:t=q:w=1:g=2,equalizer=f=3500:t=q:w=1.2:g=2.5,'
        # limpa o começo/fim e deixa a voz mais encorpada e nítida
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', raw, '-af', CLEAN.format(eq=eq), dst], check=True)
        os.remove(raw)
        d = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', dst],
                                 capture_output=True, text=True).stdout)
        print(f's{i}.wav  {d:5.2f} s  {f["texto"][:60]}…')


if __name__ == '__main__':
    main()
