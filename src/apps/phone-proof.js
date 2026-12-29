// The proof of a problem on a phone: the screen with the marked place, the way there in plain sentences, and what Android wrote down.
const fs = require('fs');
const { PNG } = require('pngjs');
const { album, inside } = require('../web/pictures');
const { cut } = require('../proof');
const { spoken } = require('./adb');

const MARKS = 8; // places that are marked in one picture
const LARGE = 800; // dots across. A larger screen is kept at half its size, which is still finer than the report shows it

const read = new WeakMap(), image = (png) => read.get(png) || (read.set(png, PNG.sync.read(png)), read.get(png)); // each picture is unpacked only once

/** Apps can forbid pictures of their screens. Then everything below the bar with the clock is black. */
function black(png) {
  const { width, height, data } = image(png);
  for (let y = Math.round(height * 0.06); y < height * 0.94; y += 3) for (let x = 0; x < width; x += 3) { const i = (y * width + x) * 4; if (data[i] || data[i + 1] || data[i + 2]) return false; }
  return true;
}
function half(png) {
  const { width, height, data } = image(png), out = new PNG({ width: width >> 1, height: height >> 1 });
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) for (let c = 0; c < 4; c++) { const i = 8 * (y * width + x) + c; out.data[4 * (y * out.width + x) + c] = (data[i] + data[i + 4] + data[i + 4 * width] + data[i + 4 * width + 4]) >> 2; }
  return PNG.sync.write(out, { colorType: 2 });
}

/** Pictures of the phone for the report. size: of its screen in dots. Places are written down in the units of the app (dp), in which a finger needs 48. */
function phonePictures(outDir, size, density) {
  const book = album(outDir), files = new Map(), [across, along] = [...size].sort((a, b) => a - b);
  const facts = (png) => ({ wide: png.readUInt32BE(16) >= png.readUInt32BE(20), black: black(png), dots: Math.min(png.readUInt32BE(16), png.readUInt32BE(20)) });
  return {
    room: book.room, tidy: book.tidy,
    /** This picture is in the report anyway, so it is not kept twice. */
    has: (file, png) => { files.set(file, facts(png)); },
    /** What the report needs to show a view: { png, or the file of a picture that it has, boxes }. */
    view({ png, file, boxes = [] }) {
      const f = png ? facts(png) : files.get(file);
      if (!f || f.black) return {};
      if (png) { file = book.next('png'); fs.writeFileSync(book.at(file), f.dots > LARGE ? half(png) : png); file = book.once(file); }
      const whole = (f.wide ? [along, across] : [across, along]).map((v) => Math.round(v / density));
      return { picture: file, size: whole, marks: boxes.slice(0, MARKS).map(([a, b, c, d]) => inside([a, b, c - a, d - b].map((v) => v / density), whole)).filter(Boolean) };
    },
  };
}

const short = (text, max = 60) => cut(String(text).replace(/\s+/g, ' '), max);
/** One tap in words. A button without a name is called by what the code calls it. */
function tapOn({ label, nameless, low }) {
  const [, name, where] = label.match(/^([^]*?) \(((?:next to|top|middle|bottom) [^]*)\)$/) || [null, label, ''];
  return `${low ? 'Scroll down and tap' : 'Tap'} ${nameless ? `the button without a name (${short(name)}${where && `, ${short(where)}`})` : `"${short(name)}"${where && ` (${short(where)})`}`}`;
}
/** What was typed into the fields of a screen: [[name of the field, text]]. */
const filled = (l) => (l?.length ? [`Type ${l.slice(0, 3).map(([name, text]) => `${text} into "${short(name, 40)}"`).join(', ')}${l.length > 3 ? ', and fill in the other fields' : ''}`] : []);
/** The way to a screen from the start of the app. first: the screen that is open then. */
function wayTo(s, first) {
  const l = [];
  for (let x = s; x && !l.includes(x); x = x.via?.s) l.unshift(x);
  return [...(first && l[0] !== first ? [`Go to the screen ${l[0].page.url}`] : []), ...l.slice(0, -1).flatMap((x, i) => [...filled(x.typed), tapOn(l[i + 1].via.next)])];
}
/** Controls as Android describes them to other programs, for example to a screen reader. */
const controls = (list, density) => ({ name: 'Controls on this screen (adb shell uiautomator dump)', lines: list.slice(0, MARKS).map((n) => { const [a, b, c, d] = n.box; return ['', `<${n.type} resource-id="${n.id}" text="${short(n.text, 40)}" content-desc="${short(n.desc, 40)}">  ${Math.round((c - a) / density)} x ${Math.round((d - b) / density)} dp${n.inside.length && spoken(n) && !n.text && !n.desc ? `  (inside: "${short(spoken(n), 40)}")` : ''}`, 1]; }) });

module.exports = { phonePictures, image, tapOn, filled, wayTo, controls, short };
