/* eslint-disable @typescript-eslint/no-require-imports -- electron-builder loads this CommonJS configuration. */
const {existsSync} = require('node:fs');
const {resolve} = require('node:path');
const desktop = resolve(__dirname, '..');
const base = require('../package.json').build;
if (!existsSync(resolve(desktop, 'vendor/literature-runtime/runtime-manifest.json'))) {
  throw new Error('Native runtime is missing. Run scripts/prepare-windows-runtime.ps1 successfully first.');
}
module.exports = {
  ...base,
  asarUnpack: ['python/**/*.py'],
  extraResources: [
    {from: 'vendor/literature-runtime', to: 'literature-runtime', filter: ['**/*', '!**/__pycache__/**', '!**/*.pyc', '!Scripts/**']},
    {from: '../services/literature-agent', to: 'literature-agent', filter: ['app/**/*.py', 'biomni/**/*.py', 'biomni/LICENSE', 'biomni/README.md', 'pasa/**/*.py', 'pasa/LICENSE', 'requirements.txt', 'README.md']},
  ],
};
