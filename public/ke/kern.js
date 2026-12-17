export const api = (p, o) => fetch(p, { cache: 'no-store', ...o }).then((r) => r.json());
export { esc } from './zustand.js';
