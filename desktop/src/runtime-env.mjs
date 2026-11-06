/** Only OS paths needed by the isolated interpreter, never provider credentials. */
const OS_PATH_VARIABLES = [
  'PATH', 'SYSTEMROOT', 'WINDIR', 'HOME', 'TMPDIR', 'TMP', 'TEMP',
  // Python 3.8+ ignores HOME on Windows when resolving Path.home().
  'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
];

export const ISOLATED_PYTHON_ARGS = Object.freeze(['-I', '-B', '-u']);

export function literatureRuntimeEnvironment(source = process.env, platform = process.platform) {
  const env = {};
  for (const name of OS_PATH_VARIABLES) {
    // Windows environment keys are case-insensitive. Emit one canonical key.
    const key = platform === 'win32'
      ? Object.keys(source).find(key => key.toUpperCase() === name)
      : name;
    if (key && typeof source[key] === 'string' && source[key]) env[name] = source[key];
  }
  return Object.assign(env, {
    LITELLM_LOCAL_MODEL_COST_MAP: 'True',
    LITAGENT_EMBEDDING: 'sparse',
  });
}
