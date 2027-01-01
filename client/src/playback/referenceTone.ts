/** MIDI note of the pitch calibration tone: A3, in the comfortable range of most voices. */
export const REFERENCE_MIDI = 57;
export const REFERENCE_SECONDS = 4;
/** Kept low so that the microphone hears the singer more than the speaker. */
const VOLUME = 0.2;

/** Plays a steady tone through the speakers and resolves when it has ended. */
export async function playReferenceTone(midi: number, seconds: number): Promise<void> {
  const context = new AudioContext();
  try {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    gain.gain.value = VOLUME;
    oscillator.connect(gain).connect(context.destination);
    const ended = new Promise<void>((resolve) => {
      oscillator.onended = () => resolve();
    });
    oscillator.start();
    oscillator.stop(context.currentTime + seconds);
    await ended;
  } finally {
    await context.close();
  }
}
