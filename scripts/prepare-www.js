// Builds www/ for the APK: the app page, its exercise data and pictures, the PDF plan reader, and local copies of its fonts, so it works with no internet.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), www = path.join(root, 'www'), web = path.join(root, 'web'), nm = path.join(root, 'node_modules');
fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www, { recursive: true });
fs.cpSync(path.join(web, 'img'), path.join(www, 'img'), { recursive: true });
fs.cpSync(path.join(web, 'lib'), path.join(www, 'lib'), { recursive: true });
fs.copyFileSync(path.join(web, 'ex.json'), path.join(www, 'ex.json'));
// what is in each picture pack (see packs.js)
fs.writeFileSync(path.join(www, 'media.json'), JSON.stringify(require('./packs.js')(path.join(web, 'img')).map(({ p, h, s, f }) => ({ p, h, s, f }))) + '\n');
// Readex Pro, the page's typeface: unicode ranges as @fontsource publishes them. The font files go inside fonts.css, so an update is one file and not thirteen.
const css = fs.readFileSync(path.join(nm, '@fontsource/readex-pro/400.css'), 'utf8');
const range = sub => { const m = new RegExp(`readex-pro-${sub}-400-normal\\.woff2[\\s\\S]*?unicode-range:\\s*([^;}]+)`).exec(css); if (!m) throw new Error('range ' + sub); return m[1].trim(); };
const faces = [];
for (const sub of ['arabic', 'latin-ext', 'latin']) {
  const r = range(sub);
  for (const w of [400, 500, 600, 700]) {
    const f = `readex-pro-${sub}-${w}-normal.woff2`;
    const b64 = fs.readFileSync(path.join(nm, '@fontsource/readex-pro/files', f)).toString('base64');
    faces.push(`@font-face{font-family:'Readex Pro';font-style:normal;font-weight:${w};font-display:swap;src:url(data:font/woff2;base64,${b64}) format('woff2');unicode-range:${r}}`);
  }
}
fs.writeFileSync(path.join(www, 'fonts.css'), faces.join('\n') + '\n');
let html = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
const before = html;
html = html.replace(/<link rel="preconnect"[^>]*>\s*/g, '')
           .replace(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>/, '<link rel="stylesheet" href="fonts.css">')
           // Capacitor reports the status/navigation bar sizes as --safe-area-inset-* variables
           .replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g, 'var(--safe-area-inset-$1,env(safe-area-inset-$1))');
if (html === before || /fonts\.googleapis/.test(html)) throw new Error('font link not found in web/index.html');
const cfgFile = path.join(root, 'update.config.json');
const cfg = fs.existsSync(cfgFile) ? JSON.parse(fs.readFileSync(cfgFile, 'utf8')) : {};
if (cfg.base) {
  if (!/^https:\/\/[^'"\s]+\/$/.test(cfg.base)) throw new Error('update.config.json: base must be an https URL ending with /');
  if (!html.includes("'__UPDATE_BASE__'")) throw new Error('update placeholder not found in web/index.html');
  html = html.replace("'__UPDATE_BASE__'", JSON.stringify(cfg.base).replace(/"/g, "'"));
}
fs.writeFileSync(path.join(www, 'index.html'), html);
console.log('www ready');
