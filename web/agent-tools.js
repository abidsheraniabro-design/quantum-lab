/* Quantum Lab — App-side Agent Tools (project-confined files, shell, package installs) */
(() => {
  'use strict';

  const OUTPUT_CAP_BYTES = 1024 * 1024;
  const DEFAULT_TIMEOUT_MS = 120000;
  const MAX_FILE_BYTES = 2 * 1024 * 1024;
  const MAX_READ_CHARS = 512 * 1024;
  const PRESETS = ['smart', 'always_ask', 'auto_safe', 'plan_only'];
  const PRESET_LABELS = {
    smart: 'Smart safety',
    always_ask: 'Ask always',
    auto_safe: 'Auto safe',
    plan_only: 'Plan only'
  };
  const READ_TOOLS = new Set(['list_files', 'read_file', 'web_fetch', 'plan_todo', 'system_info']);
  const MUTATION_TOOLS = new Set(['write_file', 'edit_file', 'delete_file', 'mkdir', 'install_package', 'git', 'plan_todo']);
  const SHELL_TOOLS = new Set(['shell_exec', 'install_package', 'git']);
  const PLAN_SAFE_TOOLS = new Set(['plan_todo']); // allowed even in plan_only

  const runtime = {
    root: '/workspace',
    projectId: '',
    fs: null,
    shell: null,
    vault: null,
    settings: null,
    approvalProvider: null,
    clock: () => Date.now()
  };

  class ToolInputError extends Error {
    constructor(message) {
      super(message);
      this.name = 'ToolInputError';
      this.code = 'INVALID_TOOL_INPUT';
    }
  }

  /* ---------------- test / embedder hooks ---------------- */

  function configureTestHooks(hooks = {}) {
    if (!hooks || typeof hooks !== 'object') return;
    if (hooks.root != null) runtime.root = String(hooks.root || '/workspace');
    if (hooks.projectId != null) runtime.projectId = String(hooks.projectId || '');
    if (Object.prototype.hasOwnProperty.call(hooks, 'fs')) runtime.fs = hooks.fs || null;
    if (Object.prototype.hasOwnProperty.call(hooks, 'shell')) runtime.shell = hooks.shell || null;
    if (Object.prototype.hasOwnProperty.call(hooks, 'vault')) runtime.vault = hooks.vault || null;
    if (Object.prototype.hasOwnProperty.call(hooks, 'settings')) runtime.settings = hooks.settings || null;
    if (Object.prototype.hasOwnProperty.call(hooks, 'approvalProvider')) runtime.approvalProvider = hooks.approvalProvider || null;
    if (typeof hooks.clock === 'function') runtime.clock = hooks.clock;
  }

  function getVault() {
    return runtime.vault || (typeof window !== 'undefined' ? window.PDLVault : null) || null;
  }

  function getSettings() {
    return runtime.settings || (typeof window !== 'undefined' ? window.PDLSettings : null) || null;
  }

  function getPrefsPermissions() {
    const settings = getSettings();
    try {
      const p = settings?.prefs?.()?.permissions;
      if (p && typeof p === 'object') return p;
    } catch { /* ignore */ }
    return {};
  }

  function activeProjectId(options = {}) {
    if (options.projectId) return String(options.projectId);
    if (runtime.projectId) return runtime.projectId;
    try {
      const settings = getVault()?.loadSettings?.() || {};
      if (settings.lastProject) return String(settings.lastProject);
    } catch { /* ignore */ }
    try {
      const projects = getVault()?.loadProjects?.() || [];
      if (projects.length && projects[0]?.id) return String(projects[0].id);
    } catch { /* ignore */ }
    return 'default';
  }

  /* ---------------- path confinement ---------------- */

  function stripControl(value) {
    return String(value == null ? '' : value).replace(/[\x00-\x1f\x7f]/g, '');
  }

  function rejectPath(message) {
    throw new ToolInputError(message);
  }

  /**
   * Normalizes a workspace-relative path and rejects every escape attempt:
   * absolute paths, parent traversal, Windows drives/UNC, backslashes and
   * control characters. Returns a clean POSIX relative path.
   */
  function normalizeWorkspacePath(input, { allowRoot = false } = {}) {
    if (typeof input !== 'string' && typeof input !== 'number') rejectPath('path must be a string');
    const raw = String(input);
    if (/[\x00-\x1f\x7f]/.test(raw)) rejectPath('path contains control characters');
    const trimmed = raw.trim();
    if (!trimmed) {
      if (allowRoot) return '';
      rejectPath('path cannot be empty');
    }
    if (trimmed.includes('\\')) rejectPath('path must not contain backslashes');
    if (/^[A-Za-z]:/.test(trimmed)) rejectPath('path must not contain a drive letter');
    if (trimmed.startsWith('//')) rejectPath('UNC paths are not allowed');
    if (trimmed.startsWith('/')) rejectPath('absolute paths are not allowed');
    if (trimmed === '~' || trimmed.startsWith('~/')) rejectPath('home paths are not allowed');
    const parts = trimmed.split('/');
    const cleanParts = [];
    for (const part of parts) {
      if (!part || part === '.') continue;
      if (part === '..') rejectPath('parent directory traversal is not allowed');
      cleanParts.push(part);
    }
    const clean = cleanParts.join('/');
    if (!clean) {
      if (allowRoot) return '';
      rejectPath('path cannot be empty');
    }
    return clean;
  }

  function ipcInterface() {
    return (typeof window !== 'undefined' ? window : {});
  }

  function getFs() {
    return runtime.fs || null;
  }

  function hasNodeFs(fs) {
    return !!(fs && (typeof fs.realpathSync === 'function' || typeof fs.readFileSync === 'function'
      || typeof fs.statSync === 'function' || typeof fs.realpath === 'function'));
  }

  function rootOf(options = {}) {
    const raw = String(options.root || runtime.root || '/workspace').trim() || '/workspace';
    if (/[\x00-\x1f\x7f]/.test(raw)) rejectPath('workspace root contains control characters');
    // Normalize slashes and collapse redundant segments without escaping.
    const posix = raw.replace(/\\/g, '/');
    const absolute = posix.startsWith('/');
    const stack = [];
    for (const part of posix.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (stack.length) stack.pop();
        continue;
      }
      stack.push(part);
    }
    return (absolute ? '/' : '') + stack.join('/') || (absolute ? '/' : '.');
  }

  function joinRoot(root, relative) {
    if (!relative) return root;
    return root === '/' ? `/${relative}` : `${root.replace(/\/+$/, '')}/${relative}`;
  }

  function lexicallyConfined(root, relative) {
    const base = joinRoot(root, relative);
    if (relative === '') return base;
    const prefix = root === '/' ? '/' : `${root.replace(/\/+$/, '')}/`;
    if (!base.startsWith(prefix) && base !== root) rejectPath('path escapes the project workspace');
    return base;
  }

  function statPathSync(fs, abs) {
    try {
      if (typeof fs.lstatSync === 'function') return fs.lstatSync(abs);
    } catch { /* ignore */ }
    try {
      if (typeof fs.statSync === 'function') return fs.statSync(abs);
    } catch { /* ignore */ }
    return null;
  }

  function isSymlinkStat(stat) {
    if (!stat) return false;
    if (typeof stat.isSymbolicLink === 'function') return !!stat.isSymbolicLink();
    return String(stat.type || '').toLowerCase() === 'symlink' || stat.symlink === true;
  }

  function realpathSyncSafe(fs, abs) {
    if (!fs) return abs;
    try {
      if (typeof fs.realpathSync === 'function') return String(fs.realpathSync(abs));
    } catch { /* missing path */ }
    try {
      if (typeof fs.realpath === 'function') {
        const out = fs.realpath(abs);
        if (typeof out === 'string') return out;
      }
    } catch { /* ignore */ }
    return null;
  }

  function canonicalRootSync(fs, root) {
    if (!fs) return root;
    const resolved = realpathSyncSafe(fs, root);
    return resolved || root;
  }

  function insideCanonical(realRoot, candidate) {
    if (candidate === realRoot) return true;
    const prefix = realRoot === '/' ? '/' : `${realRoot.replace(/\/+$/, '')}/`;
    return String(candidate).startsWith(prefix);
  }

  /**
   * Canonical confinement check with an injectable fs. When the fs provides
   * realpath/lstat, every existing path component is checked so a symlink can
   * never point outside the canonical workspace root. Virtual backends are
   * confined lexically because they have no OS symlinks.
   */
  function confineWorkspacePathSync(input, options = {}) {
    const relative = normalizeWorkspacePath(input, { allowRoot: !!options.allowRoot });
    const root = rootOf(options);
    const fs = options.fs || getFs();
    const absolutePath = lexicallyConfined(root, relative);
    let realRoot = root;
    if (fs && hasNodeFs(fs)) {
      realRoot = canonicalRootSync(fs, root);
      // Check root itself is usable and every existing component stays inside.
      let cursor = relative;
      const segments = relative ? relative.split('/') : [];
      let current = root;
      for (const segment of segments) {
        current = joinRoot(current, segment);
        const stat = statPathSync(fs, current);
        if (!stat) break;
        if (isSymlinkStat(stat)) {
          const resolved = realpathSyncSafe(fs, current);
          if (!resolved || !insideCanonical(realRoot, resolved)) {
            rejectPath('path escapes the project workspace through a symlink');
          }
        }
      }
      if (relative) {
        const existingReal = realpathSyncSafe(fs, absolutePath);
        if (existingReal) {
          if (!insideCanonical(realRoot, existingReal)) {
            rejectPath('path escapes the project workspace through a symlink');
          }
        } else {
          // For a not-yet-created path, canonicalize the nearest existing ancestor.
          let parent = relative;
          let ancestor = root;
          while (parent.includes('/')) {
            parent = parent.slice(0, parent.lastIndexOf('/'));
            ancestor = joinRoot(root, parent);
            const stat = statPathSync(fs, ancestor);
            if (stat) break;
          }
          const ancestorReal = realpathSyncSafe(fs, ancestor) || realRoot;
          if (!insideCanonical(realRoot, ancestorReal)) {
            rejectPath('path escapes the project workspace through a symlink');
          }
        }
      }
      cursor = null;
    }
    return { path: relative, relativePath: relative, root, absolutePath, realRoot };
  }

  async function confineWorkspacePath(input, options = {}) {
    return confineWorkspacePathSync(input, options);
  }

  /* ---------------- policy, approvals & audit ---------------- */

  function mapLegacyPreset(permissions) {
    const preset = String(permissions?.preset || '').trim();
    if (PRESETS.includes(preset)) return preset;
    const legacy = String(permissions?.policy || '').trim();
    if (legacy === 'ask') return 'always_ask';
    if (legacy === 'turbo') return 'auto_safe';
    if (legacy === 'custom') return 'smart';
    return 'smart';
  }

  function resolvePolicy(options = {}) {
    const permissions = getPrefsPermissions();
    const settings = getSettings();
    let preset = options.preset;
    if (!preset) {
      try {
        const fromSettings = settings?.getPermissionPreset?.();
        if (PRESETS.includes(fromSettings)) preset = fromSettings;
      } catch { /* ignore */ }
    }
    if (!preset) preset = mapLegacyPreset(permissions);
    if (!PRESETS.includes(preset)) preset = 'smart';
    const hasExplicitAllow = Object.prototype.hasOwnProperty.call(options, 'allowAll');
    const allowAll = hasExplicitAllow
      ? !!options.allowAll
      : (permissions.allowAll === true || preset === 'auto_safe');
    return { preset, allowAll, permissions };
  }

  function matchesRule(pattern, value) {
    const pat = String(pattern || '*').trim();
    const v = String(value || '');
    if (!pat || pat === '*') return true;
    if (pat.includes('*')) {
      const re = new RegExp('^' + pat.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
      return re.test(v);
    }
    return v === pat || v.startsWith(`${pat}/`);
  }

  function ruleDecisionForTool(permissions, toolName, target, isRead) {
    const rules = Array.isArray(permissions?.rules) ? permissions.rules : [];
    const type = toolName === 'write_file' || toolName === 'edit_file' || toolName === 'delete_file' || toolName === 'mkdir'
      ? 'write_file'
      : toolName === 'read_file' || toolName === 'list_files'
        ? 'read_file'
        : toolName === 'shell_exec'
          ? 'command'
          : '';
    if (!type) return '';
    let decision = '';
    for (const rule of rules) {
      if (!rule || rule.type !== type) continue;
      if (!matchesRule(rule.pattern, target)) continue;
      if (rule.decision === 'deny') return 'deny';
      if (rule.decision === 'ask') decision = 'ask';
      else if (rule.decision === 'allow' && !isRead) decision = decision || 'allow';
    }
    return decision;
  }

  function audit(event, detail = {}) {
    const safe = {
      action: stripControl(detail.action || event).slice(0, 80),
      status: stripControl(detail.status || 'ok').slice(0, 40),
      preset: stripControl(detail.preset || '').slice(0, 40)
    };
    if (detail.path) safe.path = stripControl(detail.path).slice(0, 300);
    if (detail.command) safe.command = stripControl(detail.command).slice(0, 300);
    if (detail.package) safe.package = stripControl(detail.package).slice(0, 120);
    if (detail.tool) safe.tool = stripControl(detail.tool).slice(0, 80);
    if (detail.agentName) safe.agentName = stripControl(detail.agentName).slice(0, 80);
    if (detail.exitCode != null) safe.exitCode = Number(detail.exitCode) || 0;
    if (detail.error) safe.error = stripControl(detail.error).slice(0, 180);
    try {
      const vault = getVault();
      if (vault && typeof vault.logAudit === 'function') vault.logAudit(event, safe);
    } catch { /* ignore audit failures */ }
  }

  async function requestApproval(request) {
    const provider = runtime.approvalProvider;
    if (typeof provider === 'function') {
      try {
        return Boolean(await provider(request));
      } catch {
        return false;
      }
    }
    if (typeof window !== 'undefined' && window.PDLShell?.confirmSheet) {
      return new Promise((resolve) => {
        let settled = false;
        const finish = (value) => {
          if (settled) return;
          settled = true;
          resolve(value);
        };
        window.PDLShell.confirmSheet({
          title: request.title || 'Approve agent action?',
          message: request.message || '',
          confirmLabel: request.confirmLabel || 'Allow once',
          danger: !!request.danger
        }, () => finish(true));
        try {
          const wrap = document.getElementById('sheetWrap');
          if (wrap) {
            const observer = new MutationObserver(() => {
              if (wrap.hidden) { observer.disconnect(); finish(false); }
            });
            observer.observe(wrap, { attributes: true, attributeFilter: ['hidden'] });
          }
        } catch { /* ignore */ }
      });
    }
    return false;
  }

  /* ---------------- error sanitization ---------------- */

  function sanitizeError(error) {
    const raw = String(error?.message || error || 'Tool failed');
    if (/ENOENT|No such file or directory|not found on PATH|\/usr\/bin\/env/i.test(raw)) {
      return 'The terminal runtime is unavailable. Install Ubuntu in Terminal first.';
    }
    if (/EACCES|EPERM|permission denied/i.test(raw)) return 'Permission denied inside the workspace.';
    if (/EISDIR/i.test(raw)) return 'That path is a directory.';
    if (/ENOTDIR/i.test(raw)) return 'That path is not a directory.';
    if (/ENOSPC/i.test(raw)) return 'Not enough device storage for that file.';
    const clean = stripControl(raw).replace(/\s+/g, ' ').trim();
    if (!clean || /^Error:\s*$/i.test(clean) || /stack trace/i.test(clean)) return 'Tool failed safely.';
    return clean.slice(0, 240);
  }

  function denial(message = 'denied by user') {
    return { ok: false, error: message === 'blocked' ? 'blocked by permission policy' : message };
  }

  /* ---------------- virtual (IndexedDB vault) workspace ---------------- */

  function vaultImpl() {
    return getVault();
  }

  function remotePathForResult(clean) {
    return clean || '.';
  }

  async function vaultList(clean, options) {
    const vault = vaultImpl();
    if (!vault?.listProjectFiles) throw new Error('Project file store is unavailable');
    const projectId = activeProjectId(options);
    const all = (await vault.listProjectFiles(projectId)) || [];
    const prefix = clean ? `${clean}/` : '';
    const entries = [];
    const seen = new Set();
    for (const item of all) {
      const path = String(item?.path || '');
      if (clean && path !== clean && !path.startsWith(prefix)) continue;
      if (path === clean && !item?.isDir) {
        entries.push({ name: path.split('/').pop(), path, type: 'file', size: String(item?.content || '').length });
        seen.add(path);
        continue;
      }
      if (path === clean) continue;
      const rest = clean ? path.slice(prefix.length) : path;
      const slash = rest.indexOf('/');
      const name = slash === -1 ? rest : rest.slice(0, slash);
      const entryPath = clean ? `${clean}/${name}` : name;
      if (seen.has(entryPath)) continue;
      seen.add(entryPath);
      entries.push({ name, path: entryPath, type: slash === -1 ? (item?.isDir ? 'directory' : 'file') : 'directory', size: slash === -1 ? String(item?.content || '').length : 0 });
    }
    entries.sort((a, b) => a.path.localeCompare(b.path));
    return { ok: true, path: remotePathForResult(clean), entries, files: entries.map((e) => e.path), count: entries.length };
  }

  async function vaultRead(clean, options) {
    const vault = vaultImpl();
    if (!vault?.listProjectFiles) throw new Error('Project file store is unavailable');
    const projectId = activeProjectId(options);
    const all = (await vault.listProjectFiles(projectId)) || [];
    const record = all.find((item) => item && item.path === clean && !item.isDir);
    if (!record) throw new ToolInputError('File not found in the project workspace');
    return record;
  }

  async function vaultWrite(clean, content, options) {
    const vault = vaultImpl();
    if (!vault?.writeProjectFile) throw new Error('Project file store is unavailable');
    const projectId = activeProjectId(options);
    const text = String(content == null ? '' : content);
    await vault.writeProjectFile(projectId, clean, text, { encoding: 'utf8', source: options.source || 'agent' });
    return { ok: true, path: clean, bytes: byteLength(text), written: true };
  }

  async function vaultMkdir(clean, options) {
    const vault = vaultImpl();
    if (!vault?.writeProjectFile) throw new Error('Project file store is unavailable');
    const projectId = activeProjectId(options);
    await vault.writeProjectFile(projectId, clean, '', { isDir: true, source: options.source || 'agent' });
    return { ok: true, path: clean, created: true };
  }

  async function vaultDelete(clean, options) {
    const vault = vaultImpl();
    if (!vault?.listProjectFiles || !vault?.deleteProjectFile) throw new Error('Project file store is unavailable');
    const projectId = activeProjectId(options);
    const all = (await vault.listProjectFiles(projectId)) || [];
    const descendants = all.filter((item) => item && item.path && (item.path === clean || item.path.startsWith(`${clean}/`)));
    if (!descendants.length) throw new ToolInputError('Path not found in the project workspace');
    if (options.recursive === false && descendants.length > 1) {
      throw new ToolInputError('Directory is not empty; set recursive to delete a folder');
    }
    for (const item of descendants) {
      await vault.deleteProjectFile(projectId, item.path);
    }
    return { ok: true, path: clean, deleted: true, removed: descendants.length };
  }

  /* ---------------- injectable filesystem backend ---------------- */

  function callFsSync(fs, names, ...args) {
    for (const name of names) {
      if (typeof fs[name] === 'function') return fs[name](...args);
    }
    return undefined;
  }

  function hasAsyncFs(fs) {
    return !!(fs && !hasNodeFs(fs) && (typeof fs.readFile === 'function' || typeof fs.readdir === 'function'
      || typeof fs.writeFile === 'function'));
  }

  function nodeFsList(fs, confined) {
    const entries = callFsSync(fs, ['readdirSync'], confined.absolutePath, { withFileTypes: true });
    const out = [];
    for (const entry of entries || []) {
      const name = typeof entry === 'string' ? entry : entry.name;
      if (!name) continue;
      const childRel = confined.path ? `${confined.path}/${name}` : name;
      const childAbs = joinRoot(confined.root, childRel);
      const stat = statPathSync(fs, childAbs);
      const isDirectory = typeof entry === 'object' && typeof entry.isDirectory === 'function'
        ? entry.isDirectory()
        : !!(stat && typeof stat.isDirectory === 'function' && stat.isDirectory());
      out.push({
        name,
        path: childRel,
        type: isDirectory ? 'directory' : 'file',
        size: stat && !isDirectory ? Number(stat.size) || 0 : 0
      });
    }
    out.sort((a, b) => a.path.localeCompare(b.path));
    return { ok: true, path: remotePathForResult(confined.path), entries: out, files: out.map((e) => e.path), count: out.length };
  }

  function nodeFsRead(fs, confined) {
    const stat = statPathSync(fs, confined.absolutePath);
    if (!stat) throw new ToolInputError('File not found in the project workspace');
    if (typeof stat.isDirectory === 'function' && stat.isDirectory()) throw new ToolInputError('That path is a directory');
    if (Number(stat.size) > MAX_FILE_BYTES) throw new ToolInputError('File is larger than the 2 MB agent read limit');
    const raw = callFsSync(fs, ['readFileSync'], confined.absolutePath);
    const content = typeof raw === 'string' ? raw : String(raw ?? '');
    const truncated = content.length > MAX_READ_CHARS;
    return {
      ok: true,
      path: confined.path,
      content: truncated ? content.slice(0, MAX_READ_CHARS) : content,
      bytes: byteLength(content),
      truncated
    };
  }

  function ensureNodeParents(fs, confined) {
    if (!confined.path.includes('/')) return;
    const parts = confined.path.split('/');
    parts.pop();
    let rel = '';
    for (const part of parts) {
      rel = rel ? `${rel}/${part}` : part;
      const abs = joinRoot(confined.root, rel);
      const stat = statPathSync(fs, abs);
      if (!stat) callFsSync(fs, ['mkdirSync'], abs, { recursive: true });
    }
  }

  function nodeFsWrite(fs, confined, content) {
    const text = String(content == null ? '' : content);
    if (byteLength(text) > MAX_FILE_BYTES) throw new ToolInputError('File content is larger than the 2 MB agent write limit');
    ensureNodeParents(fs, confined);
    // Re-confine after creating parents so a symlink parent cannot slip through.
    confineWorkspacePathSync(confined.path, { root: confined.root, fs });
    callFsSync(fs, ['writeFileSync'], confined.absolutePath, text, 'utf8');
    return { ok: true, path: confined.path, bytes: byteLength(text), written: true };
  }

  function nodeFsMkdir(fs, confined) {
    callFsSync(fs, ['mkdirSync'], confined.absolutePath, { recursive: true });
    return { ok: true, path: confined.path, created: true };
  }

  function nodeFsDelete(fs, confined, { recursive = true } = {}) {
    if (!confined.path) throw new ToolInputError('Refusing to delete the workspace root');
    const stat = statPathSync(fs, confined.absolutePath);
    if (!stat) throw new ToolInputError('Path not found in the project workspace');
    const isDir = typeof stat.isDirectory === 'function' && stat.isDirectory();
    if (isDir) {
      if (!recursive) {
        let entries = [];
        try { entries = callFsSync(fs, ['readdirSync'], confined.absolutePath) || []; } catch { entries = []; }
        if (entries.length) throw new ToolInputError('Directory is not empty; set recursive to delete a folder');
      }
      callFsSync(fs, ['rmSync'], confined.absolutePath, { recursive: !!recursive, force: false });
    } else {
      if (!recursive) {
        // Deleting a single file is always allowed even with recursive:false.
      }
      callFsSync(fs, ['unlinkSync'], confined.absolutePath);
    }
    return { ok: true, path: confined.path, deleted: true };
  }

  async function asyncFsCall(fs, names, ...args) {
    for (const name of names) {
      if (typeof fs[name] === 'function') return await fs[name](...args);
    }
    return undefined;
  }

  /* ---------------- tool validation ---------------- */

  function normalizeArgs(rawArgs) {
    if (rawArgs == null) return {};
    if (typeof rawArgs === 'string') {
      if (!rawArgs.trim()) return {};
      try {
        const parsed = JSON.parse(rawArgs);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Tool arguments must be a JSON object');
        return parsed;
      } catch (err) {
        if (/Malformed tool arguments/.test(err.message)) throw new ToolInputError(err.message);
        throw new ToolInputError(`Malformed tool arguments JSON: ${err.message}`);
      }
    }
    if (typeof rawArgs !== 'object' || Array.isArray(rawArgs)) throw new ToolInputError('Tool arguments must be an object');
    return rawArgs;
  }

  function requirePathArg(args, key = 'path', { allowRoot = false } = {}) {
    if (typeof args[key] !== 'string') throw new ToolInputError(`${key} must be a string`);
    return normalizeWorkspacePath(args[key], { allowRoot });
  }

  function requireStringArg(args, key, { allowEmpty = false } = {}) {
    if (typeof args[key] !== 'string') throw new ToolInputError(`${key} must be a string`);
    if (!allowEmpty && !args[key].trim()) throw new ToolInputError(`${key} cannot be empty`);
    return allowEmpty ? args[key] : args[key].trim();
  }

  function requirePositiveNumber(value, name, { fallback, max }) {
    if (value == null) return fallback;
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) throw new ToolInputError(`${name} must be a positive number`);
    return Math.min(max, Math.max(100, Math.round(n)));
  }

  function validateArgs(name, rawArgs) {
    const args = normalizeArgs(rawArgs);
    switch (name) {
      case 'list_files':
        return { path: args.path == null || args.path === '.' || args.path === '' ? '' : requirePathArg(args, 'path', { allowRoot: true }) };
      case 'read_file':
        return { path: requirePathArg(args, 'path') };
      case 'write_file': {
        if (typeof args.content !== 'string') throw new ToolInputError('content must be a string');
        return { path: requirePathArg(args, 'path'), content: args.content };
      }
      case 'edit_file': {
        const oldText = typeof args.oldText === 'string' ? args.oldText : args.old_string;
        const newText = typeof args.newText === 'string' ? args.newText : args.new_string;
        if (typeof oldText !== 'string' || !oldText.length) throw new ToolInputError('oldText must be a non-empty string');
        if (typeof newText !== 'string') throw new ToolInputError('newText must be a string');
        return { path: requirePathArg(args, 'path'), oldText, newText, replaceAll: !!args.replaceAll };
      }
      case 'delete_file':
        return { path: requirePathArg(args, 'path'), recursive: args.recursive !== false };
      case 'mkdir':
        return { path: requirePathArg(args, 'path') };
      case 'shell_exec': {
        const command = requireStringArg(args, 'command');
        if (/[\x00]/.test(command)) throw new ToolInputError('command contains a NUL byte');
        if (command.length > 32768) throw new ToolInputError('command is too long');
        const timeoutMs = requirePositiveNumber(args.timeoutMs, 'timeoutMs', { fallback: DEFAULT_TIMEOUT_MS, max: 600000 });
        return { command, timeoutMs };
      }
      case 'install_package': {
        const pkg = requireStringArg(args, 'package' == null ? 'name' : (args.package != null ? 'package' : 'name'));
        const manager = String(args.manager || 'npm').trim().toLowerCase();
        if (!['npm', 'pip', 'apt'].includes(manager)) throw new ToolInputError('manager must be npm, pip, or apt');
        if (manager === 'apt' && !/^[a-z0-9][a-z0-9+.-]*$/.test(pkg)) throw new ToolInputError('Invalid apt package name');
        if (manager === 'npm' && !/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._+-]*(?:@[A-Za-z0-9][A-Za-z0-9._+-]*)?$/i.test(pkg)) {
          throw new ToolInputError('Invalid npm package name');
        }
        if (manager === 'pip' && !/^[A-Za-z0-9][A-Za-z0-9._+-]*(?:\[[A-Za-z0-9,._-]+\])?(?:[=<>!~]=?[A-Za-z0-9._*+-]+)?$/.test(pkg)) {
          throw new ToolInputError('Invalid pip package name');
        }
        const timeoutMs = requirePositiveNumber(args.timeoutMs, 'timeoutMs', { fallback: 300000, max: 600000 });
        return { package: pkg, manager, timeoutMs };
      }
      case 'git': {
        const action = String(args.action || '').trim().toLowerCase();
        const allowed = ['status','diff','log','branch','show','add','commit','push','pull','fetch','remote'];
        if (!allowed.includes(action)) throw new ToolInputError(`git action must be one of: ${allowed.join(', ')}`);
        const safeArg = (v, label) => {
          const sv = String(v == null ? '' : v).trim();
          if (!sv) return '';
          if (/[\x00\r\n]/.test(sv)) throw new ToolInputError(`${label} contains invalid characters`);
          if (/[;&|`$><(){}!]/.test(sv)) throw new ToolInputError(`${label} contains unsafe shell characters`);
          if (sv.length > 500) throw new ToolInputError(`${label} is too long`);
          return sv;
        };
        const extra = safeArg(args.args, 'args');
        const message = String(args.message == null ? '' : args.message);
        if (action === 'commit' && !message.trim()) throw new ToolInputError('commit message is required');
        if (message.length > 2000) throw new ToolInputError('message is too long');
        if (/[\x00]/.test(message)) throw new ToolInputError('message contains invalid characters');
        const remote = safeArg(args.remote || ((action === 'push' || action === 'pull' || action === 'fetch') ? 'origin' : ''), 'remote');
        const branch = safeArg(args.branch, 'branch');
        const timeoutMs = requirePositiveNumber(args.timeoutMs, 'timeoutMs', { fallback: 120000, max: 600000 });
        return { action, args: extra, message, remote, branch, timeoutMs };
      }
      case 'web_fetch': {
        const url = requireStringArg(args, 'url');
        let parsed;
        try { parsed = new URL(url); } catch { throw new ToolInputError('url must be a valid URL'); }
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new ToolInputError('only http(s) URLs are allowed');
        const host = String(parsed.hostname || '').toLowerCase();
        const isPrivateIp = (h) => /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.|169\.254\.|0\.)/.test(h) || h === '::1' || h === '0.0.0.0';
        if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || isPrivateIp(host)) {
          throw new ToolInputError('local/private URLs are not allowed');
        }
        const method = String(args.method || 'GET').toUpperCase();
        if (!['GET', 'POST'].includes(method)) throw new ToolInputError('method must be GET or POST');
        const body = typeof args.body === 'string' ? args.body : '';
        if (body.length > 200000) throw new ToolInputError('body is too large');
        const maxChars = requirePositiveNumber(args.maxChars, 'maxChars', { fallback: 20000, max: 200000 });
        const headers = (args.headers && typeof args.headers === 'object' && !Array.isArray(args.headers)) ? args.headers : {};
        return { url: parsed.toString(), method, headers, body, maxChars };
      }
      case 'plan_todo': {
        const action = String(args.action || '').trim().toLowerCase();
        const allowed = ['list','add','update','remove','clear','set'];
        if (!allowed.includes(action)) throw new ToolInputError(`plan_todo action must be one of: ${allowed.join(', ')}`);
        const text = String(args.text == null ? '' : args.text).trim().slice(0, 500);
        const id = String(args.id == null ? '' : args.id).trim().slice(0, 80);
        const done = typeof args.done === 'boolean' ? args.done : null;
        const items = Array.isArray(args.items) ? args.items.map((t) => String(t || '').trim().slice(0, 500)).filter(Boolean).slice(0, 100) : null;
        if (action === 'add' && !text) throw new ToolInputError('text is required for add');
        if ((action === 'update' || action === 'remove') && !id) throw new ToolInputError('id is required');
        return { action, text, id, done, items };
      }
      case 'system_info':
        return {};
      default:
        throw new ToolInputError(`Unknown agent tool: ${name}`);
    }
  }

  /* ---------------- shell execution ---------------- */

  function byteLength(text) {
    const value = String(text == null ? '' : text);
    try {
      if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(value).length;
    } catch { /* ignore */ }
    return value.length;
  }

  function capOutput(text) {
    const value = String(text == null ? '' : text);
    if (byteLength(value) <= OUTPUT_CAP_BYTES) return { output: value, truncated: false };
    let lo = 0;
    let hi = value.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (byteLength(value.slice(0, mid)) <= OUTPUT_CAP_BYTES) lo = mid;
      else hi = mid - 1;
    }
    return { output: value.slice(0, lo), truncated: true };
  }

  function commandPrefix(manager, pkg) {
    if (manager === 'apt') return `apt-get install -y ${pkg}`;
    if (manager === 'pip') return `python3 -m pip install ${pkg}`;
    return `npm install ${pkg}`;
  }

  async function runShellCommand(command, { timeoutMs = DEFAULT_TIMEOUT_MS, signal = null, options = {}, event = 'agent.shell.exec', toolName = 'shell_exec' } = {}) {
    const policy = resolvePolicy(options);
    const settings = getSettings();
    let workspaceRoot = '';
    try { workspaceRoot = rootOf(options); } catch (error) { return { ok: false, error: sanitizeError(error) }; }
    if (!workspaceRoot) return { ok: false, error: 'Invalid workspace root' };
    const baseAudit = { action: event, preset: policy.preset, command, path: workspaceRoot };
    if (policy.preset === 'plan_only') {
      audit(event, { ...baseAudit, status: 'blocked', error: 'blocked by Plan only preset' });
      return { ok: false, error: 'blocked by Plan only preset', blocked: true };
    }
    const dangerousCheck = settings?.isDangerousCommand;
    if (typeof dangerousCheck === 'function' && dangerousCheck(command)) {
      audit(event, { ...baseAudit, status: 'blocked', error: 'Blocked dangerous command' });
      return { ok: false, error: 'Blocked dangerous command', blocked: true };
    }
    if (typeof settings?.canExecute === 'function' && settings.canExecute(command) === false) {
      audit(event, { ...baseAudit, status: 'blocked', error: 'Blocked by permission rule or dangerous command' });
      return { ok: false, error: 'Blocked by permission rule', blocked: true };
    }
    if (policy.preset === 'always_ask') {
      const approved = await requestApproval({
        kind: toolName,
        tool: toolName,
        command,
        preset: policy.preset,
        title: 'Run this command?',
        message: command,
        confirmLabel: 'Allow once'
      });
      if (!approved) {
        audit(event, { ...baseAudit, status: 'denied' });
        return denial('denied by user');
      }
    } else if (typeof settings?.gateCommand === 'function') {
      const allowForGate = policy.preset === 'auto_safe' ? true : policy.allowAll;
      let allowed;
      try {
        allowed = await settings.gateCommand(command, { allowAll: allowForGate, preset: policy.preset });
      } catch {
        allowed = false;
      }
      if (allowed === false) {
        const blocked = typeof dangerousCheck === 'function' && dangerousCheck(command);
        const deniedByRule = typeof settings?.isDeniedCommand === 'function' && settings.isDeniedCommand(command);
        if (blocked) {
          audit(event, { ...baseAudit, status: 'blocked', error: 'Blocked dangerous command' });
          return { ok: false, error: 'Blocked dangerous command', blocked: true };
        }
        if (deniedByRule) {
          audit(event, { ...baseAudit, status: 'blocked', error: 'Blocked by permission rule' });
          return { ok: false, error: 'Blocked by permission rule', blocked: true };
        }
        audit(event, { ...baseAudit, status: 'denied', error: 'denied by user' });
        return denial('denied by user');
      }
    } else {
      // No settings module: only auto-safe or explicit allowAll may run.
      if (!(policy.preset === 'auto_safe' || policy.allowAll)) {
        audit(event, { ...baseAudit, status: 'denied', error: 'denied by user' });
        return denial('denied by user');
      }
    }

    if (signal?.aborted) {
      audit(event, { ...baseAudit, status: 'stopped' });
      return { ok: false, error: 'stopped', cancelled: true };
    }

    const runner = runtime.shell || null;
    const terminal = typeof window !== 'undefined' ? window.PDLTerminal : null;
    let runFn = null;
    let cancelFn = null;
    if (typeof runner === 'function') runFn = runner;
    else if (runner && typeof runner.runCommand === 'function') {
      runFn = runner.runCommand.bind(runner);
      cancelFn = typeof runner.cancel === 'function' ? runner.cancel.bind(runner) : null;
    } else if (terminal && typeof terminal.runCommand === 'function') {
      runFn = terminal.runCommand.bind(terminal);
      cancelFn = typeof terminal.cancelCommand === 'function' ? terminal.cancelCommand.bind(terminal) : null;
    }
    if (!runFn) {
      audit(event, { ...baseAudit, status: 'error', error: 'Native Linux is unavailable' });
      return { ok: false, error: 'Native Linux is unavailable. Install Ubuntu in the Terminal tab.' };
    }

    const started = runtime.clock();
    let timer = null;
    let abortListener = null;
    let settled = false;
    const result = await new Promise((resolve) => {
      const finish = (value) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (signal && abortListener) {
          try { signal.removeEventListener('abort', abortListener); } catch { /* ignore */ }
        }
        resolve(value);
      };
      if (signal) {
        abortListener = () => {
          try { cancelFn?.(); } catch { /* ignore */ }
          finish({ ok: false, error: 'stopped', cancelled: true });
        };
        try { signal.addEventListener('abort', abortListener, { once: true }); } catch { /* ignore */ }
      }
      timer = setTimeout(() => {
        try { cancelFn?.(); } catch { /* ignore */ }
        finish({ ok: false, error: `Command timed out after ${Math.round(timeoutMs / 1000)}s`, timedOut: true });
      }, timeoutMs);
      try {
        Promise.resolve(runFn(command, { echo: false, timeoutMs, signal, cwd: workspaceRoot, workspaceRoot, projectId: activeProjectId(options) }))
          .then((value) => finish({ raw: value }))
          .catch((error) => finish({ thrown: error }));
      } catch (error) {
        finish({ thrown: error });
      }
    });

    if (result.cancelled || result.timedOut) {
      audit(event, { ...baseAudit, status: result.timedOut ? 'timeout' : 'stopped', error: result.error });
      return { ok: false, error: result.error, timedOut: !!result.timedOut, cancelled: !!result.cancelled };
    }
    if (result.thrown) {
      const message = sanitizeError(result.thrown);
      audit(event, { ...baseAudit, status: 'error', error: message });
      return { ok: false, error: message };
    }

    const raw = result.raw;
    let code = 0;
    let outputText = '';
    let truncatedFlag = false;
    let ms = null;
    if (typeof raw === 'string') {
      outputText = raw;
    } else if (raw && typeof raw === 'object') {
      if (raw.ok === false && raw.code == null) {
        const message = sanitizeError(raw.error || 'Command failed');
        audit(event, { ...baseAudit, status: 'error', error: message });
        return { ok: false, error: message };
      }
      code = raw.code != null ? Number(raw.code) : (raw.exitCode != null ? Number(raw.exitCode) : 0);
      outputText = raw.output != null ? String(raw.output) : (raw.stdout != null ? String(raw.stdout) : '');
      if (raw.stderr && !outputText) outputText = String(raw.stderr);
      truncatedFlag = !!raw.truncated;
      if (raw.ms != null) ms = Number(raw.ms);
    }
    const capped = capOutput(outputText);
    const output = capped.output === '' ? '(no output)' : capped.output;
    const truncated = !!(capped.truncated || truncatedFlag);
    const elapsedMs = Number.isFinite(ms) ? ms : Math.max(0, runtime.clock() - started);
    const ok = Number.isFinite(code) && code === 0;
    audit(event, { ...baseAudit, status: ok ? 'done' : 'error', exitCode: Number.isFinite(code) ? code : 1, error: ok ? '' : `exit ${code}` });
    return {
      ok,
      code: Number.isFinite(code) ? code : 1,
      exitCode: Number.isFinite(code) ? code : 1,
      output,
      truncated,
      ms: elapsedMs,
      ...(ok ? {} : { error: `Command exited with code ${Number.isFinite(code) ? code : 1}` })
    };
  }

  /* ---------------- tool dispatcher ---------------- */

  async function executeTool(name, rawArgs = {}, options = {}) {
    const toolName = String(name || '').trim();
    if (!toolName) return { ok: false, error: 'Tool name is required' };
    const isKnown = READ_TOOLS.has(toolName) || MUTATION_TOOLS.has(toolName) || SHELL_TOOLS.has(toolName);
    if (!isKnown) return { ok: false, error: `Unknown agent tool: ${toolName}` };

    let args;
    try {
      args = validateArgs(toolName, rawArgs);
    } catch (error) {
      const message = sanitizeError(error);
      const policy = resolvePolicy(options);
      audit(`agent.${toolName}`, { action: 'agent.tool', tool: toolName, status: 'error', error: message, preset: policy.preset });
      return { ok: false, error: message };
    }

    const policy = resolvePolicy(options);
    const isRead = READ_TOOLS.has(toolName);
    const projectId = activeProjectId(options);
    const fs = getFs();
    const useNodeFs = hasNodeFs(fs);
    const useAsyncFs = hasAsyncFs(fs);
    const eventName = toolName === 'shell_exec' ? 'agent.shell.exec'
      : toolName === 'install_package' ? 'agent.install_package'
        : toolName.startsWith('list') ? 'agent.file.list'
          : `agent.file.${toolName.replace('_file', '')}`;
    const auditBase = {
      action: toolName,
      preset: policy.preset,
      tool: toolName,
      path: args.path || '',
      package: args.package || '',
      agentName: String(options.agentName || 'Quantum AI')
    };

    try {
      // Shell and install tools are always routed through the command gate.
      if (toolName === 'shell_exec') {
        return await runShellCommand(args.command, { timeoutMs: args.timeoutMs, signal: options.signal || null, options, event: 'agent.shell.exec', toolName });
      }
      if (toolName === 'install_package') {
        const command = commandPrefix(args.manager, args.package);
        const res = await runShellCommand(command, { timeoutMs: args.timeoutMs, signal: options.signal || null, options, event: 'agent.install_package', toolName });
        return { ...res, package: args.package, manager: args.manager, command };
      }
      if (toolName === 'git') {
        const a = args;
        const q = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;
        let command = '';
        if (a.action === 'status') command = `git status${a.args ? ' ' + a.args : ''}`;
        else if (a.action === 'diff') command = `git diff${a.args ? ' ' + a.args : ''}`;
        else if (a.action === 'log') command = `git log --oneline -n 20${a.args ? ' ' + a.args : ''}`;
        else if (a.action === 'branch') command = `git branch${a.args ? ' ' + a.args : ''}`;
        else if (a.action === 'show') command = `git show${a.args ? ' ' + a.args : ' --stat --oneline HEAD'}`;
        else if (a.action === 'add') command = `git add ${a.args || '.'}`;
        else if (a.action === 'commit') command = `git commit -m ${q(a.message)}${a.args ? ' ' + a.args : ''}`;
        else if (a.action === 'push') command = `git push ${a.remote || 'origin'}${a.branch ? ' ' + q(a.branch) : ''}${a.args ? ' ' + a.args : ''}`;
        else if (a.action === 'pull') command = `git pull ${a.remote || 'origin'}${a.branch ? ' ' + q(a.branch) : ''}${a.args ? ' ' + a.args : ''}`;
        else if (a.action === 'fetch') command = `git fetch ${a.remote || 'origin'}${a.branch ? ' ' + q(a.branch) : ''}${a.args ? ' ' + a.args : ''}`;
        else if (a.action === 'remote') command = `git remote ${a.args || '-v'}`;
        else return { ok: false, error: `Unsupported git action: ${a.action}` };
        const res = await runShellCommand(command, { timeoutMs: a.timeoutMs, signal: options.signal || null, options, event: 'agent.shell.exec', toolName: 'git' });
        return { ...res, action: a.action, command };
      }

      if (options.signal?.aborted) {
        audit(eventName, { ...auditBase, status: 'stopped' });
        return { ok: false, error: 'stopped', cancelled: true };
      }

      if (policy.preset === 'plan_only' && !isRead) {
        audit(eventName, { ...auditBase, status: 'blocked', error: 'blocked by Plan only preset' });
        return { ok: false, error: 'blocked by Plan only preset', blocked: true };
      }

      const ruleTarget = args.path || args.package || '';
      const ruleDecision = ruleDecisionForTool(policy.permissions, toolName, ruleTarget, isRead);
      if (ruleDecision === 'deny') {
        audit(eventName, { ...auditBase, status: 'blocked', error: 'blocked by permission rule' });
        return { ok: false, error: 'Blocked by permission rule', blocked: true };
      }

      // Approval policy:
      //  - plan_only: read-only tools only (mutations blocked above)
      //  - always_ask: every file action asks
      //  - auto_safe: confined safe actions run automatically
      //  - smart: reads/list auto; mutations ask unless Allow all is ON
      let needsApproval = false;
      if (policy.preset === 'always_ask') needsApproval = true;
      else if (policy.preset === 'auto_safe') needsApproval = false;
      else needsApproval = !isRead && !policy.allowAll;
      if (ruleDecision === 'allow' && policy.preset !== 'always_ask') needsApproval = false;
      if (ruleDecision === 'ask') needsApproval = true;

      if (needsApproval) {
        const approved = await requestApproval({
          kind: toolName,
          tool: toolName,
          path: args.path,
          command: args.command,
          package: args.package,
          preset: policy.preset,
          title: `Approve ${toolName.replace(/_/g, ' ')}?`,
          message: args.path ? `Workspace path: ${args.path}` : 'Allow this agent action once?',
          confirmLabel: 'Allow once'
        });
        if (!approved) {
          audit(eventName, { ...auditBase, status: 'denied', error: 'denied by user' });
          return denial('denied by user');
        }
      }

      if (toolName === 'system_info') {
        const safe = (v) => {
          try { return JSON.parse(JSON.stringify(v)); } catch { return String(v); }
        };
        const nav = (typeof navigator !== 'undefined') ? navigator : {};
        const settings = getSettings();
        const vault = getVault();
        const providers = (typeof window !== 'undefined' && window.PDLProviders) ? window.PDLProviders : null;
        const harnesses = (typeof window !== 'undefined' && window.PDLHarnesses) ? window.PDLHarnesses : null;
        let providerStates = [];
        try {
          const list = providers?.PROVIDERS || [];
          providerStates = list.map((p) => {
            const st = providers?.getProviderState?.(p.id) || {};
            return { id: p.id, name: p.name, connected: !!st.connected, enabled: providers?.isEnabled?.(p.id) !== false, hasKey: !!st.hasKey, lastTestedAt: st.lastTestedAt || null, lastError: st.lastError ? String(st.lastError).slice(0, 120) : '' };
          });
        } catch {}
        let cliStates = [];
        try { cliStates = (harnesses?.getHarnessStates?.() || []).map((s) => ({ id: s.id, name: s.name, installed: !!s.installed, ready: !!s.ready, version: s.version || '' })); } catch {}
        let project = null;
        try {
          const pid = activeProjectId(options);
          const p = (vault?.loadProjects?.() || []).find((x)=>x.id===pid);
          project = p ? { id: p.id, name: p.name, type: p.type } : { id: pid };
        } catch {}
        const info = {
          ok: true,
          app: {
            version: window.PDLSettings?.version || '',
            platform: nav.platform || '',
            userAgent: String(nav.userAgent || '').slice(0, 120),
            online: !!nav.onLine
          },
          runtime: {
            linux: (typeof window !== 'undefined' && window.PDLTerminal?.state?.()?.linux) || null
          },
          project,
          permissions: {
            preset: settings?.getPermissionPreset?.() || 'smart',
            allowAll: !!(options.allowAll)
          },
          memory: {
            total: window.PDLMemory?.count?.() || 0,
            global: window.PDLMemory?.count?.({ scope: 'global' }) || 0,
            project: project?.id ? (window.PDLMemory?.count?.({ scope: 'project', projectId: project.id }) || 0) : 0
          },
          automations: { total: (window.PDLAutomation?.list?.() || []).length },
          providers: providerStates,
          clis: cliStates,
          tools: toolDefinitions().map((t)=>t.name)
        };
        return safe(info);
      }

      if (toolName === 'web_fetch') {
        try {
          const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const timeout = setTimeout(() => { try { controller?.abort(); } catch {} }, 20000);
          const res = await fetch(args.url, {
            method: args.method,
            headers: args.headers || {},
            body: args.method === 'POST' ? (args.body || '') : undefined,
            signal: controller?.signal
          }).finally(() => clearTimeout(timeout));
          const ct = String(res.headers.get('content-type') || '');
          let text = await res.text();
          const truncated = text.length > args.maxChars;
          if (truncated) text = text.slice(0, args.maxChars);
          audit(eventName, { ...auditBase, status: 'done', url: args.url });
          return { ok: res.ok, status: res.status, url: args.url, contentType: ct, content: text, truncated, preset: policy.preset };
        } catch (err) {
          const message = sanitizeError(err);
          audit(eventName, { ...auditBase, status: 'error', error: message, url: args.url });
          return { ok: false, error: message, url: args.url };
        }
      }

      if (toolName === 'plan_todo') {
        const key = `ql.plan_todo.v1.${projectId || 'default'}`;
        const readTodos = () => {
          try { const raw = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(raw) ? raw : []; } catch { return []; }
        };
        const writeTodos = (items) => { try { localStorage.setItem(key, JSON.stringify(items.slice(0, 200))); } catch {} };
        let todos = readTodos();
        if (args.action === 'list') {
          // read-only
        } else if (args.action === 'add') {
          todos.push({ id: `todo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,6)}`, text: args.text, done: false, at: Date.now() });
          writeTodos(todos);
        } else if (args.action === 'update') {
          const t = todos.find((x) => x.id === args.id);
          if (!t) return { ok: false, error: `Todo not found: ${args.id}` };
          if (args.text) t.text = args.text;
          if (args.done !== null) t.done = !!args.done;
          t.updatedAt = Date.now();
          writeTodos(todos);
        } else if (args.action === 'remove') {
          const before = todos.length;
          todos = todos.filter((x) => x.id !== args.id);
          if (todos.length === before) return { ok: false, error: `Todo not found: ${args.id}` };
          writeTodos(todos);
        } else if (args.action === 'clear') {
          todos = [];
          writeTodos(todos);
        } else if (args.action === 'set') {
          const items = Array.isArray(args.items) ? args.items : [];
          todos = items.map((text) => ({ id: `todo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,6)}`, text: String(text), done: false, at: Date.now() }));
          writeTodos(todos);
        }
        audit(eventName, { ...auditBase, status: 'done', todoCount: todos.length });
        return { ok: true, action: args.action, todos, count: todos.length, preset: policy.preset };
      }

      // Confinement runs before any filesystem access (including realpath/symlink checks).
      let confined = null;
      if (args.path !== undefined) {
        confined = confineWorkspacePathSync(args.path, { root: options.root || runtime.root, fs: useNodeFs ? fs : null, allowRoot: toolName === 'list_files' });
      }

      if (toolName === 'list_files') {
        let res;
        if (useNodeFs) res = nodeFsList(fs, confined);
        else if (useAsyncFs) {
          const list = await asyncFsCall(fs, ['readdir', 'list'], confined.path, { withFileTypes: true });
          const entries = (Array.isArray(list) ? list : []).map((item) => typeof item === 'string'
            ? { name: item, path: confined.path ? `${confined.path}/${item}` : item, type: 'file', size: 0 }
            : { name: item.name, path: item.path || (confined.path ? `${confined.path}/${item.name}` : item.name), type: item.isDirectory ? 'directory' : 'file', size: item.size || 0 });
          res = { ok: true, path: remotePathForResult(confined.path), entries, files: entries.map((e) => e.path), count: entries.length };
        } else res = await vaultList(confined.path, { ...options, projectId });
        audit(eventName, { ...auditBase, status: 'done' });
        return { ...res, preset: policy.preset };
      }

      if (toolName === 'read_file') {
        let res;
        if (useNodeFs) res = nodeFsRead(fs, confined);
        else if (useAsyncFs) {
          const raw = await asyncFsCall(fs, ['readFile', 'read'], confined.path, 'utf8');
          const content = typeof raw === 'string' ? raw : String(raw ?? '');
          const truncated = content.length > MAX_READ_CHARS;
          res = { ok: true, path: confined.path, content: truncated ? content.slice(0, MAX_READ_CHARS) : content, bytes: byteLength(content), truncated };
        } else {
          const record = await vaultRead(confined.path, { ...options, projectId });
          const content = String(record.content ?? '');
          const truncated = content.length > MAX_READ_CHARS;
          res = { ok: true, path: confined.path, content: truncated ? content.slice(0, MAX_READ_CHARS) : content, bytes: byteLength(content), truncated };
        }
        audit(eventName, { ...auditBase, status: 'done' });
        return { ...res, preset: policy.preset };
      }

      if (toolName === 'write_file') {
        let res;
        if (useNodeFs) res = nodeFsWrite(fs, confined, args.content);
        else if (useAsyncFs) {
          await asyncFsCall(fs, ['writeFile', 'write'], confined.path, args.content, 'utf8');
          res = { ok: true, path: confined.path, bytes: byteLength(args.content), written: true };
        } else res = await vaultWrite(confined.path, args.content, { ...options, projectId, source: 'agent' });
        if (!useNodeFs && !useAsyncFs) {
          try { window.dispatchEvent(new CustomEvent('pdl:workspace-reload', { detail: { projectId } })); } catch { /* ignore */ }
        }
        audit(eventName, { ...auditBase, status: 'done' });
        return { ...res, preset: policy.preset };
      }

      if (toolName === 'edit_file') {
        let current;
        if (useNodeFs) current = nodeFsRead(fs, confined).content;
        else if (useAsyncFs) current = String(await asyncFsCall(fs, ['readFile', 'read'], confined.path, 'utf8') ?? '');
        else current = String((await vaultRead(confined.path, { ...options, projectId })).content ?? '');
        const occurrences = current.split(args.oldText).length - 1;
        if (occurrences === 0) throw new ToolInputError('oldText was not found in the file');
        if (occurrences > 1 && !args.replaceAll) throw new ToolInputError('oldText matched multiple times; provide more context or set replaceAll');
        const next = args.replaceAll ? current.split(args.oldText).join(args.newText) : current.replace(args.oldText, args.newText);
        let res;
        if (useNodeFs) res = nodeFsWrite(fs, confined, next);
        else if (useAsyncFs) {
          await asyncFsCall(fs, ['writeFile', 'write'], confined.path, next, 'utf8');
          res = { ok: true, path: confined.path, bytes: byteLength(next), written: true };
        } else res = await vaultWrite(confined.path, next, { ...options, projectId, source: 'agent' });
        if (!useNodeFs && !useAsyncFs) {
          try { window.dispatchEvent(new CustomEvent('pdl:workspace-reload', { detail: { projectId } })); } catch { /* ignore */ }
        }
        audit(eventName, { ...auditBase, status: 'done' });
        return { ...res, replaced: occurrences, preset: policy.preset };
      }

      if (toolName === 'mkdir') {
        let res;
        if (useNodeFs) res = nodeFsMkdir(fs, confined);
        else if (useAsyncFs) {
          await asyncFsCall(fs, ['mkdir'], confined.path, { recursive: true });
          res = { ok: true, path: confined.path, created: true };
        } else res = await vaultMkdir(confined.path, { ...options, projectId, source: 'agent' });
        if (!useNodeFs && !useAsyncFs) {
          try { window.dispatchEvent(new CustomEvent('pdl:workspace-reload', { detail: { projectId } })); } catch { /* ignore */ }
        }
        audit(eventName, { ...auditBase, status: 'done' });
        return { ...res, preset: policy.preset };
      }

      if (toolName === 'delete_file') {
        let res;
        if (useNodeFs) res = nodeFsDelete(fs, confined, { recursive: args.recursive });
        else if (useAsyncFs) {
          await asyncFsCall(fs, ['rm', 'unlink', 'remove'], confined.path, { recursive: args.recursive });
          res = { ok: true, path: confined.path, deleted: true };
        } else res = await vaultDelete(confined.path, { ...options, projectId, recursive: args.recursive });
        if (!useNodeFs && !useAsyncFs) {
          try { window.dispatchEvent(new CustomEvent('pdl:workspace-reload', { detail: { projectId } })); } catch { /* ignore */ }
        }
        audit(eventName, { ...auditBase, status: 'done' });
        return { ...res, preset: policy.preset };
      }

      return { ok: false, error: `Unknown agent tool: ${toolName}` };
    } catch (error) {
      const message = sanitizeError(error);
      audit(eventName, { ...auditBase, status: 'error', error: message });
      return { ok: false, error: message };
    }
  }

  const TOOL_DEFINITIONS = Object.freeze([
    {
      name: 'list_files',
      description: 'List files and folders inside the active project workspace. Paths are confined to the project root.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Workspace-relative folder (default: project root).' } },
        additionalProperties: false
      }
    },
    {
      name: 'read_file',
      description: 'Read a UTF-8 text file inside the active project workspace.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Workspace-relative file path.' } },
        required: ['path'],
        additionalProperties: false
      }
    },
    {
      name: 'write_file',
      description: 'Create or overwrite a file inside the active project workspace. Requires approval unless Auto safe / Allow all is enabled.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Workspace-relative file path.' },
          content: { type: 'string', description: 'Full UTF-8 file content.' }
        },
        required: ['path', 'content'],
        additionalProperties: false
      }
    },
    {
      name: 'edit_file',
      description: 'Replace exact text in an existing workspace file. Fails if oldText is missing or ambiguous.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          oldText: { type: 'string' },
          newText: { type: 'string' },
          replaceAll: { type: 'boolean' }
        },
        required: ['path', 'oldText', 'newText'],
        additionalProperties: false
      }
    },
    {
      name: 'delete_file',
      description: 'Delete a file or folder inside the active project workspace. Deleting the workspace root is refused.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          recursive: { type: 'boolean' }
        },
        required: ['path'],
        additionalProperties: false
      }
    },
    {
      name: 'mkdir',
      description: 'Create a directory inside the active project workspace.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
        additionalProperties: false
      }
    },
    {
      name: 'shell_exec',
      description: 'Run a shell command in the on-device Ubuntu workspace through the permission and dangerous-command gate. Requires approval unless Auto safe / Allow all is enabled; dangerous commands are always refused.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Exact shell command to execute.' },
          timeoutMs: { type: 'number', description: 'Optional timeout in milliseconds (max 10 minutes).' }
        },
        required: ['command'],
        additionalProperties: false
      }
    },
    {
      name: 'install_package',
      description: 'Install an npm, pip, or apt package inside the Ubuntu workspace after approval and command safety checks.',
      parameters: {
        type: 'object',
        properties: {
          package: { type: 'string', description: 'Package name (no shell metacharacters).' },
          manager: { type: 'string', enum: ['npm', 'pip', 'apt'] },
          timeoutMs: { type: 'number' }
        },
        required: ['package'],
        additionalProperties: false
      }
    },
    {
      name: 'git',
      description: 'Run a safe git/gh action in the active project workspace (status, diff, log, branch, show, add, commit, push, pull, fetch, remote). Commands go through the same permission and dangerous-command gate as shell_exec.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['status','diff','log','branch','show','add','commit','push','pull','fetch','remote'] },
          args: { type: 'string', description: 'Optional safe extra args (e.g. file path, branch name, --staged). No shell metacharacters.' },
          message: { type: 'string', description: 'Commit message (required for commit).' },
          remote: { type: 'string', description: 'Remote name for push/pull/fetch (default origin).' },
          branch: { type: 'string', description: 'Branch name for push/pull/fetch/checkout-like actions.' },
          timeoutMs: { type: 'number' }
        },
        required: ['action'],
        additionalProperties: false
      }
    },
    {
      name: 'web_fetch',
      description: 'Fetch an http(s) URL and return the response text (read-only). Useful for docs/APIs. Local/private URLs are blocked.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'http(s) URL to fetch.' },
          method: { type: 'string', enum: ['GET', 'POST'] },
          headers: { type: 'object', description: 'Optional request headers.' },
          body: { type: 'string', description: 'Optional request body for POST.' },
          maxChars: { type: 'number', description: 'Max chars to return (default 20000).' }
        },
        required: ['url'],
        additionalProperties: false
      }
    },
    {
      name: 'plan_todo',
      description: 'Read or update a simple project todo/plan list (local). Use it to plan steps and track progress. Allowed in Plan only mode.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['list','add','update','remove','clear','set'] },
          text: { type: 'string', description: 'Todo text (for add/update).' },
          id: { type: 'string', description: 'Todo id (for update/remove).' },
          done: { type: 'boolean', description: 'Mark done/undone (for update).' },
          items: { type: 'array', description: 'Full list of todo strings (for set).' }
        },
        required: ['action'],
        additionalProperties: false
      }
    },
    {
      name: 'system_info',
      description: 'Get safe local system/app/runtime status: app version, platform, online state, Linux runtime, provider/CLI readiness, permissions preset, memory/automation counts. No secrets or API keys.',
      parameters: { type: 'object', properties: {}, additionalProperties: false }
    }
  ]);

  function toolDefinitions() {
    return JSON.parse(JSON.stringify(TOOL_DEFINITIONS));
  }

  function state() {
    return {
      root: runtime.root,
      projectId: runtime.projectId,
      hasFs: !!runtime.fs,
      hasShell: !!runtime.shell,
      approvalProvider: typeof runtime.approvalProvider === 'function',
      presets: PRESETS.slice(),
      presetLabels: { ...PRESET_LABELS },
      outputCapBytes: OUTPUT_CAP_BYTES
    };
  }

  window.PDLAgentTools = {
    toolDefinitions,
    executeTool,
    normalizeWorkspacePath,
    confineWorkspacePath,
    confineWorkspacePathSync,
    configureTestHooks,
    resolvePolicy,
    audit,
    sanitizeError,
    isReadOnlyTool: (name) => READ_TOOLS.has(String(name || '')),
    state,
    PRESETS,
    PRESET_LABELS,
    OUTPUT_CAP_BYTES,
    MAX_FILE_BYTES
  };
})();
