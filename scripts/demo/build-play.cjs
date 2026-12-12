'use strict';
// node scripts/demo/build-play.cjs [output.html]
// Only the app's client modules, the in-memory simulation and bundled images belong in this file.
const path = require('node:path');
const fs = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const ts = require('typescript');

const root = path.resolve(__dirname, '../..');
const app = file => path.join(root, file);
const own = file => path.join(__dirname, file);
const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
const output = path.resolve(process.argv[2] ?? app('.local-data/Colony-Play.html'));
assert(process.argv.length <= 3 && /\.html$/i.test(output), 'Usage: node scripts/demo/build-play.cjs [output.html]');

const dist = {
  'react': 'react/cjs/react.production.js',
  'react/jsx-runtime': 'react/cjs/react-jsx-runtime.production.js',
  'react-dom': 'react-dom/cjs/react-dom.production.js',
  'react-dom/client': 'react-dom/cjs/react-dom-client.production.js',
  'scheduler': 'scheduler/cjs/scheduler.production.js',
};
const modules = [], seen = new Map(), styles = [], pictures = new Map();
const vendorFiles = new Set(Object.values(dist).map(file => app('node_modules/' + file)));
const demoFiles = new Set(['play-shell.jsx', 'offline-link.js', 'tutorial-demo.js', 'play-shell.css'].map(own));
const clientFile = /^(?:app\/(?:page\.tsx|[\w.-]+\.css)|components\/[\w./-]+\.(?:ts|tsx|css)|lib\/(?:version\.ts|(?:client|game)\/[\w.-]+\.(?:ts|json)))$/;

function sourceFor(id, from) {
  if (Object.hasOwn(dist, id)) return app('node_modules/' + dist[id]);
  if (id === '@/lib/client/use-game-connection') return own('offline-link.js');
  if (!id.startsWith('@/') && !id.startsWith('./') && !id.startsWith('../')) {
    throw new Error('Unknown client package: ' + id);
  }
  const target = id.startsWith('@/') ? app(id.slice(2)) : path.resolve(path.dirname(from), id);
  const found = ['', '.ts', '.tsx', '.css', '.js', '.json'].map(s => target + s)
    .find(file => fs.existsSync(file) && fs.statSync(file).isFile());
  if (!found) throw new Error('Missing client import: ' + id + ' from ' + from);
  return found;
}

function inlineImages(js) {
  return js.replace(/(["'])(\/art\/[\w.-]+\.(?:webp|png))\1/g, (_, quote, url) => {
    // The catalog exposes both .png and .webp paths for the same icon atlas.
    const pictureUrl = url.replace(/-icons-v112\.png$/, '-icons-v112.webp');
    const source = app('public' + pictureUrl);
    if (!pictures.has(source)) {
      const buffer = fs.readFileSync(source);
      if (source.endsWith('.webp')) assert.equal(buffer.toString('ascii', 8, 12), 'WEBP');
      else assert.equal(buffer.toString('ascii', 1, 4), 'PNG');
      pictures.set(source, {
        id: pictures.size,
        url: 'data:image/' + path.extname(source).slice(1) + ';base64,' + buffer.toString('base64'),
      });
    }
    return '__art[' + pictures.get(source).id + ']';
  });
}

function transpile(file, source) {
  const result = ts.transpileModule(source, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      removeComments: true,
    },
  });
  const errors = result.diagnostics?.filter(item => item.category === ts.DiagnosticCategory.Error);
  if (errors?.length) throw new Error(file + ': ' + errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
  return result.outputText;
}

// Preserve import order, including CSS. Collect the class names used by plain CSS modules.
function include(file) {
  if (seen.has(file)) return seen.get(file);
  const relative = path.relative(root, file).split(path.sep).join('/');
  const vendor = vendorFiles.has(file);
  if (!vendor && !demoFiles.has(file) && relative !== 'package.json') {
    if (!clientFile.test(relative) || relative.includes('use-game-connection') || relative.includes('.env')) {
      throw new Error('Refusing non-client file ' + relative);
    }
  }
  const id = modules.length;
  modules.push(null);
  seen.set(file, id);
  const source = read(file);
  let js;
  if (file.endsWith('.css')) {
    const classes = {};
    let css = source;
    if (file.endsWith('.module.css')) {
      const prefix = path.basename(file, '.module.css') + '_';
      css = source.replace(/\.([A-Za-z_][\w-]*)/g, (_, name) => {
        classes[name] = prefix + name;
        return '.' + classes[name];
      });
    }
    assert(!/@import|url\(|<\/style/i.test(css), 'External or invalid CSS in ' + relative);
    styles.push(css);
    js = 'module.exports=' + JSON.stringify(classes) + ';';
  } else if (file.endsWith('.json')) {
    const data = JSON.parse(source);
    js = 'module.exports=' + JSON.stringify(relative === 'package.json' ? { version: data.version } : data) + ';';
  } else {
    js = vendor ? source : transpile(file, source);
    js = js.replace(/\brequire\((['"])([^'"]+)\1\)/g, (_, quote, specifier) => 'getModule(' + include(sourceFor(specifier, file)) + ')');
    if (!vendor) {
      // Never resolve runtime configuration, including NEXT_PUBLIC_*.
      js = js.replace(/process\.env\.NODE_ENV\b/g, '"production"').replace(/process\.env\.[A-Z0-9_]+\b/g, 'undefined');
      js = inlineImages(js);
    }
    assert(!/\brequire\(|import\(|process\.env|\/art\/[\w.-]+\.(?:png|webp)/.test(js), 'Unresolved import, config or image ' + relative);
  }
  modules[id] = 'function(module,exports,getModule){\n' + js + '\n}';
  return id;
}

// Include the layout styles directly to keep the Telegram SDK and local server out of the demo.
include(app('app/globals.css'));
include(app('app/local-dev.css'));
const entry = include(own('play-shell.jsx'));
include(own('play-shell.css'));
for (const file of [app('app/page.tsx'), own('offline-link.js'), own('tutorial-demo.js')]) assert(seen.has(file));

const boot = String.raw`
(function(platform, RealDate) {
  "use strict";
  const noop = () => { };
  const localStorage = Object.freeze({ getItem: () => null, setItem: noop, removeItem: noop, clear: noop, key: () => null, length: 0 });
  const sessionStorage = localStorage;
  const navigator = Object.freeze({ onLine: false, userActivation: { isActive: false } });
  const fetch = async () => { throw new Error('В этом демо нет сетевых запросов.'); };
  const window = Object.create(null);
  for (const name of ['scrollTo', 'requestAnimationFrame', 'cancelAnimationFrame', 'matchMedia', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'addEventListener', 'removeEventListener', 'getComputedStyle']) {
    if (typeof platform[name] === 'function') window[name] = platform[name].bind(platform);
  }
  for (const name of ['scrollX', 'scrollY', 'innerWidth', 'innerHeight', 'HTMLElement', 'HTMLIFrameElement', 'Event', 'CustomEvent', 'Node', 'Element', 'HTMLInputElement', 'HTMLDialogElement', 'SVGElement', 'devicePixelRatio']) {
    Object.defineProperty(window, name, { get: () => platform[name] });
  }
  Object.assign(window, { document, navigator, fetch, localStorage, sessionStorage, window, location: { pathname: '/', search: '', protocol: 'file:' } });
  let epoch = RealDate.now();
  const sandboxClock = Object.freeze({ reset() { epoch = RealDate.now(); }, advance(s) { epoch += s * 1000; } });
  class Date extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(epoch); }
    static now() { return epoch; }
  }
  const __art = ART_LIST;
  const factories = MODULE_LIST;
  const cache = Object.create(null);
  function getModule(id) {
    if (!cache[id]) {
      const cell = cache[id] = { exports: {} };
      factories[id](cell, cell.exports, getModule);
    }
    return cache[id].exports;
  }
  getModule(MAIN_MODULE);
})(window, Date);
`;
let js = boot.replace('MAIN_MODULE', String(entry))
  .replace('MODULE_LIST', () => '[' + modules.join(',\n') + ']')
  .replace('ART_LIST', () => JSON.stringify([...pictures.values()].map(item => item.url)));
js = js.replace(/<script>/gi, '\\x3cscript>').replace(/\r\n?/g, '\n').replace(/<\/script/gi, '<\\/script');
const hash = createHash('sha256').update(js).digest('base64');
const policy = [
  "default-src 'none'", "script-src 'sha256-" + hash + "'", "style-src 'unsafe-inline'", "img-src data:",
  "connect-src 'none'", "font-src 'none'", "media-src 'none'", "frame-src 'none'", "worker-src 'none'",
  "base-uri 'none'", "form-action 'none'", "object-src 'none'",
].join('; ');
const page = [
  '<!doctype html>',
  '<html lang="ru"><head><meta charset="utf-8">',
  '<meta http-equiv="Content-Security-Policy" content="' + policy + '">',
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
  '<meta name="theme-color" content="#0a131d"><meta name="referrer" content="no-referrer">',
  '<link rel="icon" href="data:,"><title>COLONY · Демо обучения</title>',
  '<style>' + styles.join('\n') + '</style></head><body>',
  '<div class="playRoot"><noscript>Для демо нужен JavaScript. Файл работает без сети.</noscript></div>',
  '<script>' + js + '</script></body></html>',
].join('\n');
assert(!/\/Users\/|\/home\/|[a-z]:\\+Users\\+|TELEGRAM_BOT_TOKEN|DATABASE_URL|process\.env/i.test(page), 'Unexpected machine data or server configuration');
assert.equal((page.match(/<\/script>/gi) || []).length, 1);
assert.equal((page.match(/<script[ >]/gi) || []).length, 1);

// Exercise the bundle before changing an existing demo. Rename on the same filesystem.
execFileSync(process.execPath, [own('verify-play.cjs')], {
  input: page,
  stdio: ['pipe', 'inherit', 'inherit'],
  timeout: 45_000,
});
fs.mkdirSync(path.dirname(output), { recursive: true });
const staging = output + '.' + randomUUID() + '.tmp';
try {
  fs.writeFileSync(staging, page, { flag: 'wx' });
  fs.renameSync(staging, output);
} finally {
  fs.rmSync(staging, { force: true });
}
console.log(output, modules.length + ' modules', styles.length + ' styles', pictures.size + ' images', (Buffer.byteLength(page) / 1048576).toFixed(2) + ' MiB');
