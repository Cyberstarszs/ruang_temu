let lastPrintFailureBeepAt = 0;

export function playPrintFailureBeep(): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (now - lastPrintFailureBeepAt < 900) return;
  lastPrintFailureBeepAt = now;

  try {
    // Android/HP yang mendukung Vibration API akan bergetar bersamaan dengan alarm suara.
    window.navigator.vibrate?.([180, 90, 180, 90, 300]);
  } catch {}

  try {
    const AudioContextConstructor = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioContextConstructor) {
      const context: AudioContext = new AudioContextConstructor();
      const tones = [880, 660, 880];
      tones.forEach((frequency, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const startAt = context.currentTime + index * 0.16;
        oscillator.type = 'square';
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.exponentialRampToValueAtTime(0.38, startAt + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.12);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(startAt);
        oscillator.stop(startAt + 0.13);
        oscillator.onended = () => {
          if (index === tones.length - 1) void context.close();
        };
      });
      if (context.state === 'suspended') void context.resume().catch(() => {});
      return;
    }
  } catch {}

}
