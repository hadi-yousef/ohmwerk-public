// Farben der Steckbrücken und LEDs: eine Quelle für den 3D-Körper (teile3d.js), die Oberfläche (werkbank.js: Gliederung,
// Inspektor, Farbwahl) und den Server (ohmwerk.mjs: erlaubte Farben). Reine Daten ohne three.js, läuft im Browser und in Node (tests/farben.test.mjs).
// Die Farben sind die der echten Teile (Leitungen, LED-Gehäuse), nicht die des Designs.

export const LEITUNGSFARBEN = { rot: 0xd12b2b, schwarz: 0x26262a, blau: 0x2563d9, gelb: 0xe8c21a, gruen: 0x2f9e44, orange: 0xf08a24, weiss: 0xeeeeee, violett: 0x8b5cf6, grau: 0x9aa0a6, braun: 0x7b4a2a };
export const LED_FARBEN = { rot: 0xff2b1c, gruen: 0x34d14a, gelb: 0xffcf1a, blau: 0x2f6bff, weiss: 0xf4f6ff, orange: 0xff7a1a };

// 0xd12b2b → '#d12b2b' für CSS
export const alsHex = (n) => `#${n.toString(16).padStart(6, '0')}`;
