import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  assertNoControlOrNul,
  assertSafeCliArg,
  assertSafeModelId,
  canonicalizeSafePath,
  execFileNoShell,
  spawnNoShell,
  writeSafePromptFile
} from '../server/cli-exec.mjs';

const root = path.resolve(import.meta.dirname, '..');

test('injection payloads are treated as literal args and never executed by a shell', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-sec-'));
  const canaryFile = path.join(tmpDir, 'PWNED');
  const echoScript = path.join(tmpDir, 'echo-argv.mjs');
  fs.writeFileSync(
    echoScript,
    'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n',
    'utf8'
  );

  const payloads = [
    `; touch ${canaryFile}`,
    `| touch ${canaryFile}`,
    `&& touch ${canaryFile}`,
    `\`touch ${canaryFile}\``,
    `$(touch ${canaryFile})`,
    `hello\ntouch ${canaryFile}`,
    `"quoted" 'single' \\escaped`,
    `%PATH% %USERPROFILE% %TEMP%`
  ];

  try {
    for (const payload of payloads) {
      const { stdout } = await execFileNoShell(process.execPath, [echoScript, payload], {
        allowNewlinesInArgs: true
      });
      const received = JSON.parse(stdout);
      assert.deepEqual(received, [payload], `payload preserved literally: ${JSON.stringify(payload)}`);
      assert.equal(fs.existsSync(canaryFile), false, `shell payload must never execute: ${payload}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('spawnNoShell forces shell:false even if caller attempts shell:true', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-noshell-'));
  const script = path.join(tmpDir, 'ok.mjs');
  fs.writeFileSync(script, 'process.stdout.write(process.argv[2] || "");\n', 'utf8');
  try {
    const child = spawnNoShell(process.execPath, [script, '$(echo hi);|&'], {
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    const code = await new Promise((resolve) => child.on('close', resolve));
    assert.equal(code, 0);
    assert.equal(out, '$(echo hi);|&');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('rejects NUL, control chars, Windows %VAR%, and embedded quotes in strict args/models', () => {
  assert.throws(() => assertNoControlOrNul('bad\0arg', 'arg'), /NUL/);
  assert.throws(() => assertNoControlOrNul('bad\x07bell', 'arg'), /control/);
  assert.throws(() => assertNoControlOrNul('line1\nline2', 'arg', { allowNewlines: false }), /control/);
  assert.throws(() => assertSafeCliArg('%COMSPEC%', { rejectPercent: true }), /Windows %/);
  assert.throws(() => assertSafeCliArg('foo"bar', { rejectQuotes: true }), /quotes/);
  assert.throws(() => assertSafeModelId('gpt-4;rm -rf /'), /disallowed/);
  assert.throws(() => assertSafeModelId('model`id`'), /disallowed/);
  assert.throws(() => assertSafeModelId('model$(id)'), /disallowed/);
  assert.equal(assertSafeModelId('claude-3-7-sonnet'), 'claude-3-7-sonnet');
});

test('canonicalizeSafePath rejects traversal and symlink escapes', () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-canon-root-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-canon-out-'));
  const insideDir = path.join(sandbox, 'sub');
  fs.mkdirSync(insideDir);
  const secretFile = path.join(outside, 'secret.txt');
  fs.writeFileSync(secretFile, 'secret', 'utf8');
  const escapeLink = path.join(sandbox, 'escape-link');
  fs.symlinkSync(outside, escapeLink);

  try {
    assert.equal(canonicalizeSafePath('sub', sandbox), fs.realpathSync(insideDir));
    assert.throws(() => canonicalizeSafePath('../outside', sandbox), /escapes root/);
    assert.throws(() => canonicalizeSafePath('escape-link/secret.txt', sandbox), /escapes root/);
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('writeSafePromptFile writes literal payload with 0600 permissions and cleans up', () => {
  const payload = 'Prompt with $(rm -rf /)\n; | & ` %TEMP% "quotes"';
  const holder = writeSafePromptFile(payload);
  try {
    assert.equal(fs.readFileSync(holder.filePath, 'utf8'), payload);
    const mode = fs.statSync(holder.filePath).mode & 0o777;
    assert.equal(mode, 0o600);
  } finally {
    holder.cleanup();
  }
  assert.equal(fs.existsSync(holder.filePath), false);
});

test('web/harnesses.js contains no shell-string interpolation or bash execution calls', () => {
  const harnesses = fs.readFileSync(path.join(root, 'web/harnesses.js'), 'utf8');
  assert.doesNotMatch(harnesses, /runNativeStreamCommand/);
  assert.doesNotMatch(harnesses, /runNativeCommand/);
  assert.doesNotMatch(harnesses, /\$\(cat\s+/);
  assert.doesNotMatch(harnesses, /base64\s+-d/);
  assert.match(harnesses, /runNativeStreamArgv/);
  assert.match(harnesses, /runArgvChecked/);
});
