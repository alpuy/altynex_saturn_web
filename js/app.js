import { buildDisc } from './build.js';
import { bootCode, fetchBootCode, makeCue } from './iso.js';
import { inflate } from './media.js';

const $ = id => document.getElementById(id);
let game = [], boot = null, busy = false, urls = [];

function say(message, error = false) { $('status').textContent = message; $('status').classList.toggle('error', error); }
function update() { $('make').disabled = busy || !game.length; }
const bytesOf = async file => new Uint8Array(await file.arrayBuffer());
function forget() { $('result').hidden = true; urls.forEach(URL.revokeObjectURL); urls = []; }

function chooseGame(files) {
  if (!files.length) return;
  game = [...files];
  $('game-name').textContent = game.length === 1 ? game[0].name : `${game.length} files`;
  $('drop').classList.add('ready');
  forget(); say(''); update();
}
async function chooseDisc(files) {
  if (!files.length) return;
  boot = null;
  $('disc-drop').classList.remove('ready');
  $('disc-name').textContent = 'Choose a disc image, or drop it here';
  try {
    boot = bootCode(await bytesOf(files[0].slice(0, 16 * 2352)));
    $('disc-name').textContent = files[0].name;
    $('disc-drop').classList.add('ready');
    say('');
  } catch (e) { say(e.message, true); }
  forget(); update();
}
function area(drop, input, choose) {
  input.addEventListener('change', () => choose(input.files));
  for (const t of ['dragenter', 'dragover']) drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); });
  for (const t of ['dragleave', 'drop']) drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); });
  drop.addEventListener('drop', e => choose(e.dataTransfer.files));
}
area($('drop'), $('game'), chooseGame);
area($('disc-drop'), $('disc'), chooseDisc);

async function get(name) {
  const r = await fetch('data/' + name);
  if (!r.ok) throw new Error(`Could not load ${name} from this page. Reload it and try again.`);
  return new Uint8Array(await r.arrayBuffer());
}
async function getBoot() {
  if (boot) return boot;
  try { return await fetchBootCode(); } catch (e) {
    console.error(e);
    $('own-disc').hidden = false;
    throw new Error("The Saturn's boot code could not be downloaded from GitHub. Try again later, or choose the image of any Saturn disc above.");
  }
}
$('form').addEventListener('submit', async e => {
  e.preventDefault();
  if ($('make').disabled) return;
  busy = true; update(); forget();
  $('progress').hidden = false;
  const step = async (text, part) => {
    say(text + '…');
    $('progress').firstElementChild.value = part;
    await new Promise(r => setTimeout(r));          // let the page be drawn
  };
  try {
    await step('Loading', 0);
    const [program, font, tables, start] = await Promise.all([get('program.bin'), get('font24.bin').then(inflate), get('tables.json'), getBoot()]);
    const list = await Promise.all(game.map(async f => [f.name, await bytesOf(f)]));
    const iso = await buildDisc(list, { program, font, ...JSON.parse(new TextDecoder().decode(tables)) }, start, step);
    for (const [id, data] of [['iso', iso], ['cue', makeCue('Alltynex.iso')]]) {
      urls.push($(id).href = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' })));
    }
    $('result').hidden = false;
    say('Your CD is ready.');
  } catch (error) {
    console.error(error);
    say(error.message, true);
  }
  $('progress').hidden = true;
  busy = false; update();
});
