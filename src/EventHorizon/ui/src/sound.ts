import { S } from './state';

/* One quiet sound: a low rumble when something crosses the horizon. It is made here from noise and two deep tones, so there is no file to play. */

/** Puts the rumble together, to start at a certain moment. The larger the thing, the deeper and the longer. */
export function rumble(c: BaseAudioContext, at: number, bytes: number) {
  const big = Math.min(1, Math.sqrt(bytes / 2 ** 30 / 20)), long = 1.7 + 1.3 * big, out = c.createGain(), low = c.createBiquadFilter();
  out.gain.setValueAtTime(0, at);
  out.gain.linearRampToValueAtTime(.16 + .10 * big, at + .09);
  out.gain.exponentialRampToValueAtTime(.0008, at + long);
  low.type = 'lowpass';
  low.frequency.setValueAtTime(260, at);
  low.frequency.exponentialRampToValueAtTime(58, at + long);
  low.connect(out).connect(c.destination);
  for (const [f, g] of [[62 - 14 * big, .9], [93 - 20 * big, .32]]) {
    const o = c.createOscillator(), v = c.createGain();
    o.frequency.setValueAtTime(f * 1.35, at);
    o.frequency.exponentialRampToValueAtTime(f * .62, at + long);
    v.gain.value = g;
    o.connect(v).connect(low);
    o.start(at); o.stop(at + long);
  }
  // brown noise: each step wanders from the one before, which is what makes it sound far away
  const n = Math.ceil(c.sampleRate * long), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0), s = c.createBufferSource();
  for (let i = 0, x = 0; i < n; i++) { x = (x + .02 * (Math.random() * 2 - 1)) / 1.02; d[i] = x * 3.2; }
  s.buffer = b;
  s.connect(low);
  s.start(at);
}

let sound: AudioContext | null = null;
export function thud(bytes: number) {
  if (!S.settings.sounds) return;
  try { sound ??= new AudioContext(); void sound.resume(); rumble(sound, sound.currentTime + .01, bytes); } catch { /* a PC without sound is not a problem */ }
}
