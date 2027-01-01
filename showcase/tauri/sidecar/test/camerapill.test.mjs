// The corner camera button (1 Jan): with the picture on screen it hides only the picture, and the picture never waits for play().
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';
const { window, document } = parseHTML('<html><head></head><body></body></html>');
const sent = [], stops = [], P = window.HTMLElement.prototype, make = document.createElement.bind(document);
P.getBoundingClientRect = () => ({ left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 });
document.createElement = (tag) => { const e = make(tag); if (tag === 'video') e.play = () => new Promise(() => {}); return e; }; // never starts
window.Roamie = {};
window.__TAURI__ = { core: { invoke: (_c, a) => { sent.push(a.msg); return Promise.resolve(); } } };
vm.runInNewContext(readFileSync(new URL('../../../roamies/camera.js', import.meta.url), 'utf8'), { window, document, navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => stops.push(1) }] }) } }, localStorage: { getItem: () => null }, innerWidth: 1000, innerHeight: 800, setTimeout, clearTimeout, addEventListener: () => {} });
const cam = window.Roamie.camera, btn = document.querySelector('.cam-btn'), text = () => btn.querySelector('span').textContent, shown = () => !!document.querySelector('.cam-pv.on');
btn.click(); assert.deepEqual({ ...sent.at(-1) }, { type: 'camera_toggle', on: true });
cam.set(true); await new Promise((r) => setTimeout(r, 0));
assert.ok(shown(), 'the picture is there although play() has not finished');
sent.length = 0; btn.click(); assert.ok(!shown()); assert.equal(text(), 'Camera on · show'); assert.equal(sent.length, 0); assert.equal(stops.length, 0, 'the camera stays on');
btn.click(); assert.ok(shown()); assert.equal(sent.length, 0);
cam.set(false); assert.ok(!shown()); assert.equal(stops.length, 1);
console.log('camera pill: passed');
