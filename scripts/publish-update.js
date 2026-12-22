// Fills update/ with the files the installed app downloads to update itself.
// Run after editing web/index.html (and bumping APP_V in it), then commit and push.
// `files` in version.json is what an update must download before it can start: keep it short, because pages up to v4 fetch it one file at a time with no retry.
// The pictures are not in it. They are published twice: in packs, which the app stores on the phone, and singly, which it shows until then.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..'), www = path.join(root, 'www'), out = path.join(root, 'update');
require('./prepare-www.js');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'update.config.json'), 'utf8'));
const html = fs.readFileSync(path.join(www, 'index.html'), 'utf8');
const v = +(/const APP_V=(\d+);/.exec(html) || [])[1];
if (!v) throw new Error('APP_V not found');
const gradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
const apkCode = +(/versionCode\s+(\d+)/.exec(gradle) || [])[1];
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const keepApk = path.join(out, 'tamarini.apk'), oldApk = fs.existsSync(keepApk) ? fs.readFileSync(keepApk) : null;
fs.rmSync(out, { recursive: true, force: true });
const files = [];
for (const f of walk(www)) {
  const rel = path.relative(www, f).split(path.sep).join('/');
  if (/^(cordova|cordova_plugins)\.js$|^capacitor\.config\.json$/.test(rel)) continue;
  const buf = fs.readFileSync(f);
  fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
  fs.writeFileSync(path.join(out, rel), buf);
  if (!rel.startsWith('img/')) files.push({ p: rel, h: crypto.createHash('sha256').update(buf).digest('hex'), s: buf.length });
}
fs.mkdirSync(path.join(out, 'packs'));
const packs = require('./packs.js')(path.join(www, 'img'));
for (const k of packs) fs.writeFileSync(path.join(out, k.p), k.buf);
const apkSrc = path.join(root, 'android/app/build/outputs/apk/release/app-release.apk');
if (fs.existsSync(apkSrc)) fs.copyFileSync(apkSrc, keepApk); else if (oldApk) fs.writeFileSync(keepApk, oldApk);
const notes = process.argv.slice(2).join(' ');
const manifest = { v, native: cfg.minNative || 1, apkCode, apk: 'tamarini.apk', notes, files };
fs.writeFileSync(path.join(out, 'version.json'), JSON.stringify(manifest, null, 1) + '\n');
console.log(`update/ ready: page v${v}, needs app build ${manifest.native}, apk build ${apkCode}, ${files.length} files (${(files.reduce((a, f) => a + f.s, 0) / 1e6).toFixed(1)} MB), ${packs.length} picture packs`);
