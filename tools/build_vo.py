#!/usr/bin/env python3
"""Build the English voice-over: assets/VO/en/<key>.m4a, one clip per spoken text key, made LOCALLY with the
open-source Kokoro-82M text-to-speech model. A build tool only: the game never needs it (the clips are committed
and load by relative path), and it needs no network once the model files are on disk.

Which lines: every key that reaches the narrator (Narrator.say in js/game/game.js), in ten voices (VOICES)
    NARRATOR    (warm guide)          voIntro, voPractice, voKeyboardPractice, voDemo, voPracticeDone,
                                      run2 .. run8 (the run instruction before each gate), finaleTitle
    HERO        (the explorer)        heroHello, heroHit, heroOpen1-4, heroFall1-2, heroRetry1-2, heroVault, heroGem
    GOD1 .. GOD8 (one per gate)       godNHi (greeting), qN (the gate question), godNYes (praise),
                                      godNNo1 / godNNo2 (gentle wrong-answer lines), with a light stone-hall echo
The words come from locales/locales.json ("en"), the same key as the text. SPOKEN below only respells a line
for the voice when its written form is not speakable (e.g. "x = ∠DAC"); it never changes the text on screen.

Setup (once, outside the game folder; nothing system-wide):
    uv venv --python 3.11 <venv>                         # Python 3.10 - 3.12
    uv pip install --python <venv> "kokoro==0.9.4" soundfile numpy
        (brings torch, misaki[en] with spaCy en_core_web_sm, and a bundled espeak-ng for unknown words)
    Model files from Hugging Face hexgrad/Kokoro-82M (Apache-2.0) in one folder <model-dir>:
        config.json, kokoro-v1_0.pth, voices/<voice>.pt   (the voices named in VOICES below)
Run (macOS: AAC is encoded with /usr/bin/afconvert):
    <venv>/bin/python tools/build_vo.py --model-dir <model-dir>          # all clips
    <venv>/bin/python tools/build_vo.py --model-dir <model-dir> --only q6,run7 --keep-wav /tmp/vo
    python3 tools/build_locales.py                                         # list them (with seconds) in locales/voice.js
After editing a spoken line in locales.json, rebuild its clip and rerun build_locales.py.

Each clip: Kokoro at 24 kHz, a little slower than normal for children (SPEED) -> silence trimmed -> loudness
matched across clips (speech level about -18 dBFS RMS, peaks no higher than -1 dBFS) -> AAC-LC, mono,
24 kHz, 48 kbps in .m4a (decodes in every browser, Safari included).
"""
import argparse, json, os, pathlib, shutil, subprocess, sys, tempfile

os.environ.setdefault('HF_HUB_OFFLINE', '1')  # local files only: never reach for the network

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
LOCALES = ROOT / 'locales' / 'locales.json'
OUT = ROOT / 'assets' / 'VO' / 'en'
SR = 24000

# chosen by trying af_heart / af_bella / bf_emma and am_onyx / bm_george / am_fenrir / am_michael: all were
# transcribed back correctly by a speech recogniser; af_heart is the warmest, am_onyx the deepest and calmest
VOICES = {
    'narrator': 'af_heart',    # warm, clear American female (Kokoro's best-graded voice)
    'hero': 'am_michael',      # the explorer: warm, confident American male (about 120 Hz), upbeat
    # the eight gods, one voice each to fit the art (js/world/gate.js THEME); every line transcribed back correctly
    # by a local speech recogniser (faster-whisper small.en). hm_ / hf_ packs speak English through the 'a' pipeline
    'god1': 'bm_george',       # the Serpent King: smooth British male, a semitone down
    'god2': 'am_santa',        # the Sun King: warm, jolly
    'god3': 'bf_emma',         # the Moon Queen: cool, clear British female
    'god4': 'am_fenrir',       # the Lion Guardian: strong male, three semitones down (a bigger chest)
    'god5': 'hm_omega',        # the Stone Giant: slow and deep, four semitones down
    'god6': 'am_puck',         # the Eagle Guardian: crisp, quick, a semitone up (sharper)
    'god7': 'hf_beta',         # the River Queen: soft, flowing female
    'god8': 'am_onyx',         # the Tiger King: the deepest (about 90 Hz), calm
}
SPEED = {'narrator': 0.9, 'hero': 1.0,  # about 3 words / 4 syllables a second: clear for children
         'god1': 0.95, 'god2': 0.95, 'god3': 0.95, 'god4': 0.95, 'god5': 0.92, 'god6': 1.0, 'god7': 0.95, 'god8': 0.95}
PITCH = {'god1': -1, 'god4': -3, 'god5': -4, 'god6': 1}  # semitones (same length: rendered faster, then resampled slower)
GROUPS = {
    'narrator': ['voIntro', 'voPractice', 'voKeyboardPractice', 'voDemo', 'voPracticeDone',
                 'run2', 'run7', 'run8', 'finaleTitle'],
    'hero': ['heroHello', 'heroHit', 'heroOpen1', 'heroOpen2', 'heroOpen3', 'heroOpen4',
             'heroFall1', 'heroFall2', 'heroRetry1', 'heroRetry2', 'heroVault', 'heroGem'],
    # each god: the greeting (first arrival), the gate question, the praise, two gentle wrong-answer lines
    **{'god%d' % n: ['god%dHi' % n, 'q%d' % n, 'god%dYes' % n, 'god%dNo1' % n, 'god%dNo2' % n] for n in range(1, 9)},
}
# the paused UI tour (js/ui/tour.js): one narrator line per part of the screen it lights
GROUPS['narrator'] += ['tourQuestion', 'tourBoard', 'tourAnswers', 'tourReplay', 'tourPause']
# one-off descriptions (js/ui/tour.js): a new kind of answer option, a new kind of obstacle
GROUPS['narrator'] += ['optAngles', 'optWords', 'optNumbers', 'obsHanging', 'obsSlider', 'obsShutter', 'obsArms']
# how a line is said when its written form does not read aloud well (screen text is unchanged):
#   key: (the English it respells, as in locales.json, what the voice says). The build stops if the English changed.
SPOKEN = {
    'q6': ('Find x = ∠DAC.', 'Find x equals angle DAC.'),   # DAC read as the letters D, A, C
    'q7': ('Find the hypotenuse x.', 'Find the hypotenuse, x.'),   # a breath before x (else heard as 'eggs')
}

TARGET_RMS_DB = -18.0   # active-speech RMS, dBFS
PEAK_DB = -1.0          # peak ceiling, dBFS
LEAD, TAIL = 0.04, 0.10 # silence kept before / after the speech, s


def db(x):
    return 20 * np.log10(max(float(x), 1e-12))


def frame_rms(y, n):
    k = len(y) // n
    if k == 0:
        return np.array([np.sqrt(np.mean(y ** 2))]) if len(y) else np.zeros(1)
    return np.sqrt(np.mean(y[:k * n].reshape(k, n) ** 2, axis=1))


def trim(y, floor_db=-42.0):
    """cut silence before and after the speech (10 ms frames quieter than floor_db below the loudest)"""
    n = SR // 100
    e = frame_rms(y, n)
    on = np.nonzero(e > e.max() * 10 ** (floor_db / 20))[0]
    if not len(on):
        return y
    a = max(0, on[0] * n - int(LEAD * SR))
    b = min(len(y), (on[-1] + 1) * n + int(TAIL * SR))
    y = y[a:b].copy()
    fi, fo = int(0.005 * SR), int(0.03 * SR)
    y[:fi] *= np.linspace(0, 1, fi)
    y[-fo:] *= np.linspace(1, 0, fo)
    return y


def active_rms(y):
    """RMS of the speech itself: 10 ms frames within 30 dB of the loudest frame"""
    e = frame_rms(y, SR // 100)
    act = e[e > e.max() * 10 ** (-30 / 20)]
    return float(np.sqrt(np.mean(act ** 2))) if len(act) else 1e-9


def normalize(y):
    g = 10 ** ((TARGET_RMS_DB - db(active_rms(y))) / 20)
    g = min(g, 10 ** (PEAK_DB / 20) / max(np.abs(y).max(), 1e-9))  # never above the peak ceiling
    return (y * g).astype(np.float32)


def fft_convolve(a, b):
    n = len(a) + len(b) - 1
    m = 1 << (n - 1).bit_length()
    return np.fft.irfft(np.fft.rfft(a, m) * np.fft.rfft(b, m), m)[:n]


def stone_hall(y, rt60=1.1, wet_db=-14.0, predelay=0.03, seed=7):
    """a light, dark echo of a stone temple hall (seeded: the same every build)"""
    rng = np.random.default_rng(seed)
    t = np.arange(int(SR * rt60)) / SR
    ir = rng.standard_normal(len(t)) * 10 ** (-3 * t / rt60)            # -60 dB at rt60
    f = np.fft.rfftfreq(len(ir), 1 / SR)
    ir = np.fft.irfft(np.fft.rfft(ir) / np.sqrt(1 + (f / 3200.0) ** 4), len(ir))  # darker stone
    ir /= np.sqrt(np.sum(ir ** 2))                                        # unit energy
    wet = fft_convolve(y, ir) * 10 ** (wet_db / 20)
    out = np.zeros(int(predelay * SR) + len(wet))
    out[:len(y)] += y
    out[int(predelay * SR):] += wet
    return out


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
        self.pipes = {c: KPipeline(lang_code=c, repo_id='hexgrad/Kokoro-82M', model=model) for c in 'ab'}

    def say(self, text, voice, speed=1.0):
        """one line -> float32 mono at 24 kHz (a, b = American / British English from the voice's prefix)"""
        path = self.dir / 'voices' / (voice + '.pt')
        if not path.is_file():
            sys.exit('missing voice file %s' % path)
        self.torch.manual_seed(0)  # the vocoder adds a little noise: seed it so every build is identical
        pipe = self.pipes.get(voice[0], self.pipes['a'])  # other packs (hm_, hf_) speak English through 'a'
        parts = [r.audio.numpy() for r in pipe(text, voice=str(path), speed=speed, split_pattern=None)
                 if r.audio is not None]
        if not parts:
            sys.exit('no audio for %r' % text)
        gap = np.zeros(int(0.12 * SR), np.float32)
        out = parts[0]
        for p in parts[1:]:
            out = np.concatenate([out, gap, p])
        return out.astype(np.float32)


def render(tts, key, text, group):
    p = PITCH.get(group, 0)
    r = 2 ** (-p / 12.0)                      # a pitch shift that keeps the length: speak faster by r, play slower by r
    y = tts.say(text, VOICES[group], SPEED[group] * r)
    if p:
        y = np.interp(np.arange(0, len(y) - 1, 1 / r), np.arange(len(y)), y).astype(np.float32)
    y = y - y.mean()
    y = trim(y)
    if group.startswith('god'):               # the gods speak in a stone hall
        y = trim(stone_hall(y), floor_db=-40.0)
    return normalize(y)


def encode(y, wav, m4a):
    import soundfile as sf
    sf.write(str(wav), y, SR, subtype='PCM_16')
    subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac@%d' % SR, '-b', '48000', '-q', '127', '-c', '1',
                    str(wav), str(m4a)], check=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--model-dir', default=os.environ.get('KOKORO_MODEL_DIR'),
                    help='folder with config.json, kokoro-v1_0.pth and voices/ (or set KOKORO_MODEL_DIR)')
    ap.add_argument('--only', default='', help='comma-separated keys to build (default: all)')
    ap.add_argument('--keep-wav', default='', help='also keep the processed WAVs in this folder')
    ap.add_argument('--dry-run', action='store_true', help='list the lines and voices, build nothing')
    a = ap.parse_args()

    en = json.loads(LOCALES.read_text(encoding='utf-8'))['en']
    only = set(filter(None, a.only.split(',')))
    jobs = []
    for group, keys in GROUPS.items():
        for key in keys:
            if key not in en:
                sys.exit('key %r is not in locales.json "en"' % key)
            text = en[key]
            if key in SPOKEN:
                if SPOKEN[key][0] != text:
                    sys.exit('%s changed in locales.json (%r): update its respelling in SPOKEN' % (key, text))
                text = SPOKEN[key][1]
            if not only or key in only:
                jobs.append((key, group, text))
    if only - {k for k, _, _ in jobs}:
        sys.exit('not a voiced key: %s' % ', '.join(sorted(only - {k for k, _, _ in jobs})))
    if a.dry_run:
        for key, group, text in jobs:
            print('%-20s %-10s %-9s %s' % (key, group, VOICES[group], text))
        return
    if not a.model_dir:
        sys.exit('give --model-dir (or KOKORO_MODEL_DIR): the folder with config.json, kokoro-v1_0.pth, voices/')
    if not shutil.which('afconvert'):
        sys.exit('afconvert (macOS) is needed to encode AAC')

    tts = Kokoro(a.model_dir)
    OUT.mkdir(parents=True, exist_ok=True)
    keep = pathlib.Path(a.keep_wav) if a.keep_wav else None
    if keep:
        keep.mkdir(parents=True, exist_ok=True)
    total = 0
    print('%-20s %-9s %6s %6s %7s %7s %6s' % ('key', 'voice', 'sec', 'w/s', 'peak', 'rms', 'KB'))
    with tempfile.TemporaryDirectory() as tmp:
        for key, group, text in jobs:
            y = render(tts, key, text, group)
            wav = (keep or pathlib.Path(tmp)) / (key + '.wav')
            m4a = OUT / (key + '.m4a')
            encode(y, wav, m4a)
            sec = len(y) / SR
            words = len(en[key].split())
            size = m4a.stat().st_size
            total += size
            print('%-20s %-9s %6.2f %6.2f %7.1f %7.1f %6.1f' % (key, VOICES[group], sec, words / sec,
                                                               db(np.abs(y).max()), db(active_rms(y)), size / 1024))
    print('%d clips, %.2f MB -> %s' % (len(jobs), total / 1048576, OUT.relative_to(ROOT)))
    voiced = {k for keys in GROUPS.values() for k in keys}
    stale = sorted(f.name for f in OUT.glob('*.m4a') if f.stem not in voiced)
    if stale:
        print('not voiced any more (delete them?): ' + ', '.join(stale))
    print('next: python3 tools/build_locales.py')


if __name__ == '__main__':
    main()
