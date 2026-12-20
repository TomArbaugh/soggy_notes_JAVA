import React from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { setArpeggioPlayback } from '../store/scaleSlice';

// "All together" switch: plays every note of the arpeggio at once (a chord).
export default function ChordToggle() {
  const dispatch = useDispatch();
  const together = useSelector((s) => s.scale.arpeggioPlayback === 'together');
  const isPlaying = useSelector((s) => s.scale.isPlaying);
  return (
    <label className="reverse-toggle">
      <input
        type="checkbox"
        checked={together}
        onChange={(e) => dispatch(setArpeggioPlayback(e.target.checked ? 'together' : 'sequence'))}
        disabled={isPlaying}
      />
      <span>All together (play as a chord)</span>
    </label>
  );
}
