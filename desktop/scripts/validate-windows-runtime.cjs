/* eslint-disable @typescript-eslint/no-require-imports -- shared with electron-builder. */
const {readFileSync, statSync} = require('node:fs');
const {resolve} = require('node:path');
const {createHash} = require('node:crypto');
const spec = require('./windows-runtime-spec.json');
const readJSON = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const FORBIDDEN_DISTRIBUTIONS = ['onnxruntime', 'onnxruntime-gpu', 'pymupdf-layout', 'pymupdf4llm'];
const canonicalName = name => name.toLowerCase().replace(/[-_.]+/g, '-');

function desktopDependencyPolicy() {
  const text = readFileSync(resolve(__dirname, 'desktop-runtime-constraints.txt'));
  const pymupdfVersion = text.toString('utf8').match(/^pymupdf==([0-9.]+)$/m)?.[1];
  if (!pymupdfVersion) throw new Error('Desktop PyMuPDF constraint is missing.');
  return {pymupdfVersion, constraintsSha256: createHash('sha256').update(text).digest('hex'), forbiddenDistributions: FORBIDDEN_DISTRIBUTIONS};
}

function validateWindowsRuntime(directory, requirementsPath) {
  const manifest = readJSON(resolve(directory, 'runtime-manifest.json'));
  for (const [key, expected] of Object.entries(spec)) {
    if (JSON.stringify(manifest[key]) !== JSON.stringify(expected)) throw new Error(`Native runtime ${key} does not match the approved runtime spec.`);
  }
  const requirementsSha256 = createHash('sha256').update(readFileSync(requirementsPath)).digest('hex');
  if (manifest.requirementsSha256 !== requirementsSha256) {
    throw new Error('Native runtime requirements are stale. Prepare the Windows runtime again.');
  }
  const policy = desktopDependencyPolicy();
  if (manifest.constraintsSha256 !== policy.constraintsSha256 || createHash('sha256').update(readFileSync(resolve(directory, 'desktop-runtime-constraints.txt'))).digest('hex') !== policy.constraintsSha256) {
    throw new Error('Native runtime desktop constraints are stale. Prepare the Windows runtime again.');
  }
  for (const name of ['python.exe', 'python3.dll', 'python312.dll', 'python312.zip', 'python312._pth', 'vcruntime140.dll', 'vcruntime140_1.dll']) {
    if (!statSync(resolve(directory, name)).isFile()) throw new Error(`Native runtime file is missing: ${name}`);
  }
  if (!statSync(resolve(directory, 'Lib/site-packages')).isDirectory()) throw new Error('Native site-packages is missing.');
  const paths = readFileSync(resolve(directory, 'python312._pth'), 'utf8').trim().replace(/\r\n/g, '\n');
  if (paths !== 'python312.zip\n.\nLib/site-packages\nimport site') throw new Error('Native Python isolated import paths are invalid.');
  const packages = readJSON(resolve(directory, 'installed-packages.json'));
  if (!Array.isArray(packages) || !packages.length || packages.some(item => !item || typeof item.name !== 'string' || !item.name || typeof item.version !== 'string' || !item.version)) {
    throw new Error('Native runtime dependency inventory is invalid.');
  }
  if (packages.find(item => canonicalName(item.name) === 'pymupdf')?.version !== policy.pymupdfVersion) {
    throw new Error(`Native runtime requires the validated desktop PyMuPDF ${policy.pymupdfVersion}.`);
  }
  if (packages.some(item => FORBIDDEN_DISTRIBUTIONS.includes(canonicalName(item.name)))) {
    throw new Error('Unexpected ONNX/layout dependency stack in the desktop runtime.');
  }
  return manifest;
}

module.exports = {validateWindowsRuntime, desktopDependencyPolicy};
if (require.main === module) {
  validateWindowsRuntime(process.argv[2], process.argv[3]);
  console.log('Windows runtime identity, requirements and required files verified.');
}
