// The program of the game (Phar Lap 386 "P3") as it is in memory.
import { u16, u32, ascii } from './media.js';

export function loadProgram(d) {
  if (ascii(d.subarray(0, 2)) !== 'P3' || u16(d, 2) !== 1) throw new Error('ALLTYNEX.EXP is not the program expected.');
  const raw = d.subarray(u32(d, 0x26), u32(d, 0x26) + u32(d, 0x2a)), memory = new Uint8Array(u32(d, 0x74));
  if (!(u16(d, 0x72) & 1)) { memory.set(raw); return memory; }
  // packed: a length, and that many bytes; or, with bit 15, a pattern to repeat until that length
  let out = 0;
  for (let i = 0; i + 2 <= raw.length && out < memory.length;) {
    const n = u16(raw, i) & 0x7fff, repeat = raw[i + 1] & 0x80;
    i += 2;
    if (!repeat) { memory.set(raw.subarray(i, i + n), out); i += n; }
    else {
      const size = raw[i++];
      if (size) for (let k = 0; k < n; k++) memory[out + k] = raw[i + k % size];
      i += size;
    }
    out += n;
  }
  return memory;
}
