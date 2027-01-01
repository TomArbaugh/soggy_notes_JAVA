/**
 * Embed API: lets an allowed parent site (default meetthemusic.live and tomarbaugh.com) set the key, pattern,
 * mode and playback style of this app.
 *
 * 1) Live control from the parent page (iframe):
 *      iframe.contentWindow.postMessage(
 *        { type: 'ear-trainer:configure', key: 'D', pattern: 'arpeggio', mode: 2,
 *          playback: 'all-together', play: true },
 *        'https://ear-trainer.example.com');
 *
 * 2) Initial state through the iframe URL:
 *      ?key=D&pattern=arpeggio&mode=2&playback=all-together
 *
 *    To play several modes back to back, pass modes: [1, 4, 5] (or names) instead of mode.
 *
 *    { type: 'ear-trainer:stop' } stops the sound. Better than reloading the iframe, which would make the visitor allow sound again.
 *
 * 3) Replies to the parent: { type: 'ear-trainer:ready', canStop: true } once loaded, and
 *    { type: 'ear-trainer:done' } when a play request finishes. If the browser blocks sound, "Tap to hear it" is shown
 *    and the request plays from that tap.
 *
 * Intervals: pattern: 'interval', intervals: ['major-3', 'perfect-5'] (or 'Major 3rd'); playback
 *    'all-together' sounds both notes at once, otherwise root then upper note.
 *
 * Fields: key (C..B, # for sharps), pattern ('scale' | 'arpeggio' | 'interval'), mode (1-7 or a mode name),
 *         playback ('all-together' | 'sequence', arpeggio only), play (true = start playing;
 *         browsers only allow audio after the visitor has clicked inside the frame).
 *
 * Security: every message's origin and every URL-param load is checked against ALLOWED_ORIGINS.
 * Anything else is ignored. Set VITE_ALLOWED_PARENT_ORIGINS (comma separated) to change the list.
 */
import { CHROMATIC, MODE_NAMES } from '../constants/musicTheory';

export const ALLOWED_ORIGINS = (
  import.meta.env.VITE_ALLOWED_PARENT_ORIGINS || 'https://meetthemusic.live,https://www.meetthemusic.live,https://tomarbaugh.com,https://www.tomarbaugh.com'
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const isEmbedded = () => window.parent !== window;

export function isAllowedOrigin(origin) {
  return ALLOWED_ORIGINS.includes(origin);
}

// Origin of the embedding page: ancestorOrigins (Chrome/Safari), else the referrer (Firefox).
function parentOrigin() {
  try {
    const anc = window.location.ancestorOrigins;
    if (anc && anc.length) return anc[anc.length - 1];
    return document.referrer ? new URL(document.referrer).origin : null;
  } catch {
    return null;
  }
}

/** Validates and normalises an untrusted config object. Returns null if nothing usable. */
export function sanitizeConfig(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cfg = {};
  if (typeof raw.key === 'string') {
    const key = raw.key.trim().toUpperCase().replace('♯', '#');
    if (CHROMATIC.includes(key)) cfg.key = key;
  }
  if (raw.pattern === 'scale' || raw.pattern === 'arpeggio' || raw.pattern === 'interval') cfg.pattern = raw.pattern;
  if (raw.mode != null) {
    const n = Number(raw.mode);
    const byName = MODE_NAMES.findIndex((m) => m.toLowerCase() === String(raw.mode).toLowerCase());
    if (Number.isInteger(n) && n >= 1 && n <= 7) cfg.mode = n;
    else if (byName >= 0) cfg.mode = byName + 1;
  }
  const toMode = (m) => {
    const n = Number(m);
    const i = MODE_NAMES.findIndex((x) => x.toLowerCase() === String(m).toLowerCase());
    return Number.isInteger(n) && n >= 1 && n <= 7 ? n : i >= 0 ? i + 1 : null;
  };
  // modes may be an array, or a comma list in the URL ("1,4,5").
  const list = Array.isArray(raw.modes) ? raw.modes : typeof raw.modes === 'string' ? raw.modes.split(',') : null;
  if (list) {
    const modes = list.slice(0, 16).map(toMode).filter(Boolean);
    if (modes.length) cfg.modes = modes;
  }
  // Intervals: ids like "major-3", "perfect-5" or labels like "Major 3rd" (array or comma list).
  const ivList = Array.isArray(raw.intervals) ? raw.intervals : typeof raw.intervals === 'string' ? raw.intervals.split(',') : null;
  if (ivList) {
    const ids = ivList
      .slice(0, 16)
      .map((v) => {
        const m = /^\s*(major|minor|perfect)[\s-]*([2-7])/i.exec(String(v));
        return m ? `${m[1].toLowerCase()}-${m[2]}` : null;
      })
      .filter(Boolean);
    if (ids.length) cfg.intervals = ids;
  }
  if (raw.playback === 'all-together' || raw.playback === 'together') cfg.playback = 'together';
  else if (raw.playback === 'sequence') cfg.playback = 'sequence';
  cfg.play = raw.play === true || raw.play === 'true' || raw.play === '1';
  return Object.keys(cfg).length > 1 || cfg.play ? cfg : null;
}

/** Config from the URL, honoured only when embedded by an allowed site. */
export function readUrlConfig() {
  if (!isEmbedded() || !isAllowedOrigin(parentOrigin())) return null;
  return sanitizeConfig(Object.fromEntries(new URLSearchParams(window.location.search)));
}

/** Listens for configure messages from allowed parents. Returns an unsubscribe function. */
export function listenForConfig(onConfig, onStop) {
  const handler = (event) => {
    if (!isAllowedOrigin(event.origin) || event.source !== window.parent) return;
    if (event.data?.type === 'ear-trainer:stop') return onStop?.();
    if (!event.data || event.data.type !== 'ear-trainer:configure') return;
    const cfg = sanitizeConfig(event.data);
    if (cfg) onConfig(cfg);
  };
  window.addEventListener('message', handler);
  return () => window.removeEventListener('message', handler);
}

/** Tells allowed parent sites a message (delivered only if the parent's origin matches). */
export function notifyParent(message) {
  if (!isEmbedded()) return;
  ALLOWED_ORIGINS.forEach((o) => window.parent.postMessage(message, o));
}
