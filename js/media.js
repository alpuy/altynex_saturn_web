// Files out of what the player gives: a ZIP, a hard disk or floppy image of the
// FM Towns, a CD image, or the loose files of the game.
const u16 = (b, o) => b[o] | b[o + 1] << 8;
const u32 = (b, o) => (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0;
const ascii = b => String.fromCharCode(...b);
export { u16, u32, ascii };

export async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export const isZip = b => u32(b, 0) === 0x04034b50;
async function readZip(b) {
  let end = b.length - 22;
  while (end >= 0 && u32(b, end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('The ZIP file is damaged or incomplete.');
  const files = new Map();
  for (let i = 0, at = u32(b, end + 16), n = u16(b, end + 10); i < n; i++) {
    if (u32(b, at) !== 0x02014b50) throw new Error('The ZIP file is damaged.');
    const flags = u16(b, at + 8), method = u16(b, at + 10), packed = u32(b, at + 20), size = u32(b, at + 24);
    const nameLength = u16(b, at + 28), local = u32(b, at + 42);
    const name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + u16(b, at + 30) + u16(b, at + 32);
    if (name.endsWith('/')) continue;
    if (flags & 1) throw new Error('The ZIP file has a password: extract it first.');
    const from = local + 30 + u16(b, local + 26) + u16(b, local + 28);
    const raw = b.subarray(from, from + packed);
    if (method !== 0 && method !== 8) throw new Error(`"${name}" uses an unknown ZIP method (${method}): extract it first.`);
    const data = method ? await inflate(raw) : raw;
    if (data.length !== size) throw new Error(`"${name}" is damaged in the ZIP.`);
    files.set(name, data);
  }
  return files;
}

// A FAT12 or FAT16 volume that starts at "base"; null if there is none.
function readFat(d, base) {
  if (base + 64 > d.length) return null;
  const sector = u16(d, base + 11), perCluster = d[base + 13], reserved = u16(d, base + 14), copies = d[base + 16];
  const rootEntries = u16(d, base + 17), total = u16(d, base + 19) || u32(d, base + 32), fatSize = u16(d, base + 22);
  if (![128, 256, 512, 1024, 2048, 4096].includes(sector) || !perCluster || perCluster & (perCluster - 1) ||
      copies < 1 || copies > 4 || !reserved || !fatSize || !rootEntries) return null;
  const fat = base + reserved * sector, root = fat + copies * fatSize * sector;
  let data = root + rootEntries * 32;
  data += (sector - (data - base) % sector) % sector;
  const cluster = sector * perCluster, clusters = Math.floor((total - Math.floor((data - base) / sector)) / perCluster);
  const wide = clusters >= 4085;
  const next = c => {
    if (wide) return u16(d, fat + c * 2);
    const v = u16(d, fat + (c * 3 >> 1));
    return c & 1 ? v >> 4 : v & 0xfff;
  };
  const chain = c => {
    const parts = [], seen = new Set();
    while (c >= 2 && c < clusters + 2 && !seen.has(c)) {
      seen.add(c);
      const o = data + (c - 2) * cluster;
      parts.push(d.subarray(o, o + cluster));
      c = next(c);
    }
    return join(parts);
  };
  const files = new Map();
  const folder = (raw, prefix, depth) => {
    for (let o = 0; o + 32 <= raw.length && raw[o]; o += 32) {
      if (raw[o] === 0xe5 || raw[o + 11] & 8 || raw[o] === 0x2e) continue;
      const name = ascii(raw.subarray(o, o + 8)).trimEnd(), ext = ascii(raw.subarray(o + 8, o + 11)).trimEnd();
      const full = prefix + (ext ? name + '.' + ext : name).replace(/[/\\]/g, '_'), first = u16(raw, o + 26);
      if (raw[o + 11] & 0x10) { if (depth < 16) folder(chain(first), full + '/', depth + 1); }
      else files.set(full, chain(first).slice(0, u32(raw, o + 28)));
    }
  };
  folder(d.subarray(root, root + rootEntries * 32), '', 0);
  return files;
}

export function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

function readIso(d, sector, skip) {
  const read = (lba, n) => {
    const parts = [];
    for (let i = 0; i * 2048 < n; i++) parts.push(d.subarray((lba + i) * sector + skip, (lba + i) * sector + skip + 2048));
    return join(parts).slice(0, n);
  };
  const files = new Map();
  const folder = (lba, size, prefix, depth) => {
    const raw = read(lba, size);
    for (let o = 0; o < raw.length;) {
      if (!raw[o]) { o = (Math.floor(o / 2048) + 1) * 2048; continue; }
      const name = raw.subarray(o + 33, o + 33 + raw[o + 32]), at = u32(raw, o + 2), n = u32(raw, o + 10);
      if (name.length > 1 || name[0] > 1) {
        const full = prefix + ascii(name).split(';')[0].replace(/\.$/, '').replace(/\//g, '_');
        if (raw[o + 25] & 2) { if (depth < 16) folder(at, n, full + '/', depth + 1); }
        else files.set(full, read(at, n));
      }
      o += raw[o];
    }
  };
  const volume = read(16, 2048);
  folder(u32(volume, 158), u32(volume, 166), '', 0);
  return files;
}

function readImage(d) {
  for (const [sector, skip] of [[2048, 0], [2352, 16], [2352, 24]]) {
    const o = 16 * sector + skip + 1;
    if (d.length > o + 5 && ascii(d.subarray(o, o + 5)) === 'CD001') return readIso(d, sector, skip);
  }
  if (ascii(d.subarray(0, 4)) === 'IPL4') {                 // hard disk: 48 bytes for each partition
    const all = new Map();
    for (let o = 0x220, k = 0; o < 0x400; o += 48, k++) {
      const start = u32(d, o + 2);
      const files = start ? readFat(d, start * 512) : null;
      if (files) for (const [n, b] of files) all.set(`disk${k}/${n}`, b);
    }
    return all;
  }
  return readFat(d, 0);
}

// list: [name, bytes] of each file chosen. Returns a Map with all the files inside them.
export async function readMedia(list) {
  const out = new Map();
  for (const [name, bytes] of list) {
    if (isZip(bytes)) {
      for (const [n, b] of await readMedia([...await readZip(bytes)])) out.set(n, b);
      continue;
    }
    let inner = null;
    if (bytes.length > 300000) try { inner = readImage(bytes); } catch { /* it is something else */ }
    if (inner?.size) for (const [n, b] of inner) out.set(`${name}/${n}`, b);
    else out.set(name, bytes);
  }
  return out;
}
