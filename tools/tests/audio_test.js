import { SFX, SFX_NAMES, makeNoise, Reaper } from '../../js/audio/sfx.js';
import { Music, MUSIC_MODES } from '../../js/audio/music.js';
import { Ambience, SCENE_IDS } from '../../js/audio/ambience.js';
import { audio, audioDebug } from '../../js/audio/audio.js';

const $ = (id) => document.getElementById(id);
const log = (s) => { $('log').textContent += s + '\n'; };
const btn = (parent, label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; $(parent).appendChild(b); return b; };

// ------------------------------------------------ manual audition
let duckOn = false, vduckOn = false;
$('start').onclick = () => { audio.init(); audio.setScene('ridge'); audio.music('title'); };
$('mute').onclick = () => audio.setMuted(!audio.muted);
$('duck').onclick = () => audio.duck(duckOn = !duckOn);
$('vduck').onclick = () => audio.duckVoice(vduckOn = !vduckOn);
for (const n of SFX_NAMES) if (n !== 'seal' && n !== 'opening') btn('sfx', n, () => audio.sfx(n, n === 'heavy' ? { seconds: 2.5, weight: 0.8 } : {}));
for (let i = 0; i < 8; i++) btn('seals', 'seal ' + i, () => audio.sfx('seal', { index: i }));
for (let i = 0; i < 8; i++) btn('seals', 'opening ' + i, () => { audio.sfx('heavy', { seconds: 2.4, weight: 0.7 }); audio.sfx('opening', { index: i }); });
for (const id of SCENE_IDS) btn('scenes', id, () => audio.setScene(id));
for (const m of MUSIC_MODES) btn('modes', m, () => audio.music(m));

let last = performance.now();
function tick(t) { const dt = Math.min(0.05, (t - last) / 1000); last = t; audio.update(dt, { speed: 0 }); requestAnimationFrame(tick); }
requestAnimationFrame(tick);

// ------------------------------------------------ automated checks (called by audio_test.py)
function analyse(buf) {
  let peak = 0, nan = false, lastLoud = 0, sum = 0, n = 0;
  const thr = Math.pow(10, -60 / 20);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      const v = d[i];
      if (!Number.isFinite(v)) { nan = true; continue; }
      const a = Math.abs(v);
      if (a > peak) peak = a;
      if (a > thr && i > lastLoud) lastLoud = i;
      sum += v * v; n++;
    }
  }
  const db = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
  return { peakDb: +db(peak).toFixed(1), rmsDb: +db(Math.sqrt(sum / Math.max(1, n))).toFixed(1), audible: +(lastLoud / buf.sampleRate).toFixed(2), nan };
}

async function offline(seconds, build) {
  const sr = 44100;
  const oc = new OfflineAudioContext(2, Math.ceil(sr * seconds), sr);
  const noise = makeNoise(oc);
  build(oc, noise);
  return analyse(await oc.startRendering());
}

const CASES = [];
for (const n of SFX_NAMES) {
  if (n === 'seal' || n === 'opening') for (let i = 0; i < 8; i++) CASES.push([n, { index: i }]);
  else if (n === 'crack') { CASES.push([n, { size: 0.2, pan: -0.6 }]); CASES.push([n, { size: 1, pan: 0.4 }]); }
  else if (n === 'heavy') CASES.push([n, { seconds: 2.5, weight: 1 }]);
  else CASES.push([n, {}]);
}

async function offlineSfx() {
  const out = [];
  for (const [name, opts] of CASES) {
    const len = name === 'heavy' ? 4 : name === 'finale' ? 7 : 5;
    const r = await offline(len, (oc, noise) => {
      const S = new Reaper(999).open(oc, noise, oc.destination, 0.01);
      SFX[name](S, opts);
    });
    out.push({ name: name + (opts.index != null ? ' ' + opts.index : opts.size != null ? ' size ' + opts.size : ''), ...r });
  }
  return out;
}

async function offlineMusic() {
  const out = [];
  for (const mode of MUSIC_MODES) {
    const r = await offline(9, (oc, noise) => { const m = new Music(oc, oc.destination, noise); m.setMode(mode, 0); m.schedule(8.5); });
    out.push({ name: 'music ' + mode, ...r });
  }
  return out;
}

async function offlineScenes() {
  const out = [];
  for (const id of SCENE_IDS) {
    const r = await offline(7, (oc, noise) => { const a = new Ambience(oc, oc.destination, noise); a.setScene(id, 0.5, 0); a.schedule(6.8); });
    out.push({ name: 'scene ' + id, ...r });
  }
  return out;
}

const frames = (sec) => new Promise((res) => {
  const t0 = performance.now(); let prev = t0;
  const f = (t) => { const dt = Math.min(0.05, (t - prev) / 1000); prev = t; audio.update(dt, { speed: 4.4, footsteps: true }); if (t - t0 < sec * 1000) requestAnimationFrame(f); else res(); };
  requestAnimationFrame(f);
});

async function live() {
  const steps = [];
  // calls before init must be harmless no-ops
  audio.sfx('throw'); audio.setScene('c2'); audio.music('run'); audio.duck(true); audio.duckVoice(true); audio.update(0.016, {}); audio.suspend(); audio.resume();
  steps.push({ preInitReady: audio.ready });
  audio.duck(false); audio.duckVoice(false);
  audio.init(); audio.init(); // idempotent
  await frames(0.3);
  steps.push({ afterInit: audioDebug() });
  // every one-shot, overlapping, while scenes and music modes change
  let k = 0;
  for (const [name, opts] of CASES) {
    audio.sfx(name, opts);
    if (k % 6 === 0) audio.setScene(SCENE_IDS[(k / 6) % SCENE_IDS.length], 0.4);
    if (k % 9 === 0) audio.music(MUSIC_MODES[(k / 9) % MUSIC_MODES.length]);
    if (k % 7 === 0) audio.duck(k % 14 === 0);
    if (k % 5 === 0) audio.duckVoice(k % 10 === 0);
    k++;
    await frames(0.12);
  }
  steps.push({ peakVoices: audioDebug() });
  audio.sfx('nonexistent');
  audio.setMuted(true); await frames(0.2); audio.setMuted(false);
  audio.suspend(); await frames(0.3); steps.push({ suspended: audioDebug().state });
  audio.resume(); await frames(0.3); steps.push({ resumed: audioDebug().state });
  // rapid place changes must not pile up layers
  for (let i = 0; i < 20; i++) { audio.setScene(SCENE_IDS[i % SCENE_IDS.length], 0.2); await frames(0.05); }
  audio.music('run');
  await frames(7);
  steps.push({ settled: audioDebug() });
  return steps;
}

window.audioTest = {
  async runAll() {
    const sfx = await offlineSfx();
    const musicR = await offlineMusic();
    const scenes = await offlineScenes();
    const liveR = await live();
    return { sfx, music: musicR, scenes, live: liveR };
  },
};
window.audioTestReady = true;
