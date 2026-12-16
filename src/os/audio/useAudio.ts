import { useEffect, useState } from 'react';
import { useNvram, useSystem } from '../system';
import { useWm } from '../windows/store';
import { AudioEngine } from './audio';
import { cuesBetween, snapshot } from './cues';

/**
 * Wires the audio engine to the OS: settings, the first gesture, simulation cues,
 * window open and close, typing, and LACUNA. Silent unless the operator turns sound on.
 */
export function useAudio(lacuna: boolean): void {
  const { engine } = useSystem();
  const settings = useNvram((d) => d.settings.audio);
  const [audio] = useState(() => new AudioEngine(settings));

  useEffect(() => audio.configure(settings), [audio, settings]);
  useEffect(() => () => audio.dispose(), [audio]);

  useEffect(() => {
    const unlock = () => audio.unlock();
    const onKey = (e: KeyboardEvent) => {
      audio.unlock();
      const t = e.target;
      if (!(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Enter') audio.ui('enter');
      else if (e.key.length === 1 || e.key === 'Backspace') audio.ui('key');
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [audio]);

  useEffect(() => {
    let prev = snapshot(engine.getState());
    return engine.subscribe(() => {
      const s = engine.getState();
      const next = snapshot(s);
      if (document.hidden) {
        prev = next;
        return;
      }
      for (const c of cuesBetween(prev, next, s)) audio.cue(c);
      prev = next;
    });
  }, [audio, engine]);

  useEffect(() => {
    let count = useWm.getState().wins.length;
    return useWm.subscribe((s) => {
      if (s.wins.length > count) audio.ui('open');
      else if (s.wins.length < count) audio.ui('close');
      count = s.wins.length;
    });
  }, [audio]);

  useEffect(() => audio.lacuna(lacuna), [audio, lacuna]);
}
