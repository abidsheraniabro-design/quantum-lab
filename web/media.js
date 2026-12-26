/* Quantum Lab — Media Studio: image & video generation (free + BYOK) */
(() => {
  'use strict';

  const HISTORY_KEY = 'pdl.media.history.v1';
  const HISTORY_LIMIT = 8;
  const MAX_INLINE_HISTORY_CHARS = 350000;
  const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
  const POLLINATIONS_IMAGE_BASE = 'https://image.pollinations.ai/prompt/';
  const POLLINATIONS_GEN_BASE = 'https://gen.pollinations.ai';

  const IMAGE_MODELS = [
    {
      id: 'pollinations-free',
      label: 'Pollinations Free (no key)',
      provider: 'pollinations-free',
      requiresKey: false,
      free: true,
      note: 'Keyless endpoint · 1 image / 45s per IP · best up to ~768px.'
    },
    {
      id: 'gemini-3.1-flash-image-preview',
      label: 'Gemini 3.1 Flash Image (Nano Banana)',
      provider: 'gemini',
      requiresKey: true,
      free: false,
      note: 'Uses your Google Gemini API key from Profile → AI Providers.'
    },
    {
      id: 'gemini-3-pro-image-preview',
      label: 'Gemini 3 Pro Image',
      provider: 'gemini',
      requiresKey: true,
      free: false,
      note: 'Uses your Google Gemini API key from Profile → AI Providers.'
    },
    {
      id: 'pollinations-flux',
      label: 'Pollinations Flux (key)',
      provider: 'pollinations',
      requiresKey: true,
      free: false,
      remoteModel: 'black-forest-labs/flux.1-schnell',
      note: 'Uses your Pollinations key from Profile → AI Providers.'
    }
  ];

  const VIDEO_MODELS = [
    {
      id: 'google/veo-3.1-fast',
      label: 'Veo 3.1 Fast (Pollinations key)',
      provider: 'pollinations',
      requiresKey: true,
      free: false,
      note: 'Requires a Pollinations API key (enter.pollinations.ai/keys). Billed from your Pollinations balance.'
    },
    {
      id: 'bytedance/seedance-2.0-fast',
      label: 'Seedance 2.0 Fast (Pollinations key)',
      provider: 'pollinations',
      requiresKey: true,
      free: false,
      note: 'Requires a Pollinations API key. Fast text-to-video model.'
    },
    {
      id: 'alibaba/wan-3.0',
      label: 'Wan 3.0 (Pollinations key)',
      provider: 'pollinations',
      requiresKey: true,
      free: false,
      note: 'Requires a Pollinations API key. Open-weights video model.'
    },
    {
      id: 'veo-3.1-fast-generate-preview',
      label: 'Veo 3.1 Fast (Gemini API key)',
      provider: 'gemini-veo',
      requiresKey: true,
      free: false,
      note: 'Uses your Gemini API key. Veo availability depends on your Google AI plan/quota.'
    }
  ];

  const clampInt = (value, min, max, fallback) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  };

  function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  async function blobToDataUrl(blob, fallbackMime) {
    const mime = (blob && blob.type) || fallbackMime || 'application/octet-stream';
    if (!blob || typeof blob.arrayBuffer !== 'function') {
      throw new Error('Response did not include binary media data');
    }
    const buffer = await blob.arrayBuffer();
    const dataUrl = `data:${String(mime).split(';')[0]};base64,${bytesToBase64(new Uint8Array(buffer))}`;
    return { dataUrl, mime: String(mime).split(';')[0] };
  }

  async function readError(res) {
    let text = '';
    try {
      const ct = res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-type') || '' : '';
      if (/json/i.test(ct) && typeof res.json === 'function') {
        const j = await res.json();
        text = j?.error?.message || j?.message || (typeof j?.error === 'string' ? j.error : '') || JSON.stringify(j);
      } else if (typeof res.text === 'function') {
        text = await res.text();
      }
    } catch { /* body already consumed or unreadable */ }
    const clean = String(text || 'request failed').replace(/\s+/g, ' ').trim().slice(0, 240);
    return `${res.status || 'HTTP'}${clean ? ` ${clean}` : ''}`;
  }

  function buildPollinationsImageUrl({ prompt, width = 768, height = 768, seed } = {}) {
    const w = clampInt(width, 64, 2048, 768);
    const h = clampInt(height, 64, 2048, 768);
    const params = [`width=${w}`, `height=${h}`, 'nologo=true'];
    if (seed !== undefined && seed !== null && String(seed).trim() !== '') {
      params.push(`seed=${encodeURIComponent(String(seed).trim())}`);
    }
    return `${POLLINATIONS_IMAGE_BASE}${encodeURIComponent(String(prompt || ''))}?${params.join('&')}`;
  }

  function buildPollinationsVideoUrl({ prompt, model, duration = 4, aspectRatio = '' } = {}) {
    const d = clampInt(duration, 1, 30, 4);
    const params = [`model=${encodeURIComponent(String(model || VIDEO_MODELS[0].id))}`, `duration=${d}`];
    if (['16:9', '9:16', '1:1'].includes(aspectRatio)) params.push(`aspectRatio=${encodeURIComponent(aspectRatio)}`);
    return `${POLLINATIONS_GEN_BASE}/video/${encodeURIComponent(String(prompt || ''))}?${params.join('&')}`;
  }

  function findImagePart(node) {
    if (!node || typeof node !== 'object') return null;
    const inline = node.inlineData || node.inline_data;
    if (inline && typeof inline === 'object' && inline.data) return inline;
    for (const key of Object.keys(node)) {
      const found = findImagePart(node[key]);
      if (found) return found;
    }
    return null;
  }

  function findVideoUri(node) {
    let found = '';
    const seen = new Set();
    const walk = (value, depth) => {
      if (found || !value || typeof value !== 'object' || depth > 10 || seen.has(value)) return;
      seen.add(value);
      for (const key of Object.keys(value)) {
        const item = value[key];
        if (typeof item === 'string') {
          if (/^https?:\/\//i.test(item) && /(uri|video|file|url)/i.test(key)) { found = item; return; }
        } else if (item && typeof item === 'object') {
          walk(item, depth + 1);
        }
      }
    };
    walk(node, 0);
    return found;
  }

  async function resolveKey(providerId, deps = {}) {
    if (deps.apiKey) return deps.apiKey;
    if (typeof deps.getApiKey === 'function') return (await deps.getApiKey(providerId)) || '';
    try {
      return (await window.PDLProviders?.getApiKey?.(providerId)) || '';
    } catch {
      return '';
    }
  }

  function imageModel(id) {
    return IMAGE_MODELS.find((m) => m.id === id) || IMAGE_MODELS[0];
  }

  function videoModel(id) {
    return VIDEO_MODELS.find((m) => m.id === id) || VIDEO_MODELS[0];
  }

  async function generateImage(options = {}, deps = {}) {
    const f = deps.fetch || fetch;
    const prompt = String(options.prompt || '').trim();
    if (!prompt) throw new Error('Write a prompt first.');
    const spec = imageModel(options.model);
    const width = clampInt(options.width, 64, 2048, 768);
    const height = clampInt(options.height, 64, 2048, 768);
    let dataUrl = '';
    let mime = 'image/png';

    if (spec.provider === 'pollinations-free') {
      const url = buildPollinationsImageUrl({ prompt, width, height, seed: options.seed });
      const res = await f(url, { signal: options.signal });
      if (!res.ok) throw new Error(`Image generation failed (${await readError(res)}).`);
      const blob = await res.blob();
      const ct = (res.headers && typeof res.headers.get === 'function' && res.headers.get('content-type')) || blob.type || 'image/jpeg';
      const out = await blobToDataUrl(blob, ct);
      dataUrl = out.dataUrl;
      mime = out.mime;
    } else if (spec.provider === 'gemini') {
      const key = await resolveKey('gemini', deps);
      if (!key) throw new Error('Add your Google Gemini API key in Profile → AI Providers first.');
      const payload = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
      };
      const res = await f(`${GEMINI_BASE}/models/${encodeURIComponent(spec.id)}:generateContent?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: options.signal
      });
      if (!res.ok) throw new Error(`Gemini image generation failed (${await readError(res)}).`);
      const json = await res.json();
      const inline = findImagePart(json);
      if (!inline || !inline.data) {
        const txt = json?.candidates?.[0]?.content?.parts?.map((p) => p.text).filter(Boolean).join(' ') || '';
        throw new Error(`Gemini returned no image${txt ? `: ${txt.slice(0, 180)}` : '.'}`);
      }
      mime = inline.mimeType || inline.mime_type || 'image/png';
      dataUrl = `data:${mime};base64,${inline.data}`;
    } else if (spec.provider === 'pollinations') {
      const key = await resolveKey('pollinations', deps);
      if (!key) throw new Error('Add your Pollinations API key in Profile → AI Providers first.');
      const params = [`width=${width}`, `height=${height}`];
      if (spec.remoteModel) params.push(`model=${encodeURIComponent(spec.remoteModel)}`);
      if (options.seed !== undefined && options.seed !== null && String(options.seed).trim() !== '') {
        params.push(`seed=${encodeURIComponent(String(options.seed).trim())}`);
      }
      const res = await f(`${POLLINATIONS_GEN_BASE}/image/${encodeURIComponent(prompt)}?${params.join('&')}`, {
        headers: { Authorization: `Bearer ${key}` },
        signal: options.signal
      });
      if (!res.ok) throw new Error(`Pollinations image generation failed (${await readError(res)}).`);
      const blob = await res.blob();
      const ct = (res.headers && typeof res.headers.get === 'function' && res.headers.get('content-type')) || blob.type || 'image/jpeg';
      const out = await blobToDataUrl(blob, ct);
      dataUrl = out.dataUrl;
      mime = out.mime;
    } else {
      throw new Error(`Unsupported image provider: ${spec.provider}`);
    }

    const result = {
      kind: 'image',
      provider: spec.provider,
      model: spec.id,
      prompt,
      width,
      height,
      mime,
      dataUrl,
      url: '',
      createdAt: Date.now()
    };
    addHistory(result);
    return result;
  }

  async function generateVideo(options = {}, deps = {}) {
    const f = deps.fetch || fetch;
    const prompt = String(options.prompt || '').trim();
    if (!prompt) throw new Error('Write a prompt first.');
    const spec = videoModel(options.model);
    const duration = clampInt(options.duration, 1, 30, 4);
    const aspectRatio = ['16:9', '9:16', '1:1'].includes(options.aspectRatio) ? options.aspectRatio : '16:9';
    const onStatus = typeof options.onStatus === 'function' ? options.onStatus : () => {};
    const sleep = deps.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    const pollMs = Number.isFinite(deps.pollIntervalMs) ? Math.max(0, deps.pollIntervalMs) : 5000;
    const maxPolls = Number.isFinite(deps.maxPolls) ? Math.max(1, deps.maxPolls) : 120;
    let dataUrl = '';
    let url = '';
    let mime = 'video/mp4';

    if (spec.provider === 'pollinations') {
      const key = await resolveKey('pollinations', deps);
      if (!key) throw new Error('Add your Pollinations API key in Profile → AI Providers first (free key at enter.pollinations.ai/keys).');
      const requestUrl = buildPollinationsVideoUrl({ prompt, model: spec.id, duration, aspectRatio });
      onStatus('Submitting video job…');
      const res = await f(requestUrl, {
        headers: { Authorization: `Bearer ${key}`, Prefer: 'respond-async' },
        signal: options.signal
      });
      if (res.status === 202) {
        const job = await res.json();
        if (!job || !job.id) throw new Error('Video job did not return an id.');
        let done = null;
        for (let i = 0; i < maxPolls; i += 1) {
          onStatus(`Rendering video… (job ${job.id}, check ${i + 1})`);
          await sleep(pollMs);
          const jr = await f(`${POLLINATIONS_GEN_BASE}/v1/jobs/${encodeURIComponent(job.id)}`, {
            headers: { Authorization: `Bearer ${key}` },
            signal: options.signal
          });
          if (!jr.ok) throw new Error(`Video job poll failed (${await readError(jr)}).`);
          const js = await jr.json();
          if (['succeeded', 'success', 'completed'].includes(js.status)) { done = js; break; }
          if (['failed', 'error', 'canceled', 'cancelled'].includes(js.status)) {
            throw new Error(`Video generation failed: ${js.error?.message || js.error || 'job failed'}.`);
          }
        }
        if (!done) throw new Error('Video generation timed out while waiting for the job.');
        const rel = typeof done.result_url === 'string' ? done.result_url : '';
        const resultUrl = /^https?:\/\//i.test(rel)
          ? rel
          : rel
            ? `${POLLINATIONS_GEN_BASE}${rel.startsWith('/') ? '' : '/'}${rel}`
            : `${POLLINATIONS_GEN_BASE}/v1/jobs/${encodeURIComponent(job.id)}/result`;
        onStatus('Downloading rendered video…');
        const rr = await f(resultUrl, { headers: { Authorization: `Bearer ${key}` }, signal: options.signal });
        if (!rr.ok) throw new Error(`Video download failed (${await readError(rr)}).`);
        const blob = await rr.blob();
        const ct = (rr.headers && typeof rr.headers.get === 'function' && rr.headers.get('content-type')) || blob.type || 'video/mp4';
        const out = await blobToDataUrl(blob, ct);
        dataUrl = out.dataUrl;
        mime = out.mime;
      } else if (res.ok) {
        const ct = res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-type') || '' : '';
        if (/json/i.test(ct)) {
          const j = await res.json();
          const u = j?.url || j?.video?.url || j?.data?.[0]?.url || '';
          const b64 = j?.b64_json || j?.video?.b64_json || j?.data?.[0]?.b64_json || '';
          if (b64) dataUrl = `data:video/mp4;base64,${b64}`;
          else if (u) url = u;
          else throw new Error('Video response did not include a URL or base64 data.');
        } else {
          const blob = await res.blob();
          const out = await blobToDataUrl(blob, ct || blob.type || 'video/mp4');
          dataUrl = out.dataUrl;
          mime = out.mime;
        }
      } else {
        throw new Error(`Video generation failed (${await readError(res)}).`);
      }
    } else if (spec.provider === 'gemini-veo') {
      const key = await resolveKey('gemini', deps);
      if (!key) throw new Error('Add your Google Gemini API key in Profile → AI Providers first.');
      onStatus('Submitting Veo job…');
      const start = await f(`${GEMINI_BASE}/models/${encodeURIComponent(spec.id)}:predictLongRunning?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instances: [{ prompt }],
          parameters: { aspectRatio, ...([4, 6, 8].includes(duration) ? { durationSeconds: duration } : {}) }
        }),
        signal: options.signal
      });
      if (!start.ok) throw new Error(`Veo request failed (${await readError(start)}).`);
      let op = await start.json();
      if (!op || !op.name) throw new Error('Veo did not return an operation name.');
      for (let i = 0; i < maxPolls && !op.done; i += 1) {
        onStatus(`Veo rendering… (check ${i + 1})`);
        await sleep(pollMs);
        const poll = await f(`${GEMINI_BASE}/${op.name}?key=${encodeURIComponent(key)}`, { signal: options.signal });
        if (!poll.ok) throw new Error(`Veo poll failed (${await readError(poll)}).`);
        op = await poll.json();
      }
      if (!op.done) throw new Error('Veo generation timed out while waiting for the operation.');
      if (op.error) throw new Error(`Veo failed: ${op.error.message || JSON.stringify(op.error).slice(0, 200)}`);
      const fileUri = findVideoUri(op.response || op);
      if (!fileUri) throw new Error('Veo finished but returned no video URI.');
      const downloadUrl = fileUri.includes('?') ? `${fileUri}&key=${encodeURIComponent(key)}` : `${fileUri}?key=${encodeURIComponent(key)}`;
      onStatus('Downloading rendered video…');
      try {
        const rr = await f(downloadUrl, { signal: options.signal });
        if (!rr.ok) throw new Error(await readError(rr));
        const blob = await rr.blob();
        const out = await blobToDataUrl(blob, blob.type || 'video/mp4');
        dataUrl = out.dataUrl;
        mime = out.mime;
      } catch {
        // Some WebViews block cross-origin media fetches; keep the URI for direct playback.
        url = downloadUrl;
      }
    } else {
      throw new Error(`Unsupported video provider: ${spec.provider}`);
    }

    const result = {
      kind: 'video',
      provider: spec.provider,
      model: spec.id,
      prompt,
      duration,
      aspectRatio,
      mime,
      dataUrl,
      url,
      createdAt: Date.now()
    };
    addHistory(result);
    return result;
  }

  function loadHistory() {
    try {
      const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
      return Array.isArray(raw) ? raw.filter((item) => item && item.prompt) : [];
    } catch {
      return [];
    }
  }

  function saveHistory(list) {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_LIMIT))); } catch { /* quota */ }
  }

  function addHistory(entry) {
    const list = loadHistory();
    const dataUrl = entry.dataUrl && entry.dataUrl.length <= MAX_INLINE_HISTORY_CHARS ? entry.dataUrl : '';
    const item = {
      id: `med_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      kind: entry.kind === 'video' ? 'video' : 'image',
      provider: entry.provider || '',
      model: entry.model || '',
      prompt: String(entry.prompt || '').slice(0, 600),
      width: entry.width || 0,
      height: entry.height || 0,
      duration: entry.duration || 0,
      aspectRatio: entry.aspectRatio || '',
      mime: entry.mime || (entry.kind === 'video' ? 'video/mp4' : 'image/png'),
      dataUrl,
      url: entry.url || '',
      createdAt: entry.createdAt || Date.now()
    };
    // Avoid duplicate entries when a history item is replayed into the list.
    const next = [item, ...list.filter((old) => !(old.kind === item.kind && old.prompt === item.prompt && old.model === item.model && old.createdAt === item.createdAt))];
    saveHistory(next);
    return item;
  }

  function clearHistory() {
    try { localStorage.removeItem(HISTORY_KEY); } catch { /* ignore */ }
  }

  window.PDLMedia = {
    IMAGE_MODELS,
    VIDEO_MODELS,
    HISTORY_KEY,
    HISTORY_LIMIT,
    buildPollinationsImageUrl,
    buildPollinationsVideoUrl,
    generateImage,
    generateVideo,
    loadHistory,
    addHistory,
    clearHistory
  };
})();
