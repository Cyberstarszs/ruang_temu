let lastPrintFailureBeepAt = 0;

export function playPrintFailureBeep(): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (now - lastPrintFailureBeepAt < 900) return;
  lastPrintFailureBeepAt = now;

  try {
    const AudioContextConstructor = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioContextConstructor) {
      const context: AudioContext = new AudioContextConstructor();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.16, context.currentTime + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.22);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.23);
      oscillator.onended = () => void context.close();
      if (context.state === 'suspended') void context.resume().catch(() => {});
      return;
    }
  } catch {}

  try {
    window.navigator.vibrate?.([100, 70, 100]);
  } catch {}
}
