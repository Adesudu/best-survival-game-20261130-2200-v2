// Small synthesised sounds, made with WebAudio alone — no audio files, no
// network. The context starts on the first player gesture, as browsers ask.
export function createAudio() {
  let ctx = null;
  let muted = false;
  function ensure() {
    if (ctx === null) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  }
  function tone(freq, dur, type, vol, slideTo) {
    if (muted) return;
    const ac = ensure();
    if (ac === null) return;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, ac.currentTime);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + dur);
    gain.gain.setValueAtTime(vol || 0.12, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + dur + 0.02);
  }
  function noiseBurst(dur, vol, lowpass) {
    if (muted) return;
    const ac = ensure();
    if (ac === null) return;
    const len = Math.floor(ac.sampleRate * dur);
    const buffer = ac.createBuffer(1, len, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ac.createBufferSource();
    src.buffer = buffer;
    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = lowpass || 1200;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(vol || 0.15, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    src.start();
  }
  return {
    unlock() { ensure(); },
    setMuted(value) { muted = value; },
    isMuted() { return muted; },
    chop() { noiseBurst(0.09, 0.2, 900); tone(180, 0.08, 'triangle', 0.1, 90); },
    rock() { noiseBurst(0.07, 0.16, 2400); tone(320, 0.05, 'square', 0.05, 200); },
    pickup() { tone(660, 0.1, 'sine', 0.1, 990); },
    eat() { tone(300, 0.12, 'triangle', 0.12, 180); tone(420, 0.1, 'triangle', 0.08, 260); },
    hurt() { tone(140, 0.25, 'sawtooth', 0.14, 70); },
    growl() { tone(85, 0.5, 'sawtooth', 0.09, 55); tone(110, 0.4, 'square', 0.04, 70); },
    build() { tone(220, 0.15, 'triangle', 0.12, 440); tone(330, 0.2, 'triangle', 0.1, 660); },
    stoke() { noiseBurst(0.25, 0.12, 1800); },
    win() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.35, 'triangle', 0.12), i * 140)); },
    lose() { [330, 262, 196].forEach((f, i) => setTimeout(() => tone(f, 0.4, 'triangle', 0.1), i * 180)); },
    click() { tone(520, 0.06, 'sine', 0.08, 620); },
  };
}
