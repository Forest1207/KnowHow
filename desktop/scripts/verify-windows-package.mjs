// Verifies actual packaged paths and interpreter startup without a model request.
import {resolve} from 'node:path';
import {verifyWindowsRuntime} from './verify-windows-runtime.mjs';
import validator from './validate-windows-runtime.cjs';
const resources = resolve(process.argv[2] || 'desktop/release/win-unpacked/resources');
const runtimeDir = resolve(resources, 'literature-runtime');
const serviceDir = resolve(resources, 'literature-agent');
validator.validateWindowsRuntime(runtimeDir, resolve(serviceDir, 'requirements.txt'));
await verifyWindowsRuntime({runtimeDir, bridge: resolve(resources, 'app.asar.unpacked/python/bridge.py'), serviceDir});
console.log('Packaged native imports and bridge startup passed on this machine. The VC++ system prerequisite and GUI installation still require clean Windows acceptance testing.');
