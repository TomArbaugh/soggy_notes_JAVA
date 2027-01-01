/*
 * Name: Tom Arbaugh
 * Date: 4/14/2026
 * Assignment: Final Project
 * Notes: Ear Trainer
 */
// Resolves public URL for each chromatic note sample file.
import { getAudioUrl } from '../constants/musicTheory';

// Web Audio plays every note of a chord from one clock, so they start on the same sample.
// (Separate <audio> elements each start whenever the browser gets to them.)
let context = null;
// Maps note name -> Promise of { buffer, offset }; reused for every play.
const bufferCache = {};
// Stops the sound in progress and settles its promise; null when silent.
let stopActive = null;
// Samples last about 1.5s. Playback still unfinished after this long has stalled.
const PLAYBACK_TIMEOUT_MS = 5000;
// Identifies the most recent playback so an interrupted sequence knows to give up.
let currentPlayback = 0;

function getContext() {
  if (!context) {
    // Keep playing when an iPhone's silent switch is on, as <audio> elements do.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    context = new (window.AudioContext || window.webkitAudioContext)();
  }
  return context;
}

// Drop a stalled context so the next click starts with a fresh one.
function discardContext() {
  const old = context;
  context = null;
  old?.close().catch(() => {});
}

// The recordings have 9-46ms of lead-in before the note sounds, which makes chord notes
// audibly stagger. Returns the seconds to skip so every note begins at its attack.
function findAttack(buffer) {
  const data = buffer.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  const attack = data.findIndex((v) => Math.abs(v) > peak * 0.1);
  return Math.max(0, attack / buffer.sampleRate - 0.003); // keep 3ms so the attack is not cut
}

async function fetchBuffer(noteName) {
  const url = getAudioUrl(noteName);
  if (!url) throw new Error(`No audio URL for note: ${noteName}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${noteName}: ${res.status}`);
  const buffer = await getContext().decodeAudioData(await res.arrayBuffer());
  return { buffer, offset: findAttack(buffer) };
}

function loadBuffer(noteName) {
  if (!bufferCache[noteName]) {
    bufferCache[noteName] = fetchBuffer(noteName).catch((err) => {
      delete bufferCache[noteName]; // allow a retry on the next play
      throw err;
    });
  }
  return bufferCache[noteName];
}

/** Preload every given note so playback is instant. */
export function preloadAll(notes) {
  notes.forEach((note) => {
    loadBuffer(note).catch((err) => console.error('Preload error:', err));
  });
}

/**
 * Start all notes at the same instant. The promise always settles: when the last note ends,
 * when playback is stopped, or with an error if nothing could play or playback stalled.
 */
function playNotes(noteNames) {
  stopCurrent();
  const ctx = getContext();
  // Must be called directly from the click: browsers keep audio suspended until then.
  const ready = ctx.state === 'running' ? Promise.resolve() : ctx.resume();

  return new Promise((resolve, reject) => {
    const sources = [];
    let done = false;
    let timer = null;

    const finish = (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (stopActive === stop) stopActive = null;
      sources.forEach((source) => {
        source.onended = null;
        source.stop();
        source.disconnect();
      });
      if (err) reject(err);
      else resolve();
    };
    const stop = () => finish();
    stopActive = stop;

    timer = setTimeout(() => {
      discardContext();
      finish(new Error(`Playback of ${noteNames.join(', ')} stalled`));
    }, PLAYBACK_TIMEOUT_MS);

    const start = async () => {
      const loads = await Promise.allSettled([...new Set(noteNames)].map(loadBuffer));
      await ready;
      if (done) return; // stopped or timed out while loading
      loads.filter((l) => l.status === 'rejected').forEach((l) => console.error('Note error:', l.reason));
      const samples = loads.filter((l) => l.status === 'fulfilled').map((l) => l.value);
      if (!samples.length) throw new Error('No playable notes');

      // Samples are recorded at full volume, so share the level between notes to avoid distortion.
      const mix = ctx.createGain();
      mix.gain.value = 1 / samples.length;
      mix.connect(ctx.destination);

      let remaining = samples.length;
      const when = ctx.currentTime + 0.02; // slightly ahead so no note misses the start
      samples.forEach(({ buffer, offset }) => {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(mix);
        source.onended = () => {
          remaining -= 1;
          if (remaining === 0) finish();
        };
        source.start(when, offset);
        sources.push(source);
      });
    };
    start().catch(finish);
  });
}

/** Let the browser play sound. Call it straight from a click inside this page. */
export function unlockAudio() {
  return getContext().resume();
}

/** Whether sound can play now. Embedded in another site, Safari and DuckDuckGo refuse until the visitor has clicked inside this page. */
export async function canPlay() {
  const ctx = getContext();
  if (ctx.state === 'running') return true;
  ctx.resume().catch(() => {});
  for (let waited = 0; waited < 400 && ctx.state !== 'running'; waited += 50) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return ctx.state === 'running';
}

/** Stop whatever is currently playing. */
export function stopCurrent() {
  stopActive?.();
}

/** Stop anything playing and claim playback. Returns a token for isCurrentPlayback. */
export function beginPlayback() {
  stopCurrent();
  currentPlayback += 1;
  return currentPlayback;
}

/** False once a later beginPlayback has taken over. */
export function isCurrentPlayback(token) {
  return token === currentPlayback;
}

/** Play a single note, stopping anything already playing. Resolves when it ends or is stopped. */
export function playNote(noteName) {
  return playNotes([noteName]);
}

/** Play several notes as a chord. Duplicates play once; a note that fails to load is skipped. */
export function playChord(noteNames) {
  return playNotes(noteNames);
}
