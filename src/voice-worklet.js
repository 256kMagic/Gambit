'use strict';
// Audio worklet for Moonshine dictation (0.69): mono microphone audio, averaged
// down to 16 kHz, sent on in 100 ms blocks with a sound level for the chip.
const OUT_RATE = 16000, BLOCK = 1600;
class MaxwellCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / OUT_RATE;
    this.sum = 0; this.count = 0; this.due = this.step;
    this.block = new Float32Array(BLOCK); this.n = 0; this.energy = 0;
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    for (let i = 0; i < input.length; i++) {
      // A box average over each output sample's span of input samples.
      this.sum += input[i]; this.count++;
      if (--this.due > 0) continue;
      this.due += this.step;
      const value = this.sum / this.count;
      this.sum = 0; this.count = 0;
      this.block[this.n++] = value;
      this.energy += value * value;
      if (this.n === BLOCK) {
        const level = Math.min(100, Math.round(Math.sqrt(Math.sqrt(this.energy / BLOCK)) * 160));
        this.port.postMessage({ samples: this.block, level }, [this.block.buffer]);
        this.block = new Float32Array(BLOCK); this.n = 0; this.energy = 0;
      }
    }
    return true;
  }
}
registerProcessor('maxwell-capture', MaxwellCapture);
