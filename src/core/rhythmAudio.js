/**
 * Zero-dependency Web Audio Ski Turn Rhythm Metronome + Optional Web Speech Coach.
 * Synthesizes crisp left/right carve + transition edge-change audio cues
 * so skiers can wear headphones on easy runs to lock in smooth turn cadence offline.
 */

class SkiRhythmAudioEngine {
  constructor() {
    this.ctx = null;
    this.running = false;
    this.timers = [];
    this.turnCount = 0;
  }

  unlock() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!this.ctx) this.ctx = new AC();
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } catch {}
  }

  playTone(freq, durationSec = 0.09, gainVal = 0.22, type = 'triangle') {
    this.unlock();
    if (!this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + durationSec);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch {}
  }

  playCountdownTick(isFinal = false) {
    this.playTone(isFinal ? 1046.5 : 587.3, isFinal ? 0.22 : 0.09, isFinal ? 0.26 : 0.18, 'sine');
  }

  startTurnLoop(preset, { onPhase = () => {}, onTurn = () => {} } = {}) {
    this.stop();
    this.unlock();
    this.running = true;
    this.turnCount = 0;

    const runCycle = () => {
      if (!this.running) return;
      this.turnCount++;
      const isLeft = this.turnCount % 2 === 1;
      onTurn(this.turnCount, isLeft ? 'left' : 'right');

      // Phase 1: Edge press & hip angulation (deep resonant tone — left vs right pitch)
      onPhase(isLeft ? 'left_press' : 'right_press');
      this.playTone(isLeft ? 392.0 : 493.88, 0.14, 0.24, 'triangle');

      // Mid-apex emphasis chime
      const tApex = setTimeout(() => {
        if (!this.running) return;
        this.playTone(isLeft ? 523.25 : 659.25, 0.09, 0.18, 'sine');
      }, Math.round(preset.pressMs * 0.52));

      // Phase 2: Transition / edge release & weight cross-over (bright high chime)
      const tSwitch = setTimeout(() => {
        if (!this.running) return;
        onPhase('transition');
        this.playTone(880.0, 0.13, 0.22, 'sine');
      }, preset.pressMs);

      const tNext = setTimeout(() => {
        if (this.running) runCycle();
      }, preset.pressMs + preset.switchMs);

      this.timers.push(tApex, tSwitch, tNext);
    };

    onPhase('ready');
    const tLead = setTimeout(runCycle, 420);
    this.timers.push(tLead);
  }

  stop() {
    this.running = false;
    this.timers.forEach((id) => clearTimeout(id));
    this.timers = [];
  }

  speak(text, rate = 1.04) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      utt.lang = 'zh-CN';
      utt.rate = rate;
      const voices = window.speechSynthesis.getVoices?.() || [];
      const zh = voices.find((v) => /zh|cmn/i.test(v.lang));
      if (zh) utt.voice = zh;
      window.speechSynthesis.speak(utt);
      return true;
    } catch {
      return false;
    }
  }

  stopSpeech() {
    try {
      window.speechSynthesis?.cancel();
    } catch {}
  }
}

export const rhythmAudio = new SkiRhythmAudioEngine();
