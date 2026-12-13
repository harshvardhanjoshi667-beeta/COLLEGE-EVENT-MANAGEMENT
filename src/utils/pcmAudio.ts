/**
 * Pure PCM audio helpers for Gemini Live API:
 * - Input: Resamples browser mic Float32 audio to 16kHz 16-bit signed little-endian PCM (base64).
 * - Output: Decodes 24kHz 16-bit signed little-endian PCM (base64) into Web Audio AudioBuffer.
 */

export const LIVE_INPUT_SAMPLE_RATE = 16000;
export const LIVE_OUTPUT_SAMPLE_RATE = 24000;

/**
 * Linearly resamples mono Float32 samples from sourceSampleRate to targetSampleRate.
 */
function resampleFloat32(
  input: Float32Array,
  sourceSampleRate: number,
  targetSampleRate: number
): Float32Array {
  if (sourceSampleRate === targetSampleRate) {
    return input;
  }

  const ratio = sourceSampleRate / targetSampleRate;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(newLength);

  for (let i = 0; i < newLength; i++) {
    const srcIndex = i * ratio;
    const lower = Math.floor(srcIndex);
    const upper = Math.min(lower + 1, input.length - 1);
    const weight = srcIndex - lower;
    output[i] = input[lower] * (1 - weight) + input[upper] * weight;
  }

  return output;
}

/**
 * Converts a Float32Array audio buffer into base64-encoded 16kHz 16-bit PCM little-endian.
 */
export function float32ToPcm16Base64(
  samples: Float32Array,
  sourceSampleRate: number
): string {
  const resampled = resampleFloat32(samples, sourceSampleRate, LIVE_INPUT_SAMPLE_RATE);
  const buffer = new ArrayBuffer(resampled.length * 2);
  const view = new DataView(buffer);

  for (let i = 0; i < resampled.length; i++) {
    const clamped = Math.max(-1, Math.min(1, resampled[i]));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(i * 2, int16, true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Decodes base64-encoded 24kHz 16-bit signed little-endian PCM into an AudioBuffer.
 * Never uses AudioContext.decodeAudioData on raw PCM streams.
 */
export function decodePcm24kToAudioBuffer(
  audioCtx: AudioContext,
  base64Pcm: string
): AudioBuffer {
  const binary = atob(base64Pcm);
  const byteLength = binary.length;
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  const sampleCount = Math.floor(byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const audioBuffer = audioCtx.createBuffer(1, Math.max(1, sampleCount), LIVE_OUTPUT_SAMPLE_RATE);
  const channelData = audioBuffer.getChannelData(0);

  for (let i = 0; i < sampleCount; i++) {
    channelData[i] = view.getInt16(i * 2, true) / 32768;
  }

  return audioBuffer;
}

/**
 * Computes normalized RMS audio level (0..1) for live microphone meter feedback.
 */
export function computeRmsLevel(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sum / Math.max(1, samples.length));
  return Math.min(1, rms * 4.5);
}
