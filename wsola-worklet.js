/* DSP Test: stereo WSOLA pitch/time engine (the chord-charts engine).
   Copy of projects/chord-charts/pitch-worklet.js (v4.77, the app's live key-change engine)
   with two test-only additions:
     - speed (tempo): the original always played at 1.0x; here "speed" stretches time
     - A-B loop range: a pre-baked, crossfaded loop buffer gives a click-free repeat
   At speed 1.0, ratio 1.0 and no loop, grains line up sample-for-sample exactly like the
   original: the recording plays untouched. */
class WtcPitch extends AudioWorkletProcessor {
  constructor(){
    super();
    this.N = 2048; this.H = 1024;            // grain length, hop (50% overlap)
    this.SEARCH = 384;                         // how far a grain may move to line up (samples)
    this.CMP = 512;                            // samples compared when lining up
    this.win = new Float32Array(this.N);
    for (let i = 0; i < this.N; i++) this.win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / this.N); // periodic Hann: overlaps sum to 1
    this.ch = null; this.len = 0; this.sr = sampleRate;
    this.ratio = 1; this.playing = false;
    this.t = 0;              // output position, in recording samples (time in the song)
    this.prev = null;        // where the last grain started reading
    this.acc = null; this.accN = 0; this.accPos = 0; // overlap-add buffer
    this.vol = 1; this.stopping = false; this.ended = false; this.lastTick = 0;
    // [dsp-test] speed + A-B loop state
    this.speed = 1;
    this.q = 1;              // recording samples advanced per output sample (sr/contextRate * speed)
    this.loopOn = false; this.loopA = 0; this.loopB = 0;
    this.loopF = 0; this.loopP = 0; this.loopBuf = null;
    this.port.onmessage = e => this.msg(e.data);
  }
  msg(d){
    if (d.type === 'load') {
      this.ch = d.ch; this.len = d.len; this.sr = d.sr || sampleRate;
      this.acc = this.ch.map(() => new Float32Array(this.N * 2));
      this.loopOn = false; this.loopBuf = null;
      this.seekTo(0); this.ended = false;
    } else if (d.type === 'ratio') { this.ratio = d.ratio; }
    else if (d.type === 'speed') { this.speed = Math.max(0.25, Math.min(4, d.speed || 1)); }
    else if (d.type === 'loop') { this.setLoop(d.a, d.b); }
    else if (d.type === 'play') { if (!this.loopOn && this.t >= this.len) this.seekTo(0); else if (!this.playing || this.stopping) this.vol = 0; this.playing = true; this.stopping = false; this.ended = false; }
    else if (d.type === 'pause') { if (this.playing) this.stopping = true; } // fade out, then stop (no click)
    else if (d.type === 'seek') {
      let s = Math.max(0, Math.min(this.len, Math.round(d.sec * this.sr)));
      if (this.loopOn) { const L = this.loopB - this.loopA; if (L > 0) s = this.loopA + (((s - this.loopA) % L) + L) % L; }
      this.seekTo(s);
    }
    else if (d.type === 'unload') { this.ch = null; this.len = 0; this.acc = null; this.playing = false; this.stopping = false; this.loopOn = false; this.loopBuf = null; }
  }
  /* [dsp-test] Build a seamless periodic loop buffer from the A-B region.
     Period P = L - F.  [A+F, B-F) is played directly, then F samples crossfade the tail
     [B-F, B) into the head [A, A+F); the next pass continues at A+F (the head was heard
     during the fade), so looping the buffer end to start has no click. */
  setLoop(a, b){
    if (a == null || b == null || !this.ch) { this.loopOn = false; this.loopBuf = null; return; }
    const sr = this.sr, len = this.len;
    const A = Math.max(0, Math.round(a * sr)), B = Math.min(len, Math.round(b * sr));
    const L = B - A;
    if (L < sr * 0.05) { this.loopOn = false; this.loopBuf = null; return; }
    const F = Math.min(Math.round(sr * 0.006), Math.floor(L / 4));
    if (F >= 8) {
      const P = L - F, start = A + F;
      this.loopBuf = this.ch.map(c => {
        const lb = new Int16Array(P);
        for (let k = 0; k < P - F; k++) lb[k] = c[start + k];
        for (let k = 0; k < F; k++) {
          const ang = ((k + 1) / F) * Math.PI / 2;
          const v = c[B - F + k] * Math.cos(ang) + c[A + k] * Math.sin(ang);
          lb[P - F + k] = v > 32767 ? 32767 : v < -32768 ? -32768 : Math.round(v);
        }
        return lb;
      });
      this.loopA = A; this.loopB = B; this.loopF = F; this.loopP = P; this.loopOn = true;
    } else {
      // too short for a crossfade: straight repeat of the region
      this.loopBuf = this.ch.map(c => c.slice(A, B));
      this.loopA = A; this.loopB = B; this.loopF = 0; this.loopP = L; this.loopOn = true;
    }
  }
  seekTo(s){
    this.t = s; this.prev = null; this.accPos = 0; this.accN = 0;
    if (this.acc) this.acc.forEach(a => a.fill(0));
    this.vol = 0; // fade in after a jump, so there is no click
    this.port.postMessage({type: 'time', sec: this.dispSec()});
  }
  /* [dsp-test] song position shown to the app (mapped into the loop while looping) */
  dispSec(){
    if (this.loopOn) {
      const u = ((this.t - this.loopA - this.loopF) % this.loopP + this.loopP) % this.loopP;
      return (this.loopA + this.loopF + u) / this.sr;
    }
    return this.t / this.sr;
  }
  // one sample of channel c at a fractional position (cubic), 0 outside the recording
  at(c, p){
    if (this.loopOn) {
      const lb = this.loopBuf[c], n = this.loopP;
      let u = (p - this.loopA - this.loopF) % n; if (u < 0) u += n;
      const i = Math.floor(u), f = u - i;
      const i0 = i > 0 ? i - 1 : n - 1, i1 = i, i2 = i + 1 < n ? i + 1 : 0, i3 = i + 2 < n ? i + 2 : (i + 2) % n;
      const y0 = lb[i0], y1 = lb[i1], y2 = lb[i2], y3 = lb[i3];
      return (y1 + 0.5 * f * (y2 - y0 + f * (2 * y0 - 5 * y1 + 4 * y2 - y3 + f * (3 * (y1 - y2) + y3 - y0)))) / 32768;
    }
    const a = this.ch[c], i = Math.floor(p), f = p - i, n = this.len;
    if (i < 1 || i + 2 >= n) return (i >= 0 && i < n) ? a[i] / 32768 : 0;
    const y0 = a[i - 1], y1 = a[i], y2 = a[i + 1], y3 = a[i + 2];
    return (y1 + 0.5 * f * (y2 - y0 + f * (2 * y0 - 5 * y1 + 4 * y2 - y3 + f * (3 * (y1 - y2) + y3 - y0)))) / 32768;
  }
  // quick mono value for lining up grains (linear)
  mono(p){
    if (this.loopOn) {
      const n = this.loopP;
      let u = (p - this.loopA - this.loopF) % n; if (u < 0) u += n;
      const i = Math.floor(u), f = u - i, j = i + 1 < n ? i + 1 : 0;
      let s = 0;
      for (let c = 0; c < this.loopBuf.length; c++) { const a = this.loopBuf[c]; s += a[i] + f * (a[j] - a[i]); }
      return s / 32768;
    }
    const i = Math.floor(p), f = p - i; if (i < 0 || i + 1 >= this.len) return 0;
    let s = 0; for (let c = 0; c < this.ch.length; c++) { const a = this.ch[c]; s += a[i] + f * (a[i + 1] - a[i]); }
    return s / 32768;
  }
  // choose where the next grain reads from
  place(){
    const r = this.ratio, N = this.N, q = this.q;
    // grain centre sits at the song time of output time t + N/2; at q = 1 this is the original formula
    const nominal = this.t + (N / 2) * q - N * r / 2;
    if (this.prev === null || Math.abs(r - 1) < 1e-6 && Math.abs(this.prev + this.H * r - nominal) < 0.5) return nominal;
    const want = this.prev + this.H * r;        // the natural continuation of the last grain
    const S = this.SEARCH, M = this.CMP, step = 8;
    // reference: the last grain's continuation
    const ref = new Float32Array(M / step);
    let re = 0;
    for (let j = 0; j < ref.length; j++) { const v = this.mono(want + j * step * r); ref[j] = v; re += v * v; }
    if (re < 1e-9) return nominal;
    let best = 0, bestScore = -Infinity;
    const score = off => {
      let xy = 0, xx = 0;
      for (let j = 0; j < ref.length; j++) { const v = this.mono(nominal + off + j * step * r); xy += v * ref[j]; xx += v * v; }
      return (xx < 1e-9 ? -1 : xy / Math.sqrt(xx * re)) - 0.06 * Math.abs(off) / S; // prefer staying near the song time
    };
    for (let off = -S; off <= S; off += 4) { const sc = score(off); if (sc > bestScore) { bestScore = sc; best = off; } }
    for (let off = best - 3; off <= best + 3; off++) { if (off === best) continue; const sc = score(off); if (sc > bestScore) { bestScore = sc; best = off; } }
    return nominal + best;
  }
  grain(){
    const start = this.place(), r = this.ratio, N = this.N, w = this.win;
    for (let c = 0; c < this.ch.length; c++) {
      const acc = this.acc[c];
      for (let j = 0; j < N; j++) acc[(this.accPos + j) % acc.length] += w[j] * this.at(c, start + j * r);
    }
    this.prev = start; this.accN = N;
  }
  process(inputs, outputs){
    const out = outputs[0], n = out[0].length;
    if (!this.ch || !this.playing) { for (const o of out) o.fill(0); return true; }
    const nc = this.ch.length, L = this.acc[0].length;
    const q = (this.sr / sampleRate) * this.speed; // [dsp-test] tempo
    this.q = q;
    for (let i = 0; i < n; i++) {
      if (!this.loopOn && this.t >= this.len) { for (const o of out) o[i] = 0; if (!this.ended) { this.ended = true; this.playing = false; this.port.postMessage({type: 'ended'}); } continue; }
      if (this.accN <= this.N - this.H) this.grain(); // time for the next grain
      if (this.stopping) { this.vol -= 1 / (0.025 * sampleRate); if (this.vol <= 0) { this.vol = 0; this.playing = false; this.stopping = false; for (const o of out) o.fill(0, i); this.port.postMessage({type: 'time', sec: this.dispSec()}); break; } }
      else if (this.vol < 1) this.vol = Math.min(1, this.vol + 1 / (0.03 * sampleRate));
      for (let k = 0; k < out.length; k++) {
        const acc = this.acc[Math.min(k, nc - 1)];
        out[k][i] = acc[this.accPos] * this.vol;
      }
      for (let c = 0; c < nc; c++) this.acc[c][this.accPos] = 0;
      this.accPos = (this.accPos + 1) % L; this.accN--; this.t += q; // [dsp-test] was: this.t += this.sr / sampleRate;
    }
    if (currentTime - this.lastTick > 0.05) { this.lastTick = currentTime; this.port.postMessage({type: 'time', sec: this.dispSec()}); }
    return true;
  }
}
registerProcessor('wtc-pitch', WtcPitch);
