/**
 * The sounds of One phone: a buzz when time is up (the phone vibrates; Android and browsers that
 * can), and on the web, soft beeps for the last seconds and the end, made on the spot with Web
 * Audio so there's nothing to download. The app has no sound player yet, so phones buzz only.
 */
import { Platform, Vibration } from 'react-native';

type Sound = 'tick' | 'end' | 'right' | 'wrong';

let audio: AudioContext | null = null;

function context(): AudioContext | null {
  if (Platform.OS !== 'web') return null;
  try {
    const Ctx =
      (globalThis as { AudioContext?: typeof AudioContext }).AudioContext ??
      (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    audio ??= new Ctx();
    if (audio.state === 'suspended') void audio.resume();
    return audio;
  } catch {
    return null;
  }
}

function tone(ctx: AudioContext, frequency: number, start: number, length: number, volume: number) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, ctx.currentTime + start);
  gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(ctx.currentTime + start);
  osc.stop(ctx.currentTime + start + length + 0.05);
}

/** Call once from a tap, so browsers allow the sounds that follow. */
export function wakeSound(): void {
  context();
}

export function play(sound: Sound): void {
  try {
    if (sound === 'end') Vibration.vibrate(Platform.OS === 'web' ? [300, 120, 300] : [0, 400, 150, 400]);
    if (sound === 'wrong') Vibration.vibrate(Platform.OS === 'web' ? 120 : [0, 120]);
  } catch {
    // No vibration here: the sound (or the screen) says it.
  }
  const ctx = context();
  if (!ctx) return;
  try {
    if (sound === 'tick') tone(ctx, 880, 0, 0.08, 0.08);
    if (sound === 'right') {
      tone(ctx, 660, 0, 0.12, 0.15);
      tone(ctx, 990, 0.1, 0.18, 0.15);
    }
    if (sound === 'wrong') tone(ctx, 220, 0, 0.25, 0.15);
    if (sound === 'end') {
      tone(ctx, 523, 0, 0.18, 0.2);
      tone(ctx, 392, 0.2, 0.18, 0.2);
      tone(ctx, 262, 0.4, 0.45, 0.22);
    }
  } catch {
    // A browser that refuses: quiet is fine.
  }
}
