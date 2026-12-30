// The songs (EUP) as the Saturn port plays them (SEQ): a player goes through each
// one, and what it asks the sound chips is written down. This is
// alltynex/port/music.c with the logging of saturn/tools/convert.c.
export const SONGS = ['STAGE_1A', 'STAGE_1B', 'BOS_01_A', 'STAGE_2A', 'STAGE_2B', 'BOS_02_A', 'STAGE_3A', 'STAGE_3B', 'BOS_03_A',
  'BOS_03_B', 'STAGE_4A', 'STAGE_4B', 'STAGE_5A', 'STAGE_5B', 'BOS_05_A', 'BOS_05_B', 'BOS_05_C', 'AL_OVER', 'ALERT', 'NAME', 'OP_1', 'STAFF'];
const TRACKS = 32, CHANNELS = 16, VOICES = 14, GATES = 64, NOTES = 0x806;
const NOTE_TICKS = [384, 192, 128, 96, 64, 48, 32, 24, 0, 0, 0, 0, 0, 0, 0, 0];
const s8 = v => v << 24 >> 24;

export class SongConverter {
  constructor(file) {                   // file(name) gives the bytes of a file, or undefined
    this.file = file;
    this.instruments = new Uint8Array(128 * 48);
    this.note = new Uint8Array(VOICES); this.held = new Uint8Array(VOICES); this.pedal = new Uint8Array(CHANNELS);
    this.tracks = Array.from({ length: TRACKS }, (_, i) => ({ internal: i < 16, channel: i & 15, louder: 0, transpose: 0 }));
    this.gates = Array.from({ length: GATES }, () => ({ status: 0 }));
    this.gatesUsed = this.tickPart = 0;
    this.playing = this.paused = this.ending = false;
    this.events = [];
    this.setTempo(90);
  }

  // ---- what the sound chips are asked for
  log(call, channel, high, low) {
    let wait = Math.floor(this.now / 1000 + 0.5) - this.last;
    for (; wait > 60000; wait -= 60000) { this.last += 60000; this.events.push(0xea, 0x60, 0, 0, 0, 0); }
    this.last += wait;
    this.events.push(wait >> 8, wait & 255, call, channel, high & 255, low & 255);
  }
  program(channel, n) {
    n &= 127;
    if (channel < 6) {
      if (!this.used.includes(n)) this.used.push(n);
      n = this.used.indexOf(n);
    }
    this.log(4, channel, n, 0);
  }

  // ---- voices: channels 0-5 play FM and 6-13 samples
  channelOf(v) { return v < 6 ? v : 0x40 + v - 6; }
  release(v) { this.note[v] = this.held[v] = 0; this.log(2, this.channelOf(v), 0, 0); }
  noteOff(c, note) {
    if (c >= VOICES || this.held[c] || this.note[c] !== note) return;
    if (this.pedal[c]) this.held[c] = 1; else this.release(c);
  }
  noteOn(c, note, velocity) {
    if (!velocity) { this.noteOff(c, note); return; }
    if (c >= VOICES || !note) return;
    if (this.note[c]) this.log(2, this.channelOf(c), 0, 0);
    this.note[c] = note; this.held[c] = 0;
    this.log(1, this.channelOf(c), note, velocity);
  }
  control(c, what, value) {
    if (what === 0x40) {
      this.pedal[c] = value >= 0x40 ? 1 : 0;
      if (!this.pedal[c] && c < VOICES && this.held[c]) this.release(c);
      return;
    }
    if (c >= VOICES) return;
    if (what === 7) this.log(8, this.channelOf(c), 0, value & 127);
    if (what === 10) this.log(3, this.channelOf(c), 0, value & 127);
  }
  midi(status, a, b) {
    const c = status & 15;
    const bend = v => this.log(7, this.channelOf(c), v >> 8, v);
    switch (status >> 4) {
      case 0x8: this.noteOff(c, a); break;
      case 0x9: this.noteOn(c, a, b); break;
      case 0xb: this.control(c, a, b); break;
      case 0xc: if (c < VOICES) { this.program(this.channelOf(c), a); bend(0); } break;
      case 0xe: if (c < VOICES) bend((a | b << 7) - 0x2000); break;
    }
  }

  // ---- tracks, and notes that wait for their end
  send(track, status, a, b) {
    const t = this.tracks[track];
    if (t.internal) this.midi(t.channel < CHANNELS ? status & 0xf0 | t.channel : status, a, b);
  }
  endNote(internal, status, note, velocity) {
    if (velocity) status &= 0x8f;
    if (internal) this.midi(status, note, velocity);
  }
  endGate(g) {
    const status = g.status;
    g.status = 0; this.gatesUsed--;
    this.endNote(g.internal, status, g.note, g.velocity);
  }
  endAllNotes() { for (const g of this.gates) if (this.gatesUsed && g.status) this.endGate(g); }
  countGates() {
    for (const g of this.gates) if (this.gatesUsed && g.status) {
      g.time = g.time - 1 & 0xffff;
      if (!g.time) this.endGate(g);
    }
  }
  addGate(track, status, note, velocity, time) {
    const t = this.tracks[track], g = this.gates.find(x => !x.status);
    if (t.channel < CHANNELS) status = status & 0xf0 | t.channel;
    if (!g) { this.endNote(t.internal, status, note, velocity); return; }
    Object.assign(g, { status, internal: t.internal, note: note & 255, velocity, time: time || 1 });
    this.gatesUsed++;
  }

  // ---- time
  setTempo(perMinute) {
    let step = 0x10, period = Math.trunc(0x87be / (Math.min(perMinute, 500) + 30));
    while (period <= 0x7d) { period *= 2; step *= 2; }
    while (period >= 0x180) { period >>= 1; step >>= 1; }
    this.ticksPerCall = step;
    this.period = this.left = (period - 2) * 18;
  }
  runTimer(us) {
    for (this.left -= us; this.left <= 0; this.left += this.period) {
      this.tickPart += this.ticksPerCall;
      let ticks = this.tickPart >> 4;
      this.tickPart &= 15;
      if (this.playing && !this.paused) while (ticks-- > 0 && this.playing) this.nextTick();
    }
  }
  nextTick() {
    if (++this.tick >= ((this.beats & 15) + 1) * NOTE_TICKS[this.beats >> 4 & 15]) { this.bar++; this.tick = 0; }
    this.countGates();
    this.playEvents();
    if (this.ending && !this.gatesUsed) this.stop();
  }

  // ---- events: 6 bytes: what, track, time in the bar (2 of 7 bits), data
  next() { this.at += 6; if (this.at >= this.size) this.at = 0; }
  playNote() {
    const e = i => this.song[this.at + i], track = e(1), status = e(0);
    if (track >= TRACKS) return false;
    const t = this.tracks[track];
    let note = e(4);
    if (t.transpose) {
      note = (note & 127) + t.transpose;
      while (note > 127) note -= 12;
      while (note < 0) note += 12;
    }
    this.send(track, status, note, Math.max(1, Math.min(127, (e(5) & 127) + t.louder)));
    this.next();                        // the length is in the next one
    if (e(0) === 0xfe || e(0) === 0xfd) return true;
    this.addGate(track, status, note, e(5), e(1) & 15 | (e(2) & 15) << 4 | (e(3) & 15) << 8 | (e(4) & 15) << 12);
    return false;
  }
  playEvent() {
    const e = i => this.song[this.at + i], status = e(0), track = e(1);
    if (status >= 0xf0) {
      if (status === 0xf0) {
        if (track < TRACKS) for (;;) {
          this.next();
          if (this.song.subarray(this.at, this.at + 6).some(v => v >= 0x80 && v !== 0xff)) break;
        }
      } else if (status === 0xf2) { this.eventBar++; this.beats = track; }
      else if (status === 0xf8) this.setTempo(e(4) & 127 | e(5) << 7);
      else if (status === 0xfc && track < TRACKS) {
        if (e(4) === 1) this.tracks[track].internal = e(5) >> 4 === 15;
        if (e(4) === 2) this.tracks[track].channel = e(5);
      }
    } else if (status >> 4 === 9) return this.playNote();
    else if (track < TRACKS) this.send(track, status, e(4), e(5));
    return false;
  }
  playEvents() {
    for (;;) {
      const status = this.song[this.at];
      if (status === 0xff || status === 0xf7) { this.next(); continue; }
      if (status < 0x90) { this.ending = true; this.endAllNotes(); return; }
      if (this.eventBar > this.bar) return;
      if (this.eventBar === this.bar && (this.song[this.at + 2] & 127 | this.song[this.at + 3] << 7) > this.tick) return;
      if (status === 0xfe || status === 0xfd || this.playEvent()) {
        if (this.song[this.at] === 0xfd) this.paused = true; else this.ending = true;
        return;
      }
      this.next();
    }
  }
  stop() {
    if (!this.playing) return;
    this.playing = this.ending = false;
    this.endAllNotes();
    this.tracks.forEach((t, i) => {     // release the pedals
      if (t.channel < CHANNELS) this.send(i, 0xb0, 0x40, 0);
      else for (let c = 0; c < CHANNELS; c++) if (t.internal) this.midi(0xb0 | c, 0x40, 0);
    });
  }

  convert(name) {
    const eup = this.file(name + '.EUP');
    if (!eup || eup.length <= NOTES) throw new Error(`${name}.EUP is missing.`);
    let bank = '';                      // FM instruments: the file named in the song
    for (let i = 0x6e2; i < 0x6ea && eup[i]; i++) bank += String.fromCharCode(eup[i]);
    const fmb = bank && this.file(bank.toUpperCase() + '.FMB');
    if (fmb) this.instruments.set(fmb.subarray(8, 8 + 48 * Math.min(128, Math.floor((fmb.length - 8) / 48))));
    const signed = (at, i) => { const v = s8(eup[at + i]); return v >= -40 && v <= 40 ? v : null; };
    this.tracks.forEach((t, i) => { t.louder = signed(0x394, i) ?? t.louder; t.transpose = signed(0x3b4, i) ?? t.transpose; });
    this.setTempo(eup[0x805]);
    this.size = eup.length - NOTES;
    this.song = new Uint8Array(this.size + 6);
    this.song.set(eup.subarray(NOTES));
    this.now = this.last = this.at = 0;
    this.events = []; this.used = [];
    this.beats = eup[0x804];
    this.eventBar = this.bar = this.tick = 0;
    this.playing = true;
    while (this.playing) {
      this.runTimer(1000);
      this.now += 1000;
      if (this.now > 900e6) throw new Error(`${name}.EUP does not end.`);
    }
    this.log(0, 0, 0, 0);
    const out = new Uint8Array(12 + this.events.length + this.used.length * 48), view = new DataView(out.buffer);
    out.set([0x53, 0x45, 0x51, 0x31]);  // "SEQ1"
    view.setUint32(4, this.events.length / 6); view.setUint32(8, this.used.length);
    out.set(this.events, 12);
    this.used.forEach((n, i) => out.set(this.instruments.subarray(n * 48, n * 48 + 48), 12 + this.events.length + i * 48));
    return out;
  }
}
