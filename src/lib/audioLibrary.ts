import type { AudioSelection, PresetTrackInfo } from '../types/trip';

/**
 * Original procedurally generated royalty-free soundtracks authored for Once Upon a Miles.
 * Each track's suggestedPace aligns cleanly with its BPM (e.g. 60 / 125 / 2 = 0.24s per photo).
 */
export const PRESET_TRACKS: PresetTrackInfo[] = [
  {
    id: 'coastal-breeze',
    title: 'Coastal Breeze',
    artist: 'Once Upon a Miles Originals',
    bpm: 125,
    durationSeconds: 15.36, // 8 bars at 125 BPM (loops seamlessly!)
    suggestedPace: 0.24,
    mood: 'Upbeat indie travel',
    socialUrl: 'https://www.instagram.com/',
    socialLabel: 'Original loop',
  },
  {
    id: 'penang-afternoon',
    title: 'Penang Afternoon',
    artist: 'Once Upon a Miles Originals',
    bpm: 108,
    durationSeconds: 17.78, // 8 bars at 108 BPM
    suggestedPace: 0.28,
    mood: 'Warm lo-fi keys',
    socialUrl: 'https://www.instagram.com/',
    socialLabel: 'Original loop',
  },
  {
    id: 'borneo-dawn',
    title: 'Borneo Dawn',
    artist: 'Once Upon a Miles Originals',
    bpm: 100,
    durationSeconds: 19.2, // 8 bars at 100 BPM
    suggestedPace: 0.3,
    mood: 'Mellow acoustic pluck',
    socialUrl: 'https://www.instagram.com/',
    socialLabel: 'Original loop',
  },
];

export function getPresetTrack(trackId: string): PresetTrackInfo | undefined {
  return PRESET_TRACKS.find((t) => t.id === trackId);
}

const SAMPLE_RATE = 44100;
const presetBufferCache = new Map<string, Promise<AudioBuffer>>();

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function schedulePluckNote(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  freq: number,
  startTime: number,
  duration: number,
  gainPeak: number,
  wave: OscillatorType = 'triangle',
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, startTime);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(gainPeak, startTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  gain.connect(dest);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

function scheduleWarmChord(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  midiNotes: number[],
  startTime: number,
  duration: number,
  gainEach: number,
): void {
  for (const m of midiNotes) {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(midiToHz(m), startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainEach, startTime + 0.08);
    gain.gain.setValueAtTime(gainEach * 0.8, startTime + Math.max(0.1, duration - 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.05);
  }
}

function scheduleSoftKick(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  startTime: number,
  level = 0.22,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(125, startTime);
  osc.frequency.exponentialRampToValueAtTime(44, startTime + 0.11);

  gain.gain.setValueAtTime(level, startTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.14);

  osc.connect(gain);
  gain.connect(dest);
  osc.start(startTime);
  osc.stop(startTime + 0.16);
}

function scheduleShaker(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  noiseBuf: AudioBuffer,
  startTime: number,
  level = 0.032,
): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(5500, startTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(level, startTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.045);

  src.connect(hp);
  hp.connect(gain);
  gain.connect(dest);
  src.start(startTime);
  src.stop(startTime + 0.055);
}

function createNoiseBuffer(ctx: OfflineAudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 0.08);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const ch = buf.getChannelData(0);
  // Deterministic PRNG noise for crisp reproducible export audio
  let seed = 1337;
  for (let i = 0; i < len; i += 1) {
    seed = (seed * 16807) % 2147483647;
    ch[i] = (seed / 2147483647) * 2 - 1;
  }
  return buf;
}

async function synthesizePresetTrack(track: PresetTrackInfo): Promise<AudioBuffer> {
  const beatDur = 60 / track.bpm;
  const bars = 8;
  const totalBeats = bars * 4;
  const duration = totalBeats * beatDur;
  const frameCount = Math.ceil(duration * SAMPLE_RATE);

  const ctx = new OfflineAudioContext(2, frameCount, SAMPLE_RATE);
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.78, 0);
  master.connect(ctx.destination);

  const noiseBuf = createNoiseBuffer(ctx);

  // Chord progressions per track (warm major7 / add9 travel vibe)
  const progressions: Record<string, number[][]> = {
    'coastal-breeze': [
      [53, 60, 64, 67], // Fmaj7
      [55, 62, 67, 71], // G6
      [57, 64, 67, 72], // Am7
      [52, 59, 64, 67], // Em7
    ],
    'penang-afternoon': [
      [55, 62, 66, 71], // Gmaj7
      [52, 59, 62, 66], // Em9
      [48, 55, 59, 64], // Cmaj7
      [50, 57, 62, 66], // Dadd9
    ],
    'borneo-dawn': [
      [48, 55, 60, 64], // Cmaj
      [53, 60, 65, 69], // Fmaj
      [57, 64, 69, 72], // Am
      [55, 62, 67, 71], // G
    ],
  };

  const chords = progressions[track.id] ?? progressions['coastal-breeze'];

  // Melody patterns (scale offsets into active chord + upper octave)
  const arpOrder =
    track.id === 'coastal-breeze'
      ? [0, 1, 2, 3, 2, 3, 1, 2]
      : track.id === 'penang-afternoon'
        ? [0, 2, 3, 1, 2, 3, 0, 2]
        : [0, 1, 3, 2, 1, 3, 2, 0];

  for (let bar = 0; bar < bars; bar += 1) {
    const chord = chords[bar % chords.length];
    const barStart = bar * 4 * beatDur;

    // Warm electric-piano / pad chord
    scheduleWarmChord(ctx, master, chord, barStart, 3.95 * beatDur, 0.085);

    // Sub/bass root
    schedulePluckNote(ctx, master, midiToHz(chord[0] - 12), barStart, 1.8 * beatDur, 0.16, 'sine');
    schedulePluckNote(
      ctx,
      master,
      midiToHz(chord[0] - 12),
      barStart + 2 * beatDur,
      1.6 * beatDur,
      0.13,
      'sine',
    );

    // 8th-note rhythmic pluck / marimba arpeggio synchronized to BPM!
    for (let eighth = 0; eighth < 8; eighth += 1) {
      const t = barStart + eighth * (beatDur / 2);
      const noteIdx = arpOrder[eighth % arpOrder.length];
      const baseMidi = chord[noteIdx % chord.length];
      const octaveLift = eighth % 4 === 3 ? 12 : 0;
      const gain = eighth % 2 === 0 ? 0.095 : 0.06;
      schedulePluckNote(
        ctx,
        master,
        midiToHz(baseMidi + 12 + octaveLift),
        t,
        beatDur * 0.72,
        gain,
        track.id === 'borneo-dawn' ? 'sine' : 'triangle',
      );
    }

    // Subtle groove percussion
    if (track.id === 'coastal-breeze') {
      for (let b = 0; b < 4; b += 1) {
        scheduleSoftKick(ctx, master, barStart + b * beatDur, 0.22);
        scheduleShaker(ctx, master, noiseBuf, barStart + (b + 0.5) * beatDur, 0.036);
      }
    } else if (track.id === 'penang-afternoon') {
      scheduleSoftKick(ctx, master, barStart, 0.18);
      scheduleSoftKick(ctx, master, barStart + 2.5 * beatDur, 0.14);
      for (let b = 0; b < 4; b += 1) {
        scheduleShaker(ctx, master, noiseBuf, barStart + (b + 0.5) * beatDur, 0.025);
      }
    } else {
      scheduleSoftKick(ctx, master, barStart, 0.13);
      scheduleSoftKick(ctx, master, barStart + 2 * beatDur, 0.11);
    }
  }

  return ctx.startRendering();
}

export function getPresetAudioBuffer(trackId: string): Promise<AudioBuffer> {
  const existing = presetBufferCache.get(trackId);
  if (existing) return existing;
  const track = getPresetTrack(trackId) ?? PRESET_TRACKS[0];
  const promise = synthesizePresetTrack(track);
  presetBufferCache.set(trackId, promise);
  return promise;
}

export async function decodeCustomAudioFile(
  file: File,
): Promise<{ objectUrl: string; buffer: AudioBuffer; duration: number }> {
  const allowed = /^audio\/(mpeg|mp3|wav|x-wav|mp4|aac|ogg|webm|flac)$/i;
  const extOk = /\.(mp3|wav|m4a|aac|ogg|webm|flac)$/i.test(file.name);
  if (!allowed.test(file.type) && !extOk) {
    throw new Error('Unsupported audio format. Please choose an MP3, WAV, M4A, or OGG file.');
  }
  if (file.size > 30 * 1024 * 1024) {
    throw new Error('Audio track exceeds 30 MB limit.');
  }

  const arrayBuf = await file.arrayBuffer();
  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
    const objectUrl = URL.createObjectURL(file);
    return {
      objectUrl,
      buffer: decoded,
      duration: decoded.duration,
    };
  } catch {
    throw new Error('Could not decode this audio file. Try an MP3 or WAV track.');
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function resolveSelectionAudioBuffer(
  selection: AudioSelection,
): Promise<AudioBuffer | null> {
  if (selection.kind === 'none') return null;
  if (selection.kind === 'custom') return selection.buffer;
  return getPresetAudioBuffer(selection.trackId);
}

/**
 * Renders an AudioBuffer trimmed or looped cleanly to `targetDuration` with smooth short fade-in & fade-out.
 * Used directly for MP4 AAC audio encoding (Section 8 & 9).
 */
export async function renderFittedAudioTrack(
  source: AudioBuffer,
  targetDuration: number,
  sampleRate = SAMPLE_RATE,
): Promise<AudioBuffer> {
  const duration = Math.max(0.5, targetDuration);
  const frameCount = Math.ceil(duration * sampleRate);
  const offline = new OfflineAudioContext(2, frameCount, sampleRate);

  const src = offline.createBufferSource();
  src.buffer = source;
  src.loop = true;

  const gain = offline.createGain();
  const fadeIn = Math.min(0.25, duration * 0.15);
  const fadeOut = Math.min(0.85, duration * 0.25);

  gain.gain.setValueAtTime(0.0001, 0);
  gain.gain.linearRampToValueAtTime(1, fadeIn);
  gain.gain.setValueAtTime(1, Math.max(fadeIn, duration - fadeOut));
  gain.gain.linearRampToValueAtTime(0.0001, duration);

  src.connect(gain);
  gain.connect(offline.destination);
  src.start(0);
  src.stop(duration);

  return offline.startRendering();
}
