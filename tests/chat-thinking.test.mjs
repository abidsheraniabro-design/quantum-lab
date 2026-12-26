import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');
const code = fs.readFileSync(path.join(root, 'web/chat.js'), 'utf8');

function loadChat() {
  const listeners = new Map();
  const ctx = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    Date, Math, JSON, Promise, Array, Object, String, Number, Boolean, RegExp, Map, Set, Error, TypeError,
    URL, URLSearchParams, encodeURIComponent, decodeURIComponent,
    TextEncoder, TextDecoder, structuredClone: (v) => JSON.parse(JSON.stringify(v)),
  };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  const noop = () => {};
  const el = () => ({ style:{}, classList:{add:noop,remove:noop,toggle:noop,contains:()=>false}, dataset:{}, setAttribute:noop, getAttribute:()=>null, removeAttribute:noop, appendChild:noop, remove:noop, focus:noop, select:noop, click:noop, querySelector:()=>null, querySelectorAll:()=>[], addEventListener:noop, removeEventListener:noop, dispatchEvent:()=>true, scrollHeight:0, scrollTop:0, clientHeight:0, innerHTML:'', textContent:'', value:'', hidden:false, open:false });
  ctx.document = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => el(),
    addEventListener: noop,
    removeEventListener: noop,
    body: { classList:{add:noop,remove:noop,toggle:noop}, dataset:{} },
    activeElement: null,
  };
  const store = new Map();
  ctx.localStorage = { getItem:(k)=>store.has(k)?store.get(k):null, setItem:(k,v)=>store.set(k,String(v)), removeItem:(k)=>store.delete(k), clear:()=>store.clear() };
  ctx.navigator = { userAgent:'test', language:'en', onLine:true, clipboard:{writeText:async()=>{}} };
  ctx.CustomEvent = class CustomEvent { constructor(type,init={}){ this.type=type; this.detail=init.detail; } };
  ctx.addEventListener = (type, fn) => { if(!listeners.has(type)) listeners.set(type,[]); listeners.get(type).push(fn); };
  ctx.removeEventListener = noop;
  ctx.dispatchEvent = (ev) => { for (const fn of listeners.get(ev?.type)||[]) fn(ev); return true; };
  ctx.requestAnimationFrame = (fn) => setTimeout(fn, 0);
  ctx.matchMedia = () => ({matches:false,addEventListener:noop,removeEventListener:noop});
  ctx.HTMLElement = class {};
  ctx.PDLVault = { loadSettings:()=>({}), saveSettings:()=>{}, loadChats:()=>[], saveChats:()=>{} };
  ctx.PDLProviders = { getChatModel:()=>null, getUsage:()=>({}), streamComplete: async()=>({text:''}) };
  ctx.PDLSettings = { prefs:()=>({permissions:{}}), getPermissionPolicy:()=>({}), notify:()=>{} };
  ctx.PDLMemory = {};
  ctx.PDLAgents = {};
  ctx.PDLTerminal = { runArgv: async()=>({output:''}) };
  ctx.confirm = () => true;
  ctx.alert = noop;
  vm.createContext(ctx);
  vm.runInContext(code, ctx, { filename: 'chat.js' });
  return ctx;
}

test('reasoning segments: multiple segments before/after tool-call boundary', () => {
  const ctx = loadChat();
  const t = ctx.PDLChat.__test;
  const msg = { id:'a1', role:'assistant', text:'', reasoning:'', streaming:true, thoughts:0 };

  // segment 1 (thinking)
  t.appendReasoningDelta(msg, 'first thought');
  t.appendReasoningDelta(msg, ' line2');
  assert.equal(msg.reasoningSegments.length, 1);
  assert.equal(msg.reasoningSegments[0].open, true);
  assert.match(msg.reasoningSegments[0].text, /first thought/);

  // tool boundary / answer gap closes segment 1
  t.closeReasoningSegment(msg, { forceCollapse: true });
  assert.equal(msg.reasoningSegments[0].open, false);
  assert.equal(msg.reasoningSegments[0].collapsed, true);
  assert.ok(msg.reasoningSegments[0].durationMs >= 0);

  // segment 2 (thinking after tool call)
  t.appendReasoningDelta(msg, 'second thought');
  assert.equal(msg.reasoningSegments.length, 2);
  assert.equal(msg.reasoningSegments[1].open, true);
  assert.equal(msg.reasoningSegments[0].open, false);

  // answer starts -> close segment 2
  t.closeReasoningSegment(msg, { forceCollapse: true });
  assert.equal(msg.reasoningSegments[1].open, false);
  assert.equal(msg.reasoningSegments[1].collapsed, true);

  // Both segments preserved
  assert.equal(msg.reasoningSegments.length, 2);
  assert.match(msg.reasoning, /first thought/);
  assert.match(msg.reasoning, /second thought/);
});

test('reasoning HTML: renders multiple blocks, live summary, collapsed summary', () => {
  const ctx = loadChat();
  const t = ctx.PDLChat.__test;
  // Ensure thinking is on
  t._runtime.prefs.thinking = true;
  t._runtime.prefs.keepThinkingExpanded = false;

  const msg = {
    id: 'a2', role: 'assistant', streaming: true, text: '',
    reasoning: 'hello world',
    reasoningSegments: [
      { id:'s1', text:'Plan step one', startedAt: Date.now()-5000, endedAt: Date.now()-1000, durationMs:4000, collapsed:true, userToggled:false, open:false },
      { id:'s2', text:'Now checking tool output', startedAt: Date.now()-500, endedAt:0, durationMs:0, collapsed:false, userToggled:false, open:true }
    ]
  };

  const html = t.reasoningHtml(msg);
  // two blocks
  const count = (html.match(/ai-reason ai-think/g) || []).length;
  assert.equal(count, 2);
  // first is collapsed summary
  assert.match(html, /Thought for 4s/);
  assert.match(html, /tap to view/);
  // live segment shows Thinking…
  assert.match(html, /Thinking…/);
  // contains both texts
  assert.match(html, /Plan step one/);
  assert.match(html, /Now checking tool output/);
});

test('reasoning HTML: Thinking OFF hides everything', () => {
  const ctx = loadChat();
  const t = ctx.PDLChat.__test;
  t._runtime.prefs.thinking = false;
  const msg = {
    id: 'a3', role: 'assistant', streaming: false, text: 'hi',
    reasoning: 'secret',
    reasoningSegments: [{ id:'s1', text:'secret', startedAt:1, endedAt:2, durationMs:1, collapsed:true, userToggled:false, open:false }]
  };
  const html = t.reasoningHtml(msg);
  assert.equal(html, '');
});

test('non-reasoning model: no segments => no fake block', () => {
  const ctx = loadChat();
  const t = ctx.PDLChat.__test;
  t._runtime.prefs.thinking = true;
  const msg = { id:'a4', role:'assistant', streaming:false, text:'Answer only', reasoning:'', reasoningSegments:[] };
  const html = t.reasoningHtml(msg);
  assert.equal(html, '');
  assert.doesNotMatch(html, /Thought|Thinking/);
});

test('reload persistence: collapsed segments remain collapsed with summary', () => {
  const ctx = loadChat();
  const t = ctx.PDLChat.__test;
  t._runtime.prefs.thinking = true;
  // Simulate a message loaded from storage (no open flag true, collapsed true)
  const msg = {
    id: 'a5', role: 'assistant', streaming: false, text: 'done',
    reasoning: 'old thought',
    reasoningSegments: [
      { id:'s1', text:'old thought process', startedAt: 1000, endedAt: 5500, durationMs: 4500, collapsed: true, userToggled: false, open: false }
    ]
  };
  const html = t.reasoningHtml(msg);
  assert.match(html, /Thought for 5s/);
  assert.match(html, /tap to view/);
  // collapsed => details should not have open attribute (our HTML omits it when collapsed)
  assert.doesNotMatch(html, /data-reason-seg="0" open/);
  // but text is present for expand
  assert.match(html, /old thought process/);
});

test('text cap: long reasoning is truncated to cap', () => {
  const ctx = loadChat();
  const t = ctx.PDLChat.__test;
  const msg = { id:'a6', role:'assistant', streaming:true, reasoning:'', reasoningSegments:[] };
  const big = 'x'.repeat(20000);
  t.appendReasoningDelta(msg, big);
  const seg = msg.reasoningSegments[0];
  assert.ok(seg.text.length <= 17000); // cap + truncation note
  assert.match(seg.text, /truncated/);
});
