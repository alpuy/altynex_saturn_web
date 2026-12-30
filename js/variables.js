// VARS.BIN: the first values of the variables of the game, for a big endian machine.
// table: [address, size, kinds of number (b = 8 bits, h = 16, i = 32)] of each one.
export function makeVariables(memory, table) {
  const out = [];
  const put32 = v => out.push(v >>> 24, v >>> 16 & 255, v >>> 8 & 255, v & 255);
  for (const [address, size, fields] of table) {
    const p = memory.subarray(address, address + size);
    if (p.length !== size) throw new Error('ALLTYNEX.EXP is another version of the game.');
    if (p.every(v => !v)) { put32(0); continue; }
    put32(size);
    for (let i = 0, k = 0; i < size; k = (k + 1) % fields.length) {
      const n = fields[k] === 'i' ? 4 : fields[k] === 'h' ? 2 : 1;
      for (let j = n; j-- > 0;) out.push(p[i + j]);
      i += n;
    }
    while (out.length & 3) out.push(0);
  }
  return Uint8Array.from(out);
}

// FONT.BIN: the letters that the story and the staff roll use.
const TEXTS = [[0x3e700, 29], [0x3c4a8, 0x4f], [0x3c20c, 6]], LINE = 0x56, GLYPH = 72;
function glyphAt(code) {                // place in the font of a Shift-JIS code; -1 = none
  if (code < 0x100) return /[0-9A-Za-z]/.test(String.fromCharCode(code)) ? 2 * 94 + code - 0x21 : -1;
  const hi = code >> 8, lo = code & 255, row = (hi - (hi < 0xa0 ? 0x81 : 0xc1)) * 2;
  return lo >= 0x9f ? (row + 1) * 94 + lo - 0x9f : row * 94 + lo - 0x40 - (lo > 0x7f ? 1 : 0);
}
export function makeFont(memory, font) {
  const codes = new Set();
  for (const [at, lines] of TEXTS) for (let i = 0; i < lines; i++) {
    const o = at + i * LINE, length = memory[o + 4] | memory[o + 5] << 8;
    for (let k = o + 6; k < o + 6 + length; k++) {
      let c = memory[k];
      if ((c >= 0x81 && c <= 0x9f || c >= 0xe0 && c <= 0xfc) && k + 1 < o + 6 + length) c = c << 8 | memory[++k];
      codes.add(c);
    }
  }
  const found = [];
  for (const c of [...codes].sort((a, b) => a - b)) {
    const g = glyphAt(c), dots = g < 0 ? [] : font.subarray(g * GLYPH, (g + 1) * GLYPH);
    if (dots.length === GLYPH && dots.some(v => v)) found.push([c, dots]);
  }
  const out = new Uint8Array(2 + found.length * (2 + GLYPH)), view = new DataView(out.buffer);
  view.setUint16(0, found.length);
  found.forEach(([c, dots], i) => { view.setUint16(2 + i * 2, c); out.set(dots, 2 + found.length * 2 + i * GLYPH); });
  return out;
}
