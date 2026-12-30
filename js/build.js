// From the files of the game to the CD.
import { readMedia } from './media.js';
import { loadProgram } from './exp.js';
import { makeVariables, makeFont } from './variables.js';
import { SONGS, SongConverter } from './songs.js';
import { makeIso } from './iso.js';

// The tables of addresses and the Saturn program belong to this ALLTYNEX.EXP and no other (SHA-256).
const PROGRAM = 'f3b029b22423611a05daae5cec65a8d387bb16ea60286b5c4aead062d2fcb4e1';
const SKIP = /\.(EUP|FMB|EXE|EXP|DOC|BAT|ICN)$/;

// list: [name, bytes] of what the player chose. assets: { program, font, variables }.
// step(text, part) tells how it goes, and may return a promise.
export async function buildDisc(list, assets, boot, step = () => {}) {
  await step('Reading your files', 0.05);
  const media = await readMedia(list);
  const found = [...media.keys()].find(n => /(^|\/)alltynex\.exp$/i.test(n));
  if (!found) throw new Error('ALLTYNEX.EXP is not there. Choose your copy of the FM Towns game: a ZIP, or the image of its disk.');
  const folder = found.slice(0, found.lastIndexOf('/') + 1), game = new Map();
  for (const [n, b] of media) if (n.startsWith(folder) && !n.slice(folder.length).includes('/')) game.set(n.slice(folder.length).toUpperCase(), b);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', game.get('ALLTYNEX.EXP')));
  if ([...hash].map(b => b.toString(16).padStart(2, '0')).join('') !== PROGRAM) throw new Error('This is another version of the game, or its ALLTYNEX.EXP is modified. The original one of 267,304 bytes is needed.');
  const missing = assets.files.filter(n => !game.has(n));
  if (missing.length) throw new Error(`Your copy is not complete. Missing: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`);

  await step('Unpacking the program', 0.2);
  const memory = loadProgram(game.get('ALLTYNEX.EXP')), out = new Map();
  for (const n of assets.files) if (!SKIP.test(n)) out.set(n, game.get(n));
  out.set('VARS.BIN', makeVariables(memory, assets.variables));
  out.set('FONT.BIN', makeFont(memory, assets.font));
  const songs = new SongConverter(n => game.get(n));
  for (const [i, n] of SONGS.entries()) {
    await step(`Converting the music (${i + 1} of ${SONGS.length})`, 0.3 + 0.6 * i / SONGS.length);
    out.set(n + '.SEQ', songs.convert(n));
  }
  await step('Writing the CD', 0.95);
  return makeIso(assets.program, out, boot);
}
