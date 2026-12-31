/** Calibration sound: a WAV file with short beeps at known positions. */
const RATE = 24_000;
const BEEP_MS = 120;
const FREQUENCY = 1000;
export const BEEPS_MS = [1000, 1900, 2700, 3700, 4500, 5400];
const LENGTH_MS = 6400;

export function beepsWav(): Blob {
  const samples = new Int16Array((RATE * LENGTH_MS) / 1000);
  for (const beep of BEEPS_MS) {
    const start = (beep * RATE) / 1000;
    for (let i = 0; i < (BEEP_MS * RATE) / 1000; i++) {
      samples[start + i] = Math.sin((2 * Math.PI * FREQUENCY * i) / RATE) * 0.7 * 0x7fff;
    }
  }
  const header = new DataView(new ArrayBuffer(44));
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) header.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  header.setUint32(4, 36 + samples.byteLength, true);
  text(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true); // PCM
  header.setUint16(22, 1, true); // mono
  header.setUint32(24, RATE, true);
  header.setUint32(28, RATE * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  text(36, "data");
  header.setUint32(40, samples.byteLength, true);
  return new Blob([header, samples], { type: "audio/wav" });
}
