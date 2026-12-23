/*
 * Quantum Lab — Safe process spawning, argument validation, and path canonicalization.
 *
 * Security invariants:
 * - Every spawn/execFile enforces shell: false and passes explicit arg arrays.
 * - Control characters, NUL bytes, Windows %VAR% patterns (when strict), and
 *   symlink escapes are rejected before any process is launched.
 * - Prompt payloads are never interpolated into shell strings; when a file is
 *   needed, writeSafePromptFile creates a 0600 file inside a canonicalized dir
 *   using O_EXCL without following symlinks.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';

const CONTROL_CHARS_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const ANY_CONTROL_RE = /[\x00-\x1f\x7f]/;
const WIN_ENV_RE = /%[A-Za-z_][A-Za-z0-9_]*%/;

export function assertNoControlOrNul(value, label = 'argument', { allowNewlines = false } = {}) {
  if (typeof value !== 'string') {
    throw new TypeError(`${label} must be a string`);
  }
  if (value.includes('\0')) {
    throw new Error(`${label} contains a NUL byte`);
  }
  const re = allowNewlines ? CONTROL_CHARS_RE : ANY_CONTROL_RE;
  if (re.test(value)) {
    throw new Error(`${label} contains disallowed control characters`);
  }
  return value;
}

export function assertSafeCliArg(
  value,
  {
    label = 'argument',
    allowNewlines = false,
    rejectPercent = false,
    rejectQuotes = false,
    maxLength = 65536
  } = {}
) {
  assertNoControlOrNul(value, label, { allowNewlines });
  if (value.length > maxLength) {
    throw new Error(`${label} exceeds maximum length (${maxLength})`);
  }
  if (rejectPercent && (value.includes('%') || WIN_ENV_RE.test(value))) {
    throw new Error(`${label} contains disallowed Windows % expansion syntax`);
  }
  if (rejectQuotes && /["'`]/.test(value)) {
    throw new Error(`${label} contains disallowed embedded quotes`);
  }
  return value;
}

export function assertSafeModelId(model) {
  if (model == null || model === '') return '';
  const clean = assertSafeCliArg(String(model), {
    label: 'model',
    allowNewlines: false,
    rejectPercent: true,
    rejectQuotes: true,
    maxLength: 200
  }).trim();
  if (!clean) return '';
  if (/[;&|`$<>\\]/.test(clean) || /\s/.test(clean)) {
    throw new Error('model contains disallowed characters');
  }
  return clean;
}

/**
 * Canonicalizes targetPath under rootDir, rejecting traversal and symlink escapes.
 * Works whether targetPath already exists or is a new path under an existing ancestor.
 */
export function canonicalizeSafePath(targetPath, rootDir) {
  assertNoControlOrNul(String(rootDir || ''), 'rootDir');
  assertNoControlOrNul(String(targetPath ?? ''), 'targetPath');

  const absRoot = path.resolve(rootDir);
  const realRoot = fs.existsSync(absRoot) ? fs.realpathSync(absRoot) : absRoot;
  const resolved = path.resolve(realRoot, String(targetPath || '.'));

  if (resolved !== realRoot && !resolved.startsWith(realRoot + path.sep)) {
    throw new Error('Path escapes root directory');
  }

  // Walk from root down existing components and check for symlinks escaping realRoot.
  const rel = path.relative(realRoot, resolved);
  if (rel) {
    const parts = rel.split(path.sep).filter(Boolean);
    let current = realRoot;
    for (const part of parts) {
      current = path.join(current, part);
      if (!fs.existsSync(current)) {
        // Check lstat too in case it's a dangling symlink!
        try {
          const lst = fs.lstatSync(current);
          if (lst.isSymbolicLink()) {
            throw new Error('Dangling symlink is not permitted');
          }
        } catch (err) {
          if (err && err.code !== 'ENOENT') throw err;
        }
        break;
      }
      const realCurrent = fs.realpathSync(current);
      if (realCurrent !== realRoot && !realCurrent.startsWith(realRoot + path.sep)) {
        throw new Error('Symlink escapes root directory');
      }
    }
  }

  if (fs.existsSync(resolved)) {
    const realTarget = fs.realpathSync(resolved);
    if (realTarget !== realRoot && !realTarget.startsWith(realRoot + path.sep)) {
      throw new Error('Resolved path escapes root directory');
    }
    return realTarget;
  }

  // Non-existent leaf: resolve nearest existing parent
  let parent = path.dirname(resolved);
  const tail = [path.basename(resolved)];
  while (parent && parent !== path.dirname(parent) && !fs.existsSync(parent)) {
    tail.unshift(path.basename(parent));
    parent = path.dirname(parent);
  }
  const realParent = fs.realpathSync(parent);
  if (realParent !== realRoot && !realParent.startsWith(realRoot + path.sep)) {
    throw new Error('Parent directory escapes root directory');
  }
  return path.join(realParent, ...tail);
}

/**
 * Writes promptText to a 0600 temp file inside a private canonicalized directory
 * using O_CREAT | O_EXCL (never follows symlinks).
 */
export function writeSafePromptFile(promptText, { baseDir = os.tmpdir(), prefix = 'ql_p_' } = {}) {
  if (typeof promptText !== 'string') {
    throw new TypeError('promptText must be a string');
  }
  assertNoControlOrNul(baseDir, 'baseDir');
  if (promptText.includes('\0')) {
    throw new Error('promptText contains NUL byte');
  }

  const realBase = fs.realpathSync(path.resolve(baseDir));
  const subDir = path.join(realBase, 'quantum-lab-prompts');
  fs.mkdirSync(subDir, { recursive: true, mode: 0o700 });
  const realSub = canonicalizeSafePath(subDir, realBase);

  const safePrefix = String(prefix || 'ql_p_').replace(/[^A-Za-z0-9_-]/g, '');
  const filename = `${safePrefix}${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}.txt`;
  const filePath = path.join(realSub, filename);

  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL
    | (typeof fs.constants.O_NOFOLLOW === 'number' ? fs.constants.O_NOFOLLOW : 0);
  const fd = fs.openSync(filePath, flags, 0o600);
  try {
    fs.writeFileSync(fd, promptText, 'utf8');
  } finally {
    fs.closeSync(fd);
  }

  return {
    filePath,
    cleanup() {
      try { fs.unlinkSync(filePath); } catch { /* already removed */ }
    }
  };
}

const SECRET_ENV_KEYS = [
  'PDL_TERM_TOKEN',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'OPENROUTER_API_KEY',
  'DEEPSEEK_API_KEY',
  'GROQ_API_KEY',
  'GITHUB_TOKEN',
  'GH_TOKEN',
  'PDL_KEYSTORE_PASSWORD',
  'PDL_KEY_PASSWORD',
  'PDL_KEYSTORE_BASE64'
];

export function buildSafeEnv(extra = {}, { stripSecrets = true } = {}) {
  const env = {};
  const passthrough = ['PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'TMPDIR', 'TEMP', 'TMP', 'TERM', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME'];
  for (const k of passthrough) {
    if (process.env[k] !== undefined) env[k] = process.env[k];
  }
  if (!stripSecrets) {
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined) env[k] = v;
    }
  }
  for (const k of SECRET_ENV_KEYS) {
    delete env[k];
  }
  for (const [k, v] of Object.entries(extra || {})) {
    if (v === undefined || v === null) continue;
    assertNoControlOrNul(String(k), 'env key');
    assertNoControlOrNul(String(v), `env[${k}]`);
    env[k] = String(v);
  }
  return env;
}

export function validateArgv(bin, args = [], { allowNewlinesInArgs = false, rejectPercent = false } = {}) {
  assertSafeCliArg(bin, { label: 'binary', allowNewlines: false, rejectPercent: true, rejectQuotes: true, maxLength: 1024 });
  if (!bin.trim() || /\s/.test(bin)) {
    throw new Error('binary must be a single path or executable name without whitespace');
  }
  if (!Array.isArray(args)) {
    throw new TypeError('args must be an array');
  }
  const cleanArgs = args.map((arg, i) =>
    assertSafeCliArg(String(arg), {
      label: `args[${i}]`,
      allowNewlines: allowNewlinesInArgs,
      rejectPercent
    })
  );
  return { bin, args: cleanArgs };
}

export function spawnNoShell(bin, args = [], options = {}) {
  const { allowNewlinesInArgs = false, rejectPercent = false, ...spawnOpts } = options;
  const clean = validateArgv(bin, args, { allowNewlinesInArgs, rejectPercent });
  return spawn(clean.bin, clean.args, {
    ...spawnOpts,
    shell: false,
    windowsVerbatimArguments: false
  });
}

export function execFileNoShell(bin, args = [], options = {}) {
  const {
    allowNewlinesInArgs = false,
    rejectPercent = false,
    timeoutMs = 30000,
    signal = null,
    cwd = undefined,
    env = undefined,
    maxBuffer = 4 * 1024 * 1024
  } = options;
  const clean = validateArgv(bin, args, { allowNewlinesInArgs, rejectPercent });
  return new Promise((resolve, reject) => {
    const opts = {
      cwd,
      env,
      timeout: timeoutMs,
      maxBuffer,
      shell: false,
      windowsVerbatimArguments: false
    };
    if (signal) opts.signal = signal;
    const child = execFile(
      clean.bin,
      clean.args,
      opts,
      (error, stdout, stderr) => {
        if (error) {
          error.stdout = stdout;
          error.stderr = stderr;
          reject(error);
          return;
        }
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      }
    );
    return child;
  });
}
