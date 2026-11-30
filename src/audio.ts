import type { LanguageCode } from './types';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      audioCtx = new Ctx();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, durationSec: number, delaySec = 0, type: OscillatorType = 'sine', gainVal = 0.18) {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime + delaySec);
    gain.gain.setValueAtTime(0.001, ctx.currentTime + delaySec);
    gain.gain.exponentialRampToValueAtTime(gainVal, ctx.currentTime + delaySec + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delaySec + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime + delaySec);
    osc.stop(ctx.currentTime + delaySec + durationSec + 0.02);
  } catch {
    // Ignore audio errors if user hasn't interacted yet
  }
}

export function playDueChime() {
  playTone(587.33, 0.16, 0, 'sine', 0.2);
  playTone(880, 0.28, 0.16, 'sine', 0.22);
}

export function playPassBeep() {
  playTone(987.77, 0.12, 0, 'triangle', 0.2);
}

export function playOutOfSpecBeep() {
  playTone(320, 0.2, 0, 'sawtooth', 0.15);
  playTone(240, 0.25, 0.22, 'sawtooth', 0.15);
}

export function playCriticalAlertSound() {
  playTone(880, 0.18, 0, 'square', 0.18);
  playTone(660, 0.18, 0.22, 'square', 0.18);
  playTone(880, 0.24, 0.44, 'square', 0.2);
}

export function speakText(text: string, lang: LanguageCode): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang;
      utterance.rate = 0.96;
      utterance.pitch = 1.0;

      const voices = window.speechSynthesis.getVoices();
      const exact = voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase());
      const prefix = voices.find((v) => v.lang.toLowerCase().startsWith(lang.split('-')[0]));
      if (exact || prefix) {
        utterance.voice = exact || prefix || null;
      }

      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      utterance.onend = done;
      utterance.onerror = done;
      // Fallback timeout in case browser speechSynthesis stalls
      setTimeout(done, Math.max(2500, text.length * 95));
      window.speechSynthesis.speak(utterance);
    } catch {
      resolve();
    }
  });
}

export function stopSpeaking() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export class MicNoiseMonitor {
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private rafId: number | null = null;
  private dataArray: Uint8Array | null = null;

  async start(onLevel: (rmsPercent: number) => void): Promise<boolean> {
    try {
      if (!navigator.mediaDevices?.getUserMedia) return false;
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = getAudioContext();
      if (!ctx) return false;
      const source = ctx.createMediaStreamSource(this.stream);
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 256;
      source.connect(this.analyser);
      this.dataArray = new Uint8Array(this.analyser.frequencyBinCount);

      let smoothed = 0;
      const tick = () => {
        if (!this.analyser || !this.dataArray) return;
        this.analyser.getByteTimeDomainData(this.dataArray);
        let sumSq = 0;
        for (let i = 0; i < this.dataArray.length; i++) {
          const normalized = (this.dataArray[i] - 128) / 128;
          sumSq += normalized * normalized;
        }
        const rms = Math.sqrt(sumSq / this.dataArray.length);
        const instant = Math.min(100, rms * 160);
        smoothed = smoothed * 0.8 + instant * 0.2;
        onLevel(Math.round(smoothed));
        this.rafId = requestAnimationFrame(tick);
      };
      tick();
      return true;
    } catch {
      return false;
    }
  }

  stop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.analyser = null;
    this.dataArray = null;
  }
}
