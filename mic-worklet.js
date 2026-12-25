// Turns microphone sound into what the translation model expects:
// 16 kHz, 16-bit, mono, in 100 ms pieces.
const OUT_RATE = 16000;
const CHUNK = 1600;

class Mic extends AudioWorkletProcessor {
  step = sampleRate / OUT_RATE; // input samples per output sample
  sum = 0;
  weight = 0;
  out = new Int16Array(CHUNK);
  filled = 0;

  process([[channel]]) {
    if (!channel) return true;
    for (const sample of channel) {
      // Average the input samples that fall inside each output sample.
      let left = 1;
      while (this.weight + left >= this.step) {
        const part = this.step - this.weight;
        this.push((this.sum + sample * part) / this.step);
        left -= part;
        this.sum = 0;
        this.weight = 0;
      }
      this.sum += sample * left;
      this.weight += left;
    }
    return true;
  }

  push(value) {
    this.out[this.filled++] = Math.max(-1, Math.min(1, value)) * 32767;
    if (this.filled < CHUNK) return;
    this.port.postMessage(this.out.buffer, [this.out.buffer]);
    this.out = new Int16Array(CHUNK);
    this.filled = 0;
  }
}

registerProcessor("mic", Mic);
