// WAV estéreo de 16 bits a partir de dois canais Float32.
export function encodeWav(left, right, sampleRate) {
  const n = left.length;
  const buf = new ArrayBuffer(44 + n * 4);
  const v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 4, true);
  const c = (x) => Math.round(Math.max(-1, Math.min(1, x)) * 0x7fff);
  for (let i = 0, o = 44; i < n; i++, o += 4) { v.setInt16(o, c(left[i]), true); v.setInt16(o + 2, c(right[i]), true); }
  return new Blob([buf], { type: 'audio/wav' });
}
