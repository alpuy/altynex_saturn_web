# Alltynex for Sega Saturn (beta)

A page that makes the CD image of the Sega Saturn port of *Alltynex* (FM Towns, 1996) from your own copy of the game: **https://alpuy.github.io/altynex_saturn_web/**

Everything is done by JavaScript in your browser. Nothing is uploaded, and the game is not here.

**Found a bug?** [Report it](https://github.com/alpuy/altynex_saturn_web/issues/new/choose). Reports from real consoles are especially welcome.

Only one version of the game works: the one whose `ALLTYNEX.EXP` is 267,304 bytes. The page checks it before making the CD.

## Files

| File | What it does |
|---|---|
| `js/media.js` | reads ZIP files, FM Towns disk images and CD images |
| `js/exp.js` | unpacks the original program |
| `js/variables.js` | first values of the variables, and the letters used |
| `js/songs.js` | converts the music |
| `js/iso.js` | writes the CD |
| `data/` | the Saturn program, the jiskan24 font of X.Org and tables of addresses, written by `saturn/tools/make_web.py` of the port |
| `data/boot.bin` | the boot code that the console requires, the same on every Saturn disc. It is Sega's, taken from [libyaul](https://github.com/yaul-org/libyaul/tree/e509124d99ac36bda2ea4149b817cecd19068277/libyaul/ip/blobs) |

No build step: any web server on this folder will do, such as `python3 -m http.server`. The same from the command line, with Node 20 or later:

    node tests/build.mjs GAME.zip Alltynex.iso
