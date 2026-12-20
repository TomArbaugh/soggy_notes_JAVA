import React from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { setArpeggioPlayback } from '../store/scaleSlice';
import { setHarmonyPlayback } from '../store/harmonySlice';

// "All together" switch: plays every note of the arpeggio at once (a chord).
export default function ChordToggle({ target = 'arpeggio' }) {
  const dispatch = useDispatch();
  const harmony = target === 'harmony';
  const together = useSelector((s) =>
    (harmony ? s.harmony.playback : s.scale.arpeggioPlayback) === 'together');
  const isPlaying = useSelector((s) => (harmony ? s.harmony.isPlaying : s.scale.isPlaying));
  const setPlayback = harmony ? setHarmonyPlayback : setArpeggioPlayback;
  return (
    <label className="reverse-toggle">
      <input
        type="checkbox"
        checked={together}
        onChange={(e) => dispatch(setPlayback(e.target.checked ? 'together' : 'sequence'))}
        disabled={isPlaying}
      />
      <span>All together (play as a chord)</span>
    </label>
  );
}
