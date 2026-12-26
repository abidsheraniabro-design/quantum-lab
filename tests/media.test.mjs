import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');

function loadMedia() {
  const store = new Map();
  const context = {
    console,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (b) => Buffer.from(b, 'base64').toString('binary'),
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    },
    setTimeout,
    clearTimeout
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, 'web/media.js'), 'utf8'), context, { filename: 'media.js' });
  return context.PDLMedia;
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

test('media: catalogs include free image and key-gated video models', () => {
  const media = loadMedia();
  assert.ok(media.IMAGE_MODELS.some((m) => m.free && !m.requiresKey), 'keyless free image model present');
  assert.ok(media.IMAGE_MODELS.some((m) => m.provider === 'gemini'));
  assert.ok(media.VIDEO_MODELS.some((m) => m.provider === 'pollinations'));
  assert.ok(media.VIDEO_MODELS.some((m) => m.provider === 'gemini-veo'));
});

test('media: URL builders encode prompts and clamp dimensions/duration', () => {
  const media = loadMedia();
  const img = media.buildPollinationsImageUrl({ prompt: 'a red fox', width: 99999, height: 1, seed: 7 });
  assert.equal(img, 'https://image.pollinations.ai/prompt/a%20red%20fox?width=2048&height=64&nologo=true&seed=7');
  const vid = media.buildPollinationsVideoUrl({ prompt: 'paper boat', model: 'google/veo-3.1-fast', duration: 999 });
  assert.equal(vid, 'https://gen.pollinations.ai/video/paper%20boat?model=google%2Fveo-3.1-fast&duration=30');
  const vidAspect = media.buildPollinationsVideoUrl({ prompt: 'paper boat', model: 'google/veo-3.1-fast', duration: 4, aspectRatio: '9:16' });
  assert.equal(vidAspect, 'https://gen.pollinations.ai/video/paper%20boat?model=google%2Fveo-3.1-fast&duration=4&aspectRatio=9%3A16');
});

test('media: Pollinations free image generates data URL and stores history', async () => {
  const media = loadMedia();
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { 'content-type': 'image/jpeg' }
    });
  };
  const res = await media.generateImage(
    { prompt: 'a red fox', width: 256, height: 256, seed: 42 },
    { fetch: fakeFetch }
  );
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    'https://image.pollinations.ai/prompt/a%20red%20fox?width=256&height=256&nologo=true&seed=42'
  );
  assert.equal(res.kind, 'image');
  assert.equal(res.provider, 'pollinations-free');
  assert.equal(res.mime, 'image/jpeg');
  assert.equal(res.dataUrl, 'data:image/jpeg;base64,AQID');
  const history = media.loadHistory();
  assert.equal(history.length, 1);
  assert.equal(history[0].prompt, 'a red fox');
});

test('media: image errors surface HTTP status and API message', async () => {
  const media = loadMedia();
  const fakeFetch = async () => jsonResponse({ error: { message: 'rate limited' } }, 429);
  await assert.rejects(
    () => media.generateImage({ prompt: 'cat' }, { fetch: fakeFetch }),
    /Image generation failed \(429 rate limited\)/
  );
  await assert.rejects(
    () => media.generateImage({ prompt: '   ' }, { fetch: fakeFetch }),
    /Write a prompt first/
  );
});

test('media: Gemini image uses saved key and inlineData response', async () => {
  const media = loadMedia();
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({
      candidates: [{
        content: {
          parts: [
            { text: 'Here is your image.' },
            { inlineData: { mimeType: 'image/png', data: 'QUJD' } }
          ]
        }
      }]
    });
  };
  const res = await media.generateImage(
    { prompt: 'a neon pyramid', model: 'gemini-3.1-flash-image-preview', width: 1024, height: 1024 },
    { fetch: fakeFetch, apiKey: 'AIzaTestKey' }
  );
  assert.match(calls[0].url, /models\/gemini-3\.1-flash-image-preview:generateContent\?key=AIzaTestKey$/);
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body.generationConfig.responseModalities, ['TEXT', 'IMAGE']);
  assert.equal(body.contents[0].parts[0].text, 'a neon pyramid');
  assert.equal(res.dataUrl, 'data:image/png;base64,QUJD');
});

test('media: Gemini image without key fails clearly', async () => {
  const media = loadMedia();
  await assert.rejects(
    () => media.generateImage(
      { prompt: 'cat', model: 'gemini-3.1-flash-image-preview' },
      { fetch: async () => { throw new Error('should not fetch'); }, apiKey: '' }
    ),
    /Add your Google Gemini API key/
  );
});

test('media: Pollinations key image sends bearer auth and model param', async () => {
  const media = loadMedia();
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(new Uint8Array([9]), {
      status: 200,
      headers: { 'content-type': 'image/webp' }
    });
  };
  const res = await media.generateImage(
    { prompt: 'mountain lake', model: 'pollinations-flux', width: 512, height: 512 },
    { fetch: fakeFetch, getApiKey: async (id) => (id === 'pollinations' ? 'sk_test' : '') }
  );
  assert.match(calls[0].url, /^https:\/\/gen\.pollinations\.ai\/image\/mountain%20lake\?width=512&height=512&model=black-forest-labs%2Fflux\.1-schnell$/);
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk_test');
  assert.equal(res.mime, 'image/webp');
  assert.equal(res.dataUrl, 'data:image/webp;base64,CQ==');
});

test('media: Pollinations video async job polls, downloads MP4 and reports status', async () => {
  const media = loadMedia();
  const calls = [];
  const statuses = [];
  let pollCount = 0;
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    if (url.startsWith('https://gen.pollinations.ai/video/')) {
      return jsonResponse({ id: 'job_1', status: 'pending' }, 202);
    }
    if (url.endsWith('/v1/jobs/job_1')) {
      pollCount += 1;
      return jsonResponse(pollCount < 2
        ? { id: 'job_1', status: 'pending' }
        : { id: 'job_1', status: 'succeeded', result_url: '/v1/jobs/job_1/result' });
    }
    if (url.endsWith('/v1/jobs/job_1/result')) {
      return new Response(new Uint8Array([0, 1, 2]), {
        status: 200,
        headers: { 'content-type': 'video/mp4' }
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  const res = await media.generateVideo(
    { prompt: 'paper boat', model: 'google/veo-3.1-fast', duration: 4, onStatus: (s) => statuses.push(s) },
    { fetch: fakeFetch, apiKey: 'sk_video', pollIntervalMs: 0, maxPolls: 5 }
  );
  assert.equal(calls[0].url, 'https://gen.pollinations.ai/video/paper%20boat?model=google%2Fveo-3.1-fast&duration=4&aspectRatio=16%3A9');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk_video');
  assert.equal(calls[0].init.headers.Prefer, 'respond-async');
  assert.equal(pollCount, 2);
  assert.equal(res.kind, 'video');
  assert.equal(res.mime, 'video/mp4');
  assert.equal(res.dataUrl, 'data:video/mp4;base64,AAEC');
  assert.ok(statuses.some((s) => /Submitting video job/.test(s)));
  assert.ok(statuses.some((s) => /Rendering video/.test(s)));
  assert.ok(statuses.some((s) => /Downloading rendered video/.test(s)));
});

test('media: Pollinations video failed job throws error and missing key fails early', async () => {
  const media = loadMedia();
  await assert.rejects(
    () => media.generateVideo(
      { prompt: 'x', model: 'google/veo-3.1-fast' },
      { fetch: async () => { throw new Error('should not fetch'); }, apiKey: '' }
    ),
    /Add your Pollinations API key/
  );
  let step = 0;
  const fakeFetch = async (url) => {
    if (url.startsWith('https://gen.pollinations.ai/video/')) {
      return jsonResponse({ id: 'job_bad' }, 202);
    }
    step += 1;
    return jsonResponse({ id: 'job_bad', status: 'failed', error: { message: 'safety filter' } });
  };
  await assert.rejects(
    () => media.generateVideo(
      { prompt: 'x', model: 'bytedance/seedance-2.0-fast' },
      { fetch: fakeFetch, apiKey: 'sk_test', pollIntervalMs: 0, maxPolls: 2 }
    ),
    /Video generation failed: safety filter/
  );
  assert.equal(step, 1);
});

test('media: Gemini Veo submits, polls operation, downloads video with key', async () => {
  const media = loadMedia();
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    if (url.includes(':predictLongRunning')) {
      return jsonResponse({ name: 'operations/veo_1' });
    }
    if (url.includes('/operations/veo_1?')) {
      return jsonResponse({
        done: true,
        response: {
          generateVideoResponse: {
            generatedSamples: [{
              video: { uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc:download?alt=media' }
            }]
          }
        }
      });
    }
    if (url.includes('files/abc:download')) {
      return new Response(new Uint8Array([5, 6]), {
        status: 200,
        headers: { 'content-type': 'video/mp4' }
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  const res = await media.generateVideo(
    { prompt: 'city flyover', model: 'veo-3.1-fast-generate-preview', aspectRatio: '9:16' },
    { fetch: fakeFetch, apiKey: 'AIzaVeoKey', pollIntervalMs: 0, maxPolls: 3 }
  );
  assert.match(calls[0].url, /models\/veo-3\.1-fast-generate-preview:predictLongRunning\?key=AIzaVeoKey$/);
  assert.equal(JSON.parse(calls[0].init.body).instances[0].prompt, 'city flyover');
  assert.equal(JSON.parse(calls[0].init.body).parameters.aspectRatio, '9:16');
  assert.equal(JSON.parse(calls[0].init.body).parameters.durationSeconds, 4);
  assert.match(calls[1].url, /\/v1beta\/operations\/veo_1\?key=AIzaVeoKey$/);
  assert.equal(calls[2].url, 'https://generativelanguage.googleapis.com/v1beta/files/abc:download?alt=media&key=AIzaVeoKey');
  assert.equal(res.kind, 'video');
  assert.equal(res.dataUrl, 'data:video/mp4;base64,BQY=');
});

test('media: history caps at 8 entries newest first and can be cleared', () => {
  const media = loadMedia();
  for (let i = 0; i < 10; i += 1) {
    media.addHistory({ kind: 'image', provider: 'pollinations-free', model: 'pollinations-free', prompt: `p${i}`, dataUrl: 'data:image/png;base64,AA==', createdAt: 1000 + i });
  }
  const history = media.loadHistory();
  assert.equal(history.length, media.HISTORY_LIMIT);
  assert.equal(history[0].prompt, 'p9');
  assert.equal(history[7].prompt, 'p2');
  media.clearHistory();
  assert.equal(media.loadHistory().length, 0);
});
