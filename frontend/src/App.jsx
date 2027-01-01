/*
 * Name: Tom Arbaugh
 * Date: 4/14/2026
 * Assignment: Final Project
 * Notes: Ear Trainer
 */
// useState holds local UI tab state not worth serializing in Redux.
import React, { useState, useEffect, useCallback, useRef } from 'react';
// Typed hooks connect React components to the Redux store without prop drilling.
import { useSelector, useDispatch } from 'react-redux';
// Thunks and tab actions for scales and arpeggios feature area.
import {
  loadScalesForKey,
  setActiveTab,
  setArpeggioSubTab,
  setArpeggioPlayback,
  playListeningMode,
  playArpeggioListeningMode,
} from './store/scaleSlice';
// Origin-restricted API so tomarbaugh.com can set key / mode / playback.
import { readUrlConfig, listenForConfig, notifyParent } from './services/embedApi';
// Thunks and tab actions for harmonies feature area.
import { loadHarmoniesForKey, setHarmonySubTab, playListeningInterval } from './store/harmonySlice';
// Warm browser audio cache for all chromatic samples on first paint.
import { preloadAll, beginPlayback, canPlay, unlockAudio } from './services/audioService';
// Shared list of root key labels for key picker and preload.
import { CHROMATIC } from './constants/musicTheory';
// Visual one-octave keyboard highlights active and in-scale notes.
import Piano from './components/Piano';
// Scale mode listening grid (Ionian through Locrian).
import ListeningTab from './components/ListeningTab';
// Scale mode guessing UI.
import GuessingTab from './components/GuessingTab';
// Arpeggio listening grid per mode.
import ArpeggioListeningTab from './components/ArpeggioListeningTab';
// Arpeggio guessing UI.
import ArpeggioGuessingTab from './components/ArpeggioGuessingTab';
// Harmony interval listening grid.
import HarmonyListeningTab from './components/HarmonyListeningTab';
// Harmony interval guessing UI.
import HarmonyGuessingTab from './components/HarmonyGuessingTab';
import GuideTonePanel from './components/GuideTonePanel';
import { resetGuessScoreOnServer } from './store/guessStatsSlice';
// Global layout and chrome styles for this shell component.
import './App.css';

// Root application component rendered once inside Redux Provider.
export default function App() {
  // dispatch is stable reference used to fire thunks and synchronous actions.
  const dispatch = useDispatch();
  // mainTab tracks which primary feature (harmonies, scales, arpeggios) is visible.
  const [mainTab, setMainTab] = useState('harmonies');

  // Currently selected tonic from Redux for key picker highlighting and API loads.
  const selectedKey = useSelector((s) => s.scale.selectedKey);
  // Scales sub-route: listening vs guessing within Scales main tab.
  const scaleActiveTab = useSelector((s) => s.scale.activeTab);
  // Arpeggios sub-route: listening vs guessing within Arpeggios main tab.
  const arpeggioSubTab = useSelector((s) => s.scale.arpeggioSubTab);
  // True while GET /api/scales is in flight for the selected key.
  const scalesLoading = useSelector((s) => s.scale.scalesLoading);
  // Harmonies sub-route: listening vs guessing within Harmonies main tab.
  const harmonySubTab = useSelector((s) => s.harmony.activeSubTab);
  // True while GET /api/harmonies is in flight for the selected key.
  const intervalsLoading = useSelector((s) => s.harmony.intervalsLoading);
  // Cumulative correct guesses from Java-backed session for HUD display.
  const guessWins = useSelector((s) => s.guessStats.wins);
  // Total guess attempts recorded server-side for HUD denominator.
  const guessTotal = useSelector((s) => s.guessStats.guesses);

  // Combined loading flag disables key buttons while either backend fetch runs.
  const loading = scalesLoading || intervalsLoading;

  // On mount: preload audio and load default key C for both scales and harmonies.
  // Applies a validated embed config: key, pattern tab, playback style, and optional play.
  // The embed request that waits for a tap, because the browser blocks sound until the visitor clicks inside this page.
  const [waiting, setWaiting] = useState(null);
  // Counts embed requests, so one that was stopped or replaced while it loaded does not play afterwards.
  const latest = useRef(0);

  const applyConfig = useCallback(
    async (cfg) => {
      latest.current += 1;
      const mine = latest.current;
      setWaiting(null);
      if (cfg.playback) dispatch(setArpeggioPlayback(cfg.playback));
      if (cfg.key) {
        await Promise.all([
          dispatch(loadHarmoniesForKey(cfg.key)),
          dispatch(loadScalesForKey(cfg.key)),
        ]);
      }
      if (cfg.pattern === 'interval') {
        setMainTab('harmonies');
        dispatch(setHarmonySubTab('listening'));
      } else if (cfg.pattern) {
        setMainTab(cfg.pattern === 'arpeggio' ? 'arpeggios' : 'scales');
        dispatch(cfg.pattern === 'arpeggio' ? setArpeggioSubTab('listening') : setActiveTab('listening'));
      }
      if (cfg.play && cfg.pattern) {
        const allowed = await canPlay();
        if (mine !== latest.current) return;
        if (!allowed) {
          setWaiting(cfg);
          return;
        }
      }
      if (cfg.play && cfg.pattern === 'interval') {
        for (const id of cfg.intervals || []) {
          const finished = await dispatch(playListeningInterval(id, cfg.playback === 'together'));
          if (finished === false) return; // interrupted by other playback
        }
        notifyParent({ type: 'ear-trainer:done' });
      } else if (cfg.play && cfg.pattern) {
        const play = cfg.pattern === 'arpeggio' ? playArpeggioListeningMode : playListeningMode;
        // One mode, or several played back to back (each awaits the previous).
        for (const m of cfg.modes || (cfg.mode ? [cfg.mode] : [])) {
          const finished = await dispatch(play(m));
          if (finished === false) return; // interrupted by other playback
        }
        notifyParent({ type: 'ear-trainer:done' });
      }
    },
    [dispatch]
  );

  useEffect(() => {
    preloadAll(CHROMATIC);
    const initial = readUrlConfig(); // null unless embedded by an allowed site
    if (!initial?.key) {
      dispatch(loadScalesForKey('C'));
      dispatch(loadHarmoniesForKey('C'));
    }
    if (initial) applyConfig(initial);
    const stop = listenForConfig(applyConfig, () => {
      latest.current += 1;
      setWaiting(null);
      beginPlayback(); // stops the sound, and ends a sequence that is under way
    });
    notifyParent({ type: 'ear-trainer:ready', canStop: true });
    return stop;
  }, [dispatch, applyConfig]);

  // When user picks a new tonic, refresh both backend datasets for that key.
  const handleKeyChange = (key) => {
    dispatch(loadScalesForKey(key));
    dispatch(loadHarmoniesForKey(key));
  };

  return (
    <div className="app">
      {waiting && (
        <button
          type="button"
          className="tap-to-hear"
          autoFocus
          onClick={() => {
            const cfg = waiting;
            unlockAudio().catch(() => {}).then(() => applyConfig(cfg));
          }}
        >
          <span>▶ Tap to hear it</span>
        </button>
      )}
      <div className="app-body">
      <div className="top-bar">
      <aside className="guess-stats-hud" aria-live="polite">
        <span className="guess-stats-label">Wins</span>
        <span className="guess-stats-value">{guessWins}</span>
        <span className="guess-stats-sep">/</span>
        <span className="guess-stats-label">Guesses</span>
        <span className="guess-stats-value">{guessTotal}</span>
        <button
          type="button"
          className="guess-reset-btn"
          onClick={() => dispatch(resetGuessScoreOnServer())}
        >
          Reset score
        </button>
      </aside>
      <a className="back-link" href="https://tomarbaugh.com" target="_top">
        Back to TomArbaugh.com
      </a>
      </div>
      <header className="app-header">
        <h1>Soggy Notes</h1>
      </header>

      <section className="key-picker">
        <span className="key-picker-label">Key of</span>
        <div className="key-buttons">
          {CHROMATIC.map((k) => (
            <button
              key={k}
              className={`key-btn ${selectedKey === k ? 'selected' : ''}`}
              onClick={() => handleKeyChange(k)}
              disabled={loading}
            >
              {k}
            </button>
          ))}
        </div>
      </section>

      {loading && <p className="loading-msg">Loading from backend...</p>}

      <Piano mainTab={mainTab} />

      <nav className="main-tab-bar">
        <button
          className={`main-tab ${mainTab === 'harmonies' ? 'active' : ''}`}
          onClick={() => setMainTab('harmonies')}
        >
          Harmonies
        </button>
        <button
          className={`main-tab ${mainTab === 'scales' ? 'active' : ''}`}
          onClick={() => setMainTab('scales')}
        >
          Scales
        </button>
        <button
          className={`main-tab ${mainTab === 'arpeggios' ? 'active' : ''}`}
          onClick={() => setMainTab('arpeggios')}
        >
          Arpegios
        </button>
      </nav>

      {mainTab === 'scales' && (
        <nav className="tab-bar">
          <button
            className={`tab ${scaleActiveTab === 'listening' ? 'active' : ''}`}
            onClick={() => dispatch(setActiveTab('listening'))}
          >
            Listen
          </button>
          <button
            className={`tab ${scaleActiveTab === 'guessing' ? 'active' : ''}`}
            onClick={() => dispatch(setActiveTab('guessing'))}
          >
            Guess
          </button>
        </nav>
      )}

      {mainTab === 'arpeggios' && (
        <nav className="tab-bar">
          <button
            className={`tab ${arpeggioSubTab === 'listening' ? 'active' : ''}`}
            onClick={() => dispatch(setArpeggioSubTab('listening'))}
          >
            Listen
          </button>
          <button
            className={`tab ${arpeggioSubTab === 'guessing' ? 'active' : ''}`}
            onClick={() => dispatch(setArpeggioSubTab('guessing'))}
          >
            Guess
          </button>
        </nav>
      )}

      {mainTab === 'harmonies' && (
        <nav className="tab-bar">
          <button
            className={`tab ${harmonySubTab === 'listening' ? 'active' : ''}`}
            onClick={() => dispatch(setHarmonySubTab('listening'))}
          >
            Listen
          </button>
          <button
            className={`tab ${harmonySubTab === 'guessing' ? 'active' : ''}`}
            onClick={() => dispatch(setHarmonySubTab('guessing'))}
          >
            Guess
          </button>
        </nav>
      )}

      <section className="tab-content">
        {mainTab === 'scales' && scaleActiveTab === 'listening' && <ListeningTab />}
        {mainTab === 'scales' && scaleActiveTab === 'guessing' && <GuessingTab />}
        {mainTab === 'arpeggios' && arpeggioSubTab === 'listening' && <ArpeggioListeningTab />}
        {mainTab === 'arpeggios' && arpeggioSubTab === 'guessing' && <ArpeggioGuessingTab />}
        {mainTab === 'harmonies' && harmonySubTab === 'listening' && (
          <HarmonyListeningTab />
        )}
        {mainTab === 'harmonies' && harmonySubTab === 'guessing' && (
          <HarmonyGuessingTab />
        )}
      </section>
      </div>

      {mainTab === 'scales' && (
        <div className="guide-tone-panel-anchor">
          <GuideTonePanel />
        </div>
      )}
    </div>
  );
}
