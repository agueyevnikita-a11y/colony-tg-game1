import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const Module = require('node:module');
const root = fileURLToPath(new URL('../', import.meta.url));
const cache = new Map();

// Compile the actual TSX tree for server-side assertions, omitting CSS imports.
export function loadComponent(filename) {
  filename = resolve(root, filename);
  if (cache.has(filename)) return cache.get(filename).exports;
  const loaded = new Module(filename);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(root);
  loaded.require = specifier => {
    if (specifier.endsWith('.css')) return {};
    if (specifier.startsWith('@/') || specifier.startsWith('.')) {
      const base = specifier.startsWith('@/') ? resolve(root, specifier.slice(2)) : resolve(dirname(filename), specifier);
      const target = extname(base) ? base : ['.tsx', '.ts'].map(extension => base + extension).find(existsSync);
      if (!target) throw new Error(`Missing preview dependency: ${specifier}`);
      return loadComponent(target);
    }
    return require(specifier);
  };
  cache.set(filename, loaded);
  const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
  });
  loaded._compile(compiled.outputText, filename);
  return loaded.exports;
}
