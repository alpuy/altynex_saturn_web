// A Saturn CD (ISO 9660, everything in the root folder, the program first).
// The same as saturn/tools/make_iso.py.
import { ascii, join } from './media.js';
const SECTOR = 2048, LOAD = 0x06004000, BOOT = 16 * SECTOR;
const bytes = s => Uint8Array.from(s, c => c.charCodeAt(0));
const text = (s, n) => bytes(s.padEnd(n).slice(0, n));
const le = (v, n) => Array.from({ length: n }, (_, i) => Math.floor(v / 2 ** (8 * i)) & 255);
const be = (v, n) => le(v, n).reverse();
const both = (v, n) => [...le(v, n), ...be(v, n)];
const pad = b => join([b, new Uint8Array((SECTOR - b.length % SECTOR) % SECTOR)]);
const DATE = [126, 1, 1, 0, 0, 0, 0];   // always the same, so that the image is too

function record(name, sector, size, folder = false) {
  const b = [...both(sector, 4), ...both(size, 4), ...DATE, folder ? 2 : 0, 0, 0, ...both(1, 2), name.length, ...name];
  if (name.length % 2 === 0) b.push(0);
  return Uint8Array.from([b.length + 2, 0, ...b]);
}

// The boot code that every Saturn disc has (the first 32 KB), out of an image of one.
export function bootCode(d) {
  if (ascii(d.subarray(16, 31)) === 'SEGA SEGASATURN')      // sectors of 2352
    d = join(Array.from({ length: 16 }, (_, i) => d.subarray(16 + i * 2352, 16 + i * 2352 + SECTOR)));
  if (ascii(d.subarray(0, 15)) !== 'SEGA SEGASATURN' || d.length < BOOT)
    throw new Error('That is not the image of a Saturn disc (use its first .bin, .iso or .img file).');
  return d.slice(0, BOOT);
}
// The same code without a disc. This site does not have it: it comes from GitHub, out of libyaul,
// an open development kit for the Saturn. Always the same version, and checked.
const KIT = 'https://raw.githubusercontent.com/yaul-org/libyaul/e509124d99ac36bda2ea4149b817cecd19068277/libyaul/ip/blobs/';
const KIT_FILES = ['sys_sec', 'sys_arej', 'sys_aret', 'sys_areu', 'sys_aree', 'sys_init'];
const KIT_SUM = 'c679f2981247da6638f5b0b162b9c3acfa6091494c05563618b9457569947fdf';
export async function fetchBootCode() {
  const code = join(await Promise.all(KIT_FILES.map(async name => {
    const r = await fetch(KIT + name + '.bin');
    if (!r.ok) throw new Error(`${name}.bin: ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  })));
  const sum = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', code)), b => b.toString(16).padStart(2, '0')).join('');
  if (sum !== KIT_SUM) throw new Error('not the expected boot code');
  const boot = new Uint8Array(BOOT);
  boot.set(be(0x1800, 4), 0xe0);
  boot.set(code, 0x100);
  // what it runs next: jump to the address of the program, kept at f0 (the start is at 06002000)
  boot.set([0xd1, 0x01, 0x61, 0x12, 0x41, 0x2b, 0x00, 0x09, ...be(0x060020f0, 4)], 0x100 + code.length);
  return boot;
}
function makeStart(boot) {
  const head = join([text('SEGA SEGASATURN', 16), text('HOMEBREW', 16), text('ALLTYNEX', 10), text('V1.000', 6),
    text('20260101', 8), text('CD-1/1', 8), text('JTUE', 16), text('J', 16), text('ALLTYNEX', 112), new Uint8Array(16),
    boot ? boot.subarray(0xe0, 0xf0) : Uint8Array.from([...be(0x1800, 4), ...new Array(12).fill(0)]),
    Uint8Array.from([...be(LOAD, 4), ...new Array(12).fill(0)])]);
  const out = new Uint8Array(BOOT);
  if (boot) out.set(boot);
  out.set(head);
  return out;
}

// files: a Map from name to bytes, without the program. boot: from bootCode(), or null.
export function makeIso(program, files, boot) {
  const list = [['0GAME.BIN', program], ...[...files].sort((a, b) => a[0] < b[0] ? -1 : 1)];
  const names = list.map(([n]) => bytes(n + ';1')), SELF = [0], UP = [1];
  let room = SECTOR, sectors = 1;
  for (const n of [SELF, SELF, ...names]) {
    const size = record(n, 0, 0).length;
    if (size > room) { room = SECTOR; sectors++; }
    room -= size;
  }
  const root = 20, first = root + sectors;
  const entries = [record(SELF, root, sectors * SECTOR, true), record(UP, root, sectors * SECTOR, true)], body = [];
  let at = first;
  list.forEach(([, data], i) => {
    entries.push(record(names[i], at, data.length));
    body.push(pad(data));
    at += Math.ceil(data.length / SECTOR);
  });
  const folder = new Uint8Array(sectors * SECTOR);
  let o = 0;
  for (const e of entries) {
    if (o % SECTOR + e.length > SECTOR) o = Math.ceil(o / SECTOR) * SECTOR;
    folder.set(e, o); o += e.length;
  }
  const total = at + 150;               // some drives do not like to read near the end
  const spaces = n => text('', n), long = bytes('2026010100000000\0'), none = bytes('0'.repeat(16) + '\0');
  const volume = join([bytes('\x01CD001\x01\0'), text('SEGA SEGASATURN', 32), text('ALLTYNEX', 32), new Uint8Array(8),
    both(total, 4), new Uint8Array(32), both(1, 2), both(1, 2), both(SECTOR, 2), both(10, 4), le(18, 4), le(0, 4), be(19, 4), be(0, 4),
    record(SELF, root, sectors * SECTOR, true), text('ALLTYNEX', 128), spaces(384), spaces(111), long, long, none, none, bytes('\x01\0')]);
  const image = new Uint8Array(total * SECTOR);
  image.set(join([makeStart(boot), pad(volume), pad(bytes('\xffCD001\x01')),
    pad(Uint8Array.from([1, 0, ...le(root, 4), ...le(1, 2), 0, 0])), pad(Uint8Array.from([1, 0, ...be(root, 4), ...be(1, 2), 0, 0])),
    folder, ...body]));
  return image;
}
export const makeCue = name => `FILE "${name}" BINARY\n  TRACK 01 MODE1/2048\n    INDEX 01 00:00:00\n`;
