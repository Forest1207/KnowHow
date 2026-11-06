/* eslint-disable @typescript-eslint/no-require-imports -- electron-builder loads this CommonJS configuration. */
const {resolve} = require('node:path');
const {validateWindowsRuntime} = require('./validate-windows-runtime.cjs');
const desktop = resolve(__dirname, '..');
const base = require('../package.json').build;
validateWindowsRuntime(resolve(desktop, 'vendor/literature-runtime'), resolve(desktop, '../services/literature-agent/requirements.txt'));
module.exports = {
  ...base,
  asarUnpack: ['python/**/*.py'],
  extraResources: [
    {from: 'vendor/literature-runtime', to: 'literature-runtime', filter: ['**/*', '!**/__pycache__/**', '!**/*.pyc', '!Scripts/**']},
    {from: '../services/literature-agent', to: 'literature-agent', filter: ['app/**/*.py', 'biomni/**/*.py', 'biomni/LICENSE', 'biomni/README.md', 'pasa/**/*.py', 'pasa/LICENSE', 'requirements.txt', 'README.md']},
  ],
};
