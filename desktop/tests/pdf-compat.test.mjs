import test from 'node:test';
import assert from 'node:assert/strict';
import {installPdfCompatibility} from '../src/pdf-compat.mjs';
test('Node 24 PDF hex shim preserves native API, offsets and typed-array validation', () => {
  installPdfCompatibility(); const implementation = Uint8Array.prototype.toHex;
  assert.equal(new Uint8Array([0,15,16,255]).subarray(1,3).toHex(), '0f10');
  assert.equal(new Uint8Array().toHex(), ''); assert.equal(installPdfCompatibility(), false);
  assert.equal(Uint8Array.prototype.toHex, implementation);
  assert.equal(Object.getOwnPropertyDescriptor(Uint8Array.prototype,'toHex').enumerable,false);
  assert.throws(() => implementation.call({}),TypeError);
});
