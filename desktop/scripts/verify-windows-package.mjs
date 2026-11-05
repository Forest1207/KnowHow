// Verifies packaged paths and interpreter startup without launching a model request.
import assert from 'node:assert/strict';
import {access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {spawn} from 'node:child_process';
const resources = resolve(process.argv[2] || 'desktop/release/win-unpacked/resources');
const python = resolve(resources, 'literature-runtime/python.exe');
const bridge = resolve(resources, 'app.asar.unpacked/python/bridge.py');
const service = resolve(resources, 'literature-agent');
for (const path of [python, bridge, resolve(service, 'app/main.py'), resolve(service, 'biomni/model/retriever.py')]) await access(path);
const env = Object.fromEntries(['PATH', 'SYSTEMROOT', 'WINDIR', 'HOME', 'TMPDIR', 'TEMP'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
Object.assign(env, {LITELLM_LOCAL_MODEL_COST_MAP: 'True', LITAGENT_EMBEDDING: 'sparse', PYTHONDONTWRITEBYTECODE: '1'});
const child = spawn(python, ['-I', bridge, service], {env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true});
try {
  await new Promise((resolveReady, reject) => {
    const timer = setTimeout(() => reject(new Error('Packaged bridge did not start in 60 seconds')), 60000);
    let data = '';
    const fail = error => { clearTimeout(timer); reject(error); };
    child.once('error', fail);
    child.once('exit', code => fail(new Error(`Packaged bridge exited early: ${code}`)));
    child.stdout.on('data', chunk => {
      data += chunk.toString();
      if (data.length > 65536) return fail(new Error('Unexpected bridge startup output'));
      const newline = data.indexOf('\n');
      if (newline < 0) return;
      try { assert.equal(JSON.parse(data.slice(0, newline)).type, 'ready'); clearTimeout(timer); resolveReady(); }
      catch (error) { fail(error); }
    });
  });
  console.log('Packaged native engine starts from unpacked resource paths. GUI installation still requires manual Windows verification.');
} finally { child.kill(); }
