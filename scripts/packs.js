// The exercise pictures in packs of a dozen: the installed app downloads them a pack at a time, so an interrupted download loses little.
// The grouping goes by number, thumbnails first; a changed picture changes only its own pack.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const PER = 12;
module.exports = img => {
  const n = f => +/(\d+)\.webp$/.exec(f)[1], all = fs.readdirSync(img).filter(f => /^[ta]\d+\.webp$/.test(f)).sort((a, b) => n(a) - n(b));
  if (all.length !== fs.readdirSync(img).length) throw new Error('unexpected file in ' + img);
  const out = [];
  for (const kind of ['t', 'a']) {
    const fsOf = all.filter(f => f[0] === kind);
    for (let i = 0; i < fsOf.length; i += PER) {
      const part = fsOf.slice(i, i + PER).map(f => [f, fs.readFileSync(path.join(img, f))]), buf = Buffer.concat(part.map(x => x[1]));
      const h = crypto.createHash('sha256').update(buf).digest('hex');
      out.push({ p: `packs/${h.slice(0, 16)}.bin`, h, s: buf.length, f: part.map(x => ['img/' + x[0], x[1].length]), buf });
    }
  }
  return out;
};
