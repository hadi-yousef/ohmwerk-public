// three.js in Node für Prüfungen der 3D-Körper (public/ohm/teile3d.js), ohne Fenster: löst „three“ wie die Importmap der Seite auf
// (three/build/three.module.js) und gibt document.createElement('canvas') eine Leinwand ohne Zeichnung (Beschriftungen sind für Maße ohne Belang).
// Nutzen: erst `await import('./three-in-node.mjs')`, dann teile3d.js dynamisch laden.
import { registerHooks } from 'node:module';

const wurzel = new URL('..', import.meta.url).href;
registerHooks({
  resolve(s, c, next) {
    if (s === 'three') return { url: `${wurzel}three/build/three.module.js`, shortCircuit: true };
    if (s.startsWith('three/addons/')) return { url: `${wurzel}three/examples/jsm/${s.slice(13)}`, shortCircuit: true };
    return next(s, c);
  },
});
const ctx = new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 0 }) : /^create(Radial|Linear)Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }) };
