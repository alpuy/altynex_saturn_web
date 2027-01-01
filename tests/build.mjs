// node tests/build.mjs GAME.zip OUTPUT.iso [SATURN_DISC]     the same as the page does
import { readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { buildDisc } from '../js/build.js';
import { bootCode, fetchBootCode } from '../js/iso.js';
import { inflate } from '../js/media.js';
const [game, out, disc] = process.argv.slice(2), at = n => new URL('../data/' + n, import.meta.url);
const read = async n => new Uint8Array(await readFile(n));
const tables = JSON.parse(await readFile(at('tables.json')));
const assets = { ...tables, program: await read(at('program.bin')), font: await inflate(await read(at('font24.bin'))) };
const iso = await buildDisc([[basename(game), await read(game)]], assets, disc ? bootCode(await read(disc)) : await fetchBootCode(), t => console.log(t));
await writeFile(out, iso);
console.log(iso.length, 'bytes');
