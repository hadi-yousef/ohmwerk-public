// Agent-Chat nutzt die Anmeldung des Rechners, nicht das Konto des Agenten, der den Server gestartet hat (aus der
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eigeneUmgebung, mitVorgabe } from '../werkzeuge/plattform.mjs';

const ausT3 = { PATH: '/usr/bin', HOME: '/Users/name', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 't3-code', CLAUDE_CODE_SESSION_ID: 'abc',
  CLAUDE_CODE_MESSAGING_SOCKET: '/tmp/cc.sock', T3CODE_THREAD_ID: 't1', CLAUDE_CONFIG_DIR: '/Users/name/.claude-team', CLAUDE_BIN: '/bin/claude' };

test('Server aus einer Agenten-Sitzung: Konto und Sitzung fallen weg, Rest bleibt', () => {
  const env = eigeneUmgebung(ausT3);
  for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_MESSAGING_SOCKET', 'T3CODE_THREAD_ID', 'CLAUDE_CONFIG_DIR']) assert.ok(!(k in env), k);
  assert.equal(env.PATH, '/usr/bin');
  assert.equal(env.CLAUDE_BIN, '/bin/claude');
});

test('Bewusst gesetztes Konto ohne Agenten-Sitzung bleibt', () => {
  assert.equal(eigeneUmgebung({ PATH: '/usr/bin', CLAUDE_CONFIG_DIR: '/Users/name/.claude-anders' }).CLAUDE_CONFIG_DIR, '/Users/name/.claude-anders');
});

test('ENGINE_CLAUDE_KONTO wählt das Konto gezielt, auch aus einer Agenten-Sitzung', () => {
  assert.equal(eigeneUmgebung({ ...ausT3, ENGINE_CLAUDE_KONTO: '/Users/name/.claude' }).CLAUDE_CONFIG_DIR, '/Users/name/.claude');
});

test('mitVorgabe gibt die bereinigte Umgebung mit, eine eigene env bleibt unberührt', () => {
  assert.ok(mitVorgabe().env && !('CLAUDECODE' in mitVorgabe().env));
  const eigen = { A: '1' };
  assert.equal(mitVorgabe({ env: eigen }).env, eigen);
});

// (übernommen mit): Die Konto-Marke eines Engine-Chats (ENGINE_AGENT_KONTO, setzt konten.mjs › kontoUmgebung)
// gilt nur für das, was der Agent im Chat selbst startet; Kinder der Engine (Server, Claude Code) wählen ihr Konto neu
test('Konto-Marke des Chats fällt für Kinder weg und zählt als Agenten-Sitzung', () => {
  const env = eigeneUmgebung({ PATH: '/usr/bin', ENGINE_AGENT_KONTO: '/Users/name/.claude-team', CLAUDE_CONFIG_DIR: '/Users/name/.claude-team' });
  assert.ok(!('ENGINE_AGENT_KONTO' in env)); assert.ok(!('CLAUDE_CONFIG_DIR' in env));
});
