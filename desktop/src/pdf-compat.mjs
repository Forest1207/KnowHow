import {Buffer} from 'node:buffer';
// Node 24 lacks the standard API used by PDF.js 6. Do not override native support.
export function installPdfCompatibility() {
  if (typeof Uint8Array.prototype.toHex === 'function') return false;
  Object.defineProperty(Uint8Array.prototype, 'toHex', {configurable: true, writable: true, value: function toHex() {
    if (!(this instanceof Uint8Array)) throw new TypeError('toHex requires Uint8Array');
    return Buffer.from(this.buffer, this.byteOffset, this.byteLength).toString('hex');
  }});
  return true;
}
