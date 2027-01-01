let lastPrintFailureBeepAt = 0;
let printFailureVibrationTimers: number[] = [];

export function playPrintFailureBeep(): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (now - lastPrintFailureBeepAt < 900) return;
  lastPrintFailureBeepAt = now;

  try {
    // Getar berulang 3 putaran agar kasir sadar printer gagal cetak,
    // walaupun sedang tidak menatap layar. Berhenti sendiri setelah ~3 detik.
    printFailureVibrationTimers.forEach((timer) => window.clearTimeout(timer));
    printFailureVibrationTimers = [];
    const pattern = [250, 100, 250, 100, 400];
    window.navigator.vibrate?.(pattern);
    for (let cycle = 1; cycle < 3; cycle += 1) {
      printFailureVibrationTimers.push(
        window.setTimeout(() => {
          try { window.navigator.vibrate?.(pattern); } catch {}
        }, cycle * 1200)
      );
    }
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
