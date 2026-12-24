#!/usr/bin/env python3
"""Build the English voice-over: assets/VO/en/<key>.m4a, one clip per narrated key, made LOCALLY with the
open-source Kokoro-82M text-to-speech model (Apache-2.0). A build tool only: the game never needs it (the clips are
committed and load by relative path) and it needs no network once the model files are on disk.

The words come from locales/locales.json ("en"): the key's '<key>Say' variant when there is one (a respelling that
reads aloud well, e.g. "forty degrees" for "40°"), else the key's own text. The text on screen is never changed.

Setup (once, outside the game folder):
    uv venv --python 3.11 <venv>
    uv pip install --python <venv> "kokoro==0.9.4" soundfile numpy
    Model files from Hugging Face hexgrad/Kokoro-82M in one folder: config.json, kokoro-v1_0.pth, voices/af_heart.pt,
    voices/af_bella.pt
Run (macOS: AAC is encoded with /usr/bin/afconvert):
    <venv>/bin/python tools/build_vo.py --model-dir <model-dir>             # all clips
    <venv>/bin/python tools/build_vo.py --model-dir <model-dir> --only g4Hint2
    python3 tools/build_locales.py                                          # list them (with seconds) in locales/voice.js

The opening story's lines (CAST, WHO) have their own speakers: Pip (a bright, playful voice lifted a little in pitch),
Pip hushed for the whisper, and the gate system (a deep, level blend).
Each narrator clip: a blend of two Kokoro voices (VOICES: the stock voice alone sounds like every other TTS demo) at a
natural teaching pace (SPEED) -> a little warmth and a small, dry room so the voice sits in a space -> silence trimmed
-> loudness matched (speech about -18 dBFS RMS, peaks no higher than -1 dBFS) -> AAC-LC, mono, 24 kHz, 48 kbps.
Every word's start and end (s, in the trimmed clip) go to tools/vo_words.json; build_locales.py puts them in
locales/voice.js so the game can light the words on screen, and start the hint animations, as they are spoken.
"""
import argparse, json, os, pathlib, shutil, subprocess, sys, tempfile

os.environ.setdefault('HF_HUB_OFFLINE', '1')  # local files only: never reach for the network

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
LOCALES = ROOT / 'locales' / 'locales.json'
OUT = ROOT / 'assets' / 'VO' / 'en'
SR = 24000
VOICES = [('af_heart', 0.65), ('af_bella', 0.35)]   # one warm, clear narrator of our own: Kokoro's two best-graded voices, one accent
SPEED = 0.96
WORDS = ROOT / 'tools' / 'vo_words.json'
KEYS = (['s03Practice', 's04Demo']
        + ['g%d%s' % (n, part) for n in range(1, 9) for part in ('Question', 'Hint1', 'Hint2')]
        + ['fbWellDone', 'fbAmazing', 'fbGreatJob']
        + ['s20Voice']
        + ['introPipScan', 'introPipRock', 'introPipFound', 'introPipFoundMe', 'introPipWorld', 'introPipThanks', 'introGates',
           'introPipAim'])
# the opening story's speakers, each a voice of its own (the narrator above speaks every other key):
#   voices, speed, pitch (a factor: rendered slower, then played faster, so the length holds and the voice rises),
#   loudness (dBFS RMS of the speech) and how much of the top is softened (0 none .. 1 a lot)
CAST = {
    # Pip: a tiny drone, bright and quick (Kokoro's playful voice, lifted a tone and a half)
    'pip': dict(voices=[('am_puck', 1.0)], speed=1.04, pitch=1.09, rms=-18.0, soft=0.15),
    # the same voice hushed: slower, quieter, softer on top ("Crystal World.")
    'whisper': dict(voices=[('am_puck', 1.0)], speed=0.86, pitch=1.06, rms=-23.5, soft=0.6),
    # the gate system: deep, calm and level
    'gate': dict(voices=[('am_michael', 0.6), ('am_onyx', 0.4)], speed=0.92, pitch=0.95, rms=-18.0, soft=0.1),
}
WHO = {'introPipWorld': 'whisper', 'introGates': 'gate'}
WHO.update({k: 'pip' for k in KEYS if k.startswith('introPip') and k not in WHO})

TARGET_RMS_DB, PEAK_DB = -18.0, -1.0
LEAD, TAIL = 0.04, 0.10


def db(x):
    return 20 * np.log10(max(float(x), 1e-12))


def frame_rms(y, n):
    k = len(y) // n
    if k == 0:
        return np.array([np.sqrt(np.mean(y ** 2))]) if len(y) else np.zeros(1)
    return np.sqrt(np.mean(y[:k * n].reshape(k, n) ** 2, axis=1))


def trim(y, floor_db=-42.0):
    trim.cut = 0.0
    n = SR // 100
    e = frame_rms(y, n)
    on = np.nonzero(e > e.max() * 10 ** (floor_db / 20))[0]
    if not len(on):
        return y
    a = max(0, on[0] * n - int(LEAD * SR))
    b = min(len(y), (on[-1] + 1) * n + int(TAIL * SR))
    trim.cut = a / SR  # seconds removed from the front (word times move back by this)
    y = y[a:b].copy()
    fi, fo = int(0.005 * SR), int(0.03 * SR)
    y[:fi] *= np.linspace(0, 1, fi)
    y[-fo:] *= np.linspace(1, 0, fo)
    return y


def polish(y):
    """warmth (a gentle lift under 300 Hz), a softer top (TTS hiss and sibilance), and a small dry room: a few early
    reflections and a short tail far below the voice, so it does not sound pasted on"""
    from scipy.signal import lfilter
    def lowpass(x, fc):
        k = np.exp(-2 * np.pi * fc / SR)
        return lfilter([1 - k], [1, -k], x)
    y = y + 0.2 * lowpass(y, 300)
    y = y - 0.15 * (y - lowpass(y, 6500))
    ir = np.zeros(int(0.24 * SR))
    ir[0] = 1.0
    for d, g in ((0.011, 0.16), (0.019, 0.11), (0.029, 0.08), (0.043, 0.05)):
        ir[int(d * SR)] += g
    t = np.arange(len(ir))
    tail = np.random.default_rng(7).standard_normal(len(ir)) * np.exp(-t / (0.055 * SR)) * 0.018
    ir += np.where(t > int(0.03 * SR), tail, 0.0)
    return np.convolve(y, ir)[:len(y) + int(0.12 * SR)].astype(np.float32)


def active_rms(y):
    e = frame_rms(y, SR // 100)
    act = e[e > e.max() * 10 ** (-30 / 20)]
    return float(np.sqrt(np.mean(act ** 2))) if len(act) else 1e-9


def normalize(y, target=TARGET_RMS_DB):
    g = 10 ** ((target - db(active_rms(y))) / 20)
    g = min(g, 10 ** (PEAK_DB / 20) / max(np.abs(y).max(), 1e-9))
    return (y * g).astype(np.float32)


class Kokoro:
    def __init__(self, model_dir):
        import warnings
        warnings.filterwarnings('ignore')
        import torch
        from kokoro import KModel, KPipeline
        self.torch = torch
        self.dir = pathlib.Path(model_dir)
        model = KModel(repo_id='hexgrad/Kokoro-82M', config=str(self.dir / 'config.json'),
                       model=str(self.dir / 'kokoro-v1_0.pth')).to('cpu').eval()
        self.pipe = KPipeline(lang_code='a', repo_id='hexgrad/Kokoro-82M', model=model)

    def voice(self, blend=None):
        """a weighted blend of voice packs (default: the narrator, VOICES)"""
        blend = tuple(blend or VOICES)
        cache = self.__dict__.setdefault('_voices', {})
        if blend not in cache:
            mix = None
            for name, w in blend:
                path = self.dir / 'voices' / (name + '.pt')
                if not path.is_file():
                    sys.exit('missing voice file %s' % path)
                v = self.torch.load(str(path), weights_only=True) * w
                mix = v if mix is None else mix + v
            cache[blend] = mix
        return cache[blend]

    def say(self, text, blend=None, speed=SPEED):
        """the audio and every spoken word with its start and end (s)"""
        self.torch.manual_seed(0)  # the vocoder adds a little noise: seed it so every build is identical
        out, words, t0 = None, [], 0.0
        gap = np.zeros(int(0.12 * SR), np.float32)
        for r in self.pipe(text, voice=self.voice(blend), speed=speed, split_pattern=None):
            if r.audio is None:
                continue
            a = r.audio.numpy().astype(np.float32)
            for tk in (r.tokens or []):
                if tk.start_ts is not None and tk.end_ts is not None and any(ch.isalnum() for ch in tk.text):
                    words.append([tk.text, round(t0 + tk.start_ts, 3), round(t0 + tk.end_ts, 3)])
            out = a if out is None else np.concatenate([out, gap, a])
            t0 = len(out) / SR + len(gap) / SR
        if out is None:
            sys.exit('no audio for %r' % text)
        return out, words


def encode(y, wav, m4a):
    import soundfile as sf
    sf.write(str(wav), y, SR, subtype='PCM_16')
    subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac@%d' % SR, '-b', '48000', '-q', '127', '-c', '1',
                    str(wav), str(m4a)], check=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--model-dir', default=os.environ.get('KOKORO_MODEL_DIR'))
    ap.add_argument('--only', default='', help='comma-separated keys to build (default: all)')
    ap.add_argument('--dry-run', action='store_true')
    a = ap.parse_args()

    en = json.loads(LOCALES.read_text(encoding='utf-8'))['en']
    only = set(filter(None, a.only.split(',')))
    if only - set(KEYS):
        sys.exit('not a voiced key: %s' % ', '.join(sorted(only - set(KEYS))))
    jobs = []
    for key in KEYS:
        if key not in en:
            sys.exit('key %r is not in locales.json "en"' % key)
        if not only or key in only:
            jobs.append((key, en.get(key + 'Say', en[key])))
    if a.dry_run:
        for key, text in jobs:
            print('%-12s %s' % (key, text))
        return
    if not a.model_dir:
        sys.exit('give --model-dir (or KOKORO_MODEL_DIR)')
    if not shutil.which('afconvert'):
        sys.exit('afconvert (macOS) is needed to encode AAC')

    tts = Kokoro(a.model_dir)
    OUT.mkdir(parents=True, exist_ok=True)
    total = 0
    with tempfile.TemporaryDirectory() as tmp:
        timing = json.loads(WORDS.read_text(encoding='utf-8')) if WORDS.is_file() else {}
        for key, text in jobs:
            c = CAST.get(WHO.get(key, ''))
            if c:
                # rendered slower by the pitch factor, then resampled so it plays that much faster: same length, higher
                raw, words = tts.say(text, c['voices'], c['speed'] / c['pitch'])
                raw = np.interp(np.arange(0, len(raw) - 1, c['pitch']), np.arange(len(raw)), raw).astype(np.float32)
                words = [[w, a / c['pitch'], b / c['pitch']] for w, a, b in words]
                y = polish(raw)
                if c['soft']:
                    from scipy.signal import lfilter
                    k = np.exp(-2 * np.pi * 3800 / SR)
                    y = (y - c['soft'] * (y - lfilter([1 - k], [1, -k], y))).astype(np.float32)
                y = normalize(trim(y), c['rms'])
            else:
                raw, words = tts.say(text)
                y = normalize(trim(polish(raw)))
            timing[key] = [[w, round(max(0.0, a - trim.cut), 3), round(max(0.0, b - trim.cut), 3)] for w, a, b in words]
            m4a = OUT / (key + '.m4a')
            encode(y, pathlib.Path(tmp) / (key + '.wav'), m4a)
            total += m4a.stat().st_size
            print('%-12s %5.2f s  %5.1f KB  %s' % (key, len(y) / SR, m4a.stat().st_size / 1024, text), flush=True)
        WORDS.write_text(json.dumps(timing, ensure_ascii=False, indent=0, sort_keys=True) + '\n', encoding='utf-8')
    print('%d clips, %.2f MB -> %s; word timings -> %s' % (len(jobs), total / 1048576, OUT.relative_to(ROOT), WORDS.relative_to(ROOT)))
    print('next: python3 tools/build_locales.py')


if __name__ == '__main__':
    main()
