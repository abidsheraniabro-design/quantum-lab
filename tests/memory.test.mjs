import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');

function loadMemory() {
  const store = new Map();
  const context = {
    console,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    }
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, 'web/memory.js'), 'utf8'), context, { filename: 'memory.js' });
  return context.PDLMemory;
}

test('memory: add, list, remove and clear entries', () => {
  const mem = loadMemory();
  assert.equal(mem.list().length, 0);
  const a = mem.addEntry('User prefers TypeScript');
  const b = mem.addEntry('App id is com.abid.notes', { pinned: true });
  assert.equal(mem.list().length, 2);
  assert.equal(mem.list()[0].text, 'User prefers TypeScript');
  assert.equal(b.pinned, true);

  mem.removeEntry(a.id);
  assert.deepEqual([...mem.list()].map((e) => e.id), [b.id]);

  mem.clear();
  assert.equal(mem.list().length, 0);
});

test('memory: buildContext keeps pinned first and caps length', () => {
  const mem = loadMemory();
  mem.addEntry('old fact');
  mem.addEntry('pinned fact', { pinned: true });
  const context = mem.buildContext({ maxChars: 200 });
  assert.match(context, /remember from earlier chats/i);
  assert.ok(context.indexOf('pinned fact') < context.indexOf('old fact'), 'pinned entries come first');

  for (let i = 0; i < 40; i += 1) mem.addEntry('x'.repeat(100) + ` #${i}`);
  const capped = mem.buildContext({ maxChars: 300 });
  assert.ok(capped.length <= 420, `context must stay capped, got ${capped.length}`);
});

test('memory: auto-capture saves chat summaries, dedupes, and can be turned off', () => {
  const mem = loadMemory();
  assert.equal(mem.isAutoCapture(), true);

  const saved = mem.captureChatTurn('How do I build the APK?', 'Run npm run build and push to main.');
  assert.ok(saved);
  assert.match(saved.text, /User: How do I build the APK\?/);
  assert.match(saved.text, /Assistant: Run npm run build/);

  // Same turn twice -> no duplicate entry.
  mem.captureChatTurn('How do I build the APK?', 'Run npm run build and push to main.');
  assert.equal(mem.list().length, 1);

  mem.setAutoCapture(false);
  assert.equal(mem.captureChatTurn('another question', 'another answer'), null);
  assert.equal(mem.list().length, 1);
});
