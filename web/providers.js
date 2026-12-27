/* Quantum Lab — AI Provider Marketplace & Unified Inference Client */
(() => {
  'use strict';

  const CONFIG_KEY = 'pdl.providers.config.v1';
  const USAGE_KEY = 'pdl.providers.usage.v1';
  const AGENT_MAP_KEY = 'pdl.agents.routing.v1';
  const CHAT_MODEL_KEY = 'pdl.chat.model.v1';

  /* Every provider below is a real, documented API endpoint.
     "free" means the provider documents a no-cost tier or free routes;
     it never means a key is included. Users bring their own key. */
  const PROVIDERS = [
    {
      id: 'gemini',
      name: 'Google Gemini',
      tier: 'free',
      tierLabel: 'free tier',
      requiresKey: true,
      keyPlaceholder: 'AIza…',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      pricing: 'Free tier through Google AI Studio with per-minute/day limits; paid tier optional.',
      rateLimits: 'Free tier: ~10–15 RPM and daily request caps (model dependent)',
      capabilities: ['code', 'reasoning', 'vision', 'long-context', 'streaming'],
      models: [
        { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', ctx: '1M', free: true },
        { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', ctx: '1M', free: true },
        { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', ctx: '1M', free: true },
        { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', ctx: '1M', free: true }
      ],
      docsUrl: 'https://aistudio.google.com/apikey'
    },
    {
      id: 'openrouter',
      name: 'OpenRouter',
      tier: 'free',
      tierLabel: 'free + paid',
      requiresKey: true,
      keyPlaceholder: 'sk-or-v1-…',
      baseUrl: 'https://openrouter.ai/api/v1',
      pricing: 'Many models cost $0 on :free routes. Paid frontier models need credits.',
      rateLimits: 'Free routes: ~20 requests/min, daily cap (account dependent)',
      capabilities: ['code', 'reasoning', 'multi-model', 'streaming'],
      models: [
        { id: 'deepseek/deepseek-r1-0528:free', label: 'DeepSeek R1 0528 (free)', ctx: '164k', free: true, reasoning: true },
        { id: 'deepseek/deepseek-chat-v3-0324:free', label: 'DeepSeek V3 0324 (free)', ctx: '164k', free: true },
        { id: 'qwen/qwen3-coder:free', label: 'Qwen3 Coder (free)', ctx: '262k', free: true },
        { id: 'meta-llama/llama-4-maverick:free', label: 'Llama 4 Maverick (free)', ctx: '128k', free: true },
        { id: 'google/gemma-3-27b-it:free', label: 'Gemma 3 27B (free)', ctx: '96k', free: true },
        { id: 'mistralai/mistral-small-3.2-24b-instruct:free', label: 'Mistral Small 3.2 (free)', ctx: '128k', free: true },
        { id: 'moonshotai/kimi-k2:free', label: 'Kimi K2 (free)', ctx: '256k', free: true },
        { id: 'z-ai/glm-4.5-air:free', label: 'GLM 4.5 Air (free)', ctx: '128k', free: true },
        { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4 (paid)', ctx: '200k', free: false },
        { id: 'openai/gpt-4.1-mini', label: 'GPT-4.1 mini (paid)', ctx: '1M', free: false }
      ],
      docsUrl: 'https://openrouter.ai/keys'
    },
    {
      id: 'groq',
      name: 'Groq',
      tier: 'free',
      tierLabel: 'free tier',
      requiresKey: true,
      keyPlaceholder: 'gsk_…',
      baseUrl: 'https://api.groq.com/openai/v1',
      pricing: 'Free developer tier with generous tokens/day; paid on-demand available.',
      rateLimits: 'Free tier: per-minute + daily token caps per model',
      capabilities: ['fast', 'code', 'reasoning', 'streaming'],
      models: [
        { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile', ctx: '128k', free: true },
        { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B Instant', ctx: '128k', free: true },
        { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', ctx: '128k', free: true, reasoning: true },
        { id: 'qwen/qwen3-32b', label: 'Qwen3 32B', ctx: '128k', free: true, reasoning: true },
        { id: 'moonshotai/kimi-k2-instruct', label: 'Kimi K2 Instruct', ctx: '256k', free: true }
      ],
      docsUrl: 'https://console.groq.com/keys'
    },
    {
      id: 'cerebras',
      name: 'Cerebras',
      tier: 'free',
      tierLabel: 'free tier',
      requiresKey: true,
      keyPlaceholder: 'csk-…',
      baseUrl: 'https://api.cerebras.ai/v1',
      pricing: 'Free developer tier with daily token allowance; paid tiers optional.',
      rateLimits: 'Free: tokens/day cap, requests/min limit',
      capabilities: ['very-fast', 'code', 'reasoning', 'streaming'],
      models: [
        { id: 'llama-3.3-70b', label: 'Llama 3.3 70B', ctx: '128k', free: true },
        { id: 'qwen-3-32b', label: 'Qwen 3 32B', ctx: '128k', free: true, reasoning: true },
        { id: 'gpt-oss-120b', label: 'GPT-OSS 120B', ctx: '128k', free: true, reasoning: true }
      ],
      docsUrl: 'https://cloud.cerebras.ai/'
    },
    {
      id: 'mistral',
      name: 'Mistral AI',
      tier: 'free',
      tierLabel: 'free tier',
      requiresKey: true,
      keyPlaceholder: '…',
      baseUrl: 'https://api.mistral.ai/v1',
      pricing: 'Free experiment tier on la Plateforme; paid for production scale.',
      rateLimits: 'Free tier: 1 request/second, monthly token cap',
      capabilities: ['code', 'europe', 'streaming'],
      models: [
        { id: 'mistral-small-latest', label: 'Mistral Small', ctx: '128k', free: true },
        { id: 'open-mistral-nemo', label: 'Mistral Nemo', ctx: '128k', free: true },
        { id: 'codestral-latest', label: 'Codestral', ctx: '256k', free: false }
      ],
      docsUrl: 'https://console.mistral.ai/api-keys/'
    },
    {
      id: 'github-models',
      name: 'GitHub Models',
      tier: 'free',
      tierLabel: 'free with GitHub',
      requiresKey: true,
      keyPlaceholder: 'ghp_… or github_pat_…',
      baseUrl: 'https://models.inference.ai.azure.com',
      pricing: 'Free tier included with a GitHub account (PAT needs models:read).',
      rateLimits: 'Free: per-minute and daily token caps by model',
      capabilities: ['code', 'reasoning', 'free-with-github'],
      models: [
        { id: 'gpt-4o-mini', label: 'GPT-4o mini', ctx: '128k', free: true },
        { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini', ctx: '1M', free: true },
        { id: 'DeepSeek-R1', label: 'DeepSeek R1', ctx: '64k', free: true, reasoning: true },
        { id: 'Llama-3.3-70B-Instruct', label: 'Llama 3.3 70B', ctx: '128k', free: true },
        { id: 'Codestral-2501', label: 'Codestral 2501', ctx: '256k', free: true }
      ],
      docsUrl: 'https://github.com/marketplace/models'
    },
    {
      id: 'huggingface',
      name: 'Hugging Face',
      tier: 'free',
      tierLabel: 'free credits',
      requiresKey: true,
      keyPlaceholder: 'hf_…',
      baseUrl: 'https://router.huggingface.co/v1',
      pricing: 'Free monthly inference credits; PRO for more.',
      rateLimits: 'Shared free-tier limits',
      capabilities: ['open-weights', 'code', 'streaming'],
      models: [
        { id: 'Qwen/Qwen2.5-Coder-32B-Instruct', label: 'Qwen2.5 Coder 32B', ctx: '32k', free: true },
        { id: 'meta-llama/Llama-3.3-70B-Instruct', label: 'Llama 3.3 70B', ctx: '128k', free: true },
        { id: 'deepseek-ai/DeepSeek-R1', label: 'DeepSeek R1', ctx: '64k', free: true, reasoning: true }
      ],
      docsUrl: 'https://huggingface.co/settings/tokens'
    },
    {
      id: 'together',
      name: 'Together AI',
      tier: 'free',
      tierLabel: 'free models',
      requiresKey: true,
      keyPlaceholder: '…',
      baseUrl: 'https://api.together.xyz/v1',
      pricing: 'Several "-Free" models cost $0 with rate limits; paid models otherwise.',
      rateLimits: 'Free models: low requests/min',
      capabilities: ['open-weights', 'code', 'streaming'],
      models: [
        { id: 'meta-llama/Llama-3.3-70B-Instruct-Turbo-Free', label: 'Llama 3.3 70B Free', ctx: '128k', free: true },
        { id: 'deepseek-ai/DeepSeek-R1-Distill-Llama-70B-free', label: 'DeepSeek R1 Distill 70B Free', ctx: '128k', free: true, reasoning: true },
        { id: 'meta-llama/Llama-Vision-Free', label: 'Llama Vision Free', ctx: '128k', free: true }
      ],
      docsUrl: 'https://api.together.ai/settings/api-keys'
    },
    {
      id: 'sambanova',
      name: 'SambaNova',
      tier: 'free',
      tierLabel: 'free tier',
      requiresKey: true,
      keyPlaceholder: '…',
      baseUrl: 'https://api.sambanova.ai/v1',
      pricing: 'Free developer tier with rate limits; enterprise for scale.',
      rateLimits: 'Free: requests/min and tokens/day',
      capabilities: ['fast', 'open-weights', 'streaming'],
      models: [
        { id: 'Meta-Llama-3.3-70B-Instruct', label: 'Llama 3.3 70B', ctx: '128k', free: true },
        { id: 'DeepSeek-R1', label: 'DeepSeek R1', ctx: '64k', free: true, reasoning: true },
        { id: 'Qwen2.5-Coder-32B-Instruct', label: 'Qwen2.5 Coder 32B', ctx: '32k', free: true }
      ],
      docsUrl: 'https://cloud.sambanova.ai/apis'
    },
    {
      id: 'nvidia',
      name: 'NVIDIA NIM',
      tier: 'free',
      tierLabel: 'free credits',
      requiresKey: true,
      keyPlaceholder: 'nvapi-…',
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      pricing: 'Free API credits for developers; enterprise licensing beyond that.',
      rateLimits: 'Credit based',
      capabilities: ['open-weights', 'code', 'streaming'],
      models: [
        { id: 'meta/llama-3.3-70b-instruct', label: 'Llama 3.3 70B', ctx: '128k', free: true },
        { id: 'deepseek-ai/deepseek-r1', label: 'DeepSeek R1', ctx: '64k', free: true, reasoning: true },
        { id: 'qwen/qwen2.5-coder-32b-instruct', label: 'Qwen2.5 Coder 32B', ctx: '32k', free: true }
      ],
      docsUrl: 'https://build.nvidia.com/'
    },
    {
      id: 'cloudflare',
      name: 'Cloudflare Workers AI',
      tier: 'free',
      tierLabel: 'free daily',
      requiresKey: true,
      hasCustomUrl: true,
      keyPlaceholder: 'API token',
      baseUrl: 'https://api.cloudflare.com/client/v4/accounts/ACCOUNT_ID/ai/v1',
      pricing: 'Free daily neuron allowance per account.',
      rateLimits: 'Free: daily neuron allocation',
      capabilities: ['edge', 'open-weights', 'streaming'],
      models: [
        { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', label: 'Llama 3.3 70B (fast)', ctx: '24k', free: true },
        { id: '@cf/qwen/qwen2.5-coder-32b-instruct', label: 'Qwen2.5 Coder 32B', ctx: '32k', free: true },
        { id: '@cf/meta/llama-3.1-8b-instruct', label: 'Llama 3.1 8B', ctx: '8k', free: true }
      ],
      docsUrl: 'https://dash.cloudflare.com/profile/api-tokens'
    },
    {
      id: 'ollama',
      name: 'Ollama (Local)',
      tier: 'local',
      tierLabel: 'local · $0',
      requiresKey: false,
      hasCustomUrl: true,
      keyPlaceholder: '(optional token)',
      baseUrl: 'http://127.0.0.1:11434',
      pricing: 'Runs on your own phone/LAN server — no cost, no account.',
      rateLimits: 'Hardware limited only',
      capabilities: ['offline', 'private', 'code', 'streaming'],
      models: [
        { id: 'qwen2.5-coder:7b', label: 'qwen2.5-coder:7b', ctx: '32k', free: true },
        { id: 'llama3.2:3b', label: 'llama3.2:3b', ctx: '128k', free: true },
        { id: 'deepseek-coder-v2', label: 'deepseek-coder-v2', ctx: '64k', free: true }
      ],
      docsUrl: 'https://ollama.com/'
    },
    {
      id: 'lmstudio',
      name: 'LM Studio (Local)',
      tier: 'local',
      tierLabel: 'local · $0',
      requiresKey: false,
      hasCustomUrl: true,
      keyPlaceholder: '(optional token)',
      baseUrl: 'http://127.0.0.1:1234/v1',
      pricing: 'Local OpenAI-compatible server; free on your own hardware.',
      rateLimits: 'Hardware limited only',
      capabilities: ['offline', 'private', 'streaming'],
      models: [
        { id: 'local-model', label: 'Loaded model (server default)', ctx: 'varies', free: true }
      ],
      docsUrl: 'https://lmstudio.ai/docs/api/openai-api'
    },
    {
      id: 'opencode',
      name: 'OpenCode Server',
      tier: 'local',
      tierLabel: 'BYO endpoint',
      requiresKey: false,
      hasCustomUrl: true,
      keyPlaceholder: '(optional bearer token)',
      baseUrl: 'http://127.0.0.1:4096/v1',
      pricing: 'Connects only to your running OpenCode / compatible server.',
      rateLimits: 'Depends on underlying provider',
      capabilities: ['agentic', 'local-cli-bridge', 'streaming'],
      models: [
        { id: 'default', label: 'Server default model', ctx: 'varies', free: true }
      ],
      docsUrl: 'https://opencode.ai/docs'
    },
    {
      id: 'deepseek',
      name: 'DeepSeek',
      tier: 'paid',
      tierLabel: 'paid API',
      requiresKey: true,
      keyPlaceholder: 'sk-…',
      baseUrl: 'https://api.deepseek.com',
      pricing: 'Paid API (~$0.14–$0.55 / 1M tokens). No permanent free API tier.',
      rateLimits: 'Dynamic based on balance',
      capabilities: ['code', 'reasoning', 'streaming'],
      models: [
        { id: 'deepseek-chat', label: 'DeepSeek V3 (chat)', ctx: '64k', free: false },
        { id: 'deepseek-reasoner', label: 'DeepSeek R1 (reasoner)', ctx: '64k', free: false, reasoning: true }
      ],
      docsUrl: 'https://platform.deepseek.com/api_keys'
    },
    {
      id: 'qwen',
      name: 'Qwen (DashScope)',
      tier: 'paid',
      tierLabel: 'paid / quota',
      requiresKey: true,
      keyPlaceholder: 'sk-…',
      baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
      pricing: 'Pay-as-you-go; new accounts may receive trial quota.',
      rateLimits: 'Account tier based',
      capabilities: ['code', 'multilingual', 'streaming'],
      models: [
        { id: 'qwen-coder-plus', label: 'Qwen Coder Plus', ctx: '128k', free: false },
        { id: 'qwen-plus', label: 'Qwen Plus', ctx: '128k', free: false },
        { id: 'qwen-max', label: 'Qwen Max', ctx: '32k', free: false }
      ],
      docsUrl: 'https://dashscope.console.aliyun.com/'
    },
    {
      id: 'antigravity',
      name: 'Google Gemini (OpenAI compat)',
      tier: 'free',
      tierLabel: 'free tier',
      requiresKey: true,
      hasCustomUrl: true,
      keyPlaceholder: 'AIza…',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      pricing: 'Same Gemini free tier, using the OpenAI-compatible endpoint.',
      rateLimits: 'Free tier rate limits apply',
      capabilities: ['code', 'reasoning', 'openai-compatible', 'streaming'],
      models: [
        { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', ctx: '1M', free: true },
        { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', ctx: '1M', free: true },
        { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', ctx: '1M', free: true },
        { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', ctx: '1M', free: true }
      ],
      docsUrl: 'https://ai.google.dev/gemini-api/docs/openai'
    },
    {
      id: 'gemini-cli',
      name: 'Gemini CLI (Gmail Login)',
      tier: 'free',
      tierLabel: 'free · Gmail',
      isHarness: true,
      requiresKey: false,
      keyPlaceholder: 'Browser Gmail OAuth',
      baseUrl: 'local://ubuntu-proot/gemini',
      pricing: 'Free tier via Google account browser login (no API key required).',
      rateLimits: 'Free Google login quota (up to ~1,000 req/day)',
      capabilities: ['gmail-oauth', 'code', 'reasoning', 'agentic'],
      models: [
        { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Gmail)', ctx: '1M', free: true },
        { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (Gmail)', ctx: '1M', free: true },
        { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Gmail)', ctx: '1M', free: true },
        { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite (Gmail)', ctx: '1M', free: true }
      ],
      docsUrl: 'https://github.com/google-gemini/gemini-cli'
    },
    {
      id: 'codex-cli',
      name: 'Codex (Browser Login)',
      tier: 'free',
      tierLabel: 'browser OAuth',
      isHarness: true,
      requiresKey: false,
      keyPlaceholder: 'Browser OAuth',
      baseUrl: 'local://ubuntu-proot/codex',
      pricing: 'Authenticate via browser ChatGPT / Gmail login inside Ubuntu.',
      rateLimits: 'Account plan dependent',
      capabilities: ['browser-oauth', 'code', 'agentic'],
      models: [
        { id: 'gpt-5-codex', label: 'Codex Default', ctx: '128k', free: true },
        { id: 'o4-mini', label: 'o4-mini', ctx: '128k', free: true }
      ],
      docsUrl: 'https://github.com/openai/codex'
    },
    {
      id: 'claude-cli',
      name: 'Claude Code (Browser Login)',
      tier: 'free',
      tierLabel: 'browser OAuth',
      isHarness: true,
      requiresKey: false,
      keyPlaceholder: 'Browser OAuth',
      baseUrl: 'local://ubuntu-proot/claude',
      pricing: 'Authenticate via Claude browser login inside Ubuntu.',
      rateLimits: 'Account plan dependent',
      capabilities: ['browser-oauth', 'code', 'agentic'],
      models: [
        { id: 'sonnet', label: 'Claude Sonnet (CLI)', ctx: '200k', free: true },
        { id: 'haiku', label: 'Claude Haiku (CLI)', ctx: '200k', free: true }
      ],
      docsUrl: 'https://docs.anthropic.com/en/docs/claude-code'
    },
    {
      id: 'opencode-cli',
      name: 'OpenCode CLI',
      tier: 'local',
      tierLabel: 'CLI · free',
      isHarness: true,
      requiresKey: false,
      keyPlaceholder: 'CLI runtime',
      baseUrl: 'local://ubuntu-proot/opencode',
      pricing: 'Open-source coding CLI inside the bundled Ubuntu environment.',
      rateLimits: 'Configured model dependent',
      capabilities: ['agentic', 'code', 'local-cli'],
      models: [
        { id: 'opencode/deepseek-v4.1-flash-free', label: 'DeepSeek V4.1 Flash (free)', ctx: '128k', free: true, reasoning: true }
      ],
      docsUrl: 'https://opencode.ai/docs'
    },
    {
      id: 'agy-cli',
      name: 'Antigravity CLI (agy)',
      tier: 'free',
      tierLabel: 'CLI · Google',
      isHarness: true,
      requiresKey: false,
      keyPlaceholder: 'Browser Google sign-in or GEMINI_API_KEY',
      baseUrl: 'local://ubuntu-proot/agy',
      pricing: 'Sign in with Google in the browser or use a GEMINI_API_KEY alternative.',
      rateLimits: 'Google account / plan dependent',
      capabilities: ['browser-oauth', 'code', 'agentic', 'google'],
      models: [
        { id: 'default', label: 'Antigravity Default', ctx: 'CLI', free: true }
      ],
      docsUrl: 'https://antigravity.google/docs/cli'
    },
    {
      id: 'omniroute',
      name: 'OmniRoute (local router)',
      tier: 'local',
      tierLabel: 'local · free tiers',
      requiresKey: false,
      hasCustomUrl: true,
      keyPlaceholder: '(optional local key)',
      baseUrl: 'http://127.0.0.1:20128/v1',
      pricing: 'Free, open-source self-hosted router that forwards requests to connected providers\' free tiers.',
      rateLimits: 'Depends on the upstream providers connected inside OmniRoute',
      capabilities: ['local-router', 'free-tier', 'multi-provider', 'streaming', 'tools'],
      models: [
        { id: 'auto/best-coding', label: 'Auto · Best Coding', ctx: 'varies', free: true },
        { id: 'auto/best-fast', label: 'Auto · Best Fast', ctx: 'varies', free: true },
        { id: 'auto/best-free', label: 'Auto · Best Free', ctx: 'varies', free: true },
        { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', ctx: '1M', free: true }
      ],
      docsUrl: 'https://omniroute.online'
    },
    {
      id: 'pollinations',
      name: 'Pollinations AI',
      tier: 'free',
      tierLabel: 'free · image/video/text',
      requiresKey: true,
      keyPlaceholder: 'sk_… (enter.pollinations.ai/keys)',
      baseUrl: 'https://gen.pollinations.ai/v1',
      pricing: 'Free keyless image endpoint; text, key image and video models use a Pollinations key and balance.',
      rateLimits: 'Free image endpoint: 1 per 45s per IP; key models depend on plan',
      capabilities: ['openai-compatible', 'image', 'video', 'text', 'streaming'],
      models: [
        { id: 'openai/gpt-5.4-nano', label: 'GPT-5.4 Nano (Pollinations)', ctx: 'varies', free: true },
        { id: 'google/gemini-3.8-flash', label: 'Gemini 3.8 Flash (Pollinations)', ctx: '1M', free: true },
        { id: 'deepseek/deepseek-v4.1-flash-1214', label: 'DeepSeek V4.1 Flash (Pollinations)', ctx: 'varies', free: true }
      ],
      docsUrl: 'https://enter.pollinations.ai/keys'
    },
    {
      id: 'custom-openai',
      name: 'Custom OpenAI-compatible',
      tier: 'local',
      tierLabel: 'custom',
      requiresKey: false,
      hasCustomUrl: true,
      keyPlaceholder: 'sk-… (optional)',
      baseUrl: 'https://api.openai.com/v1',
      pricing: 'Whatever your endpoint charges.',
      rateLimits: 'Endpoint dependent',
      capabilities: ['openai-compatible', 'streaming'],
      models: [
        { id: 'gpt-4o-mini', label: 'gpt-4o-mini (or custom)', ctx: '128k', free: false }
      ],
      docsUrl: ''
    }
  ];

  const DEFAULT_AGENT_ROUTING = {
    architect: { provider: 'gemini', model: 'gemini-3.6-flash' },
    developer: { provider: 'openrouter', model: 'qwen/qwen3-coder:free' },
    debugger: { provider: 'gemini', model: 'gemini-3.6-flash' },
    tester: { provider: 'github-models', model: 'gpt-4o-mini' }
  };

  function secretKeyName(providerId) {
    return `provider.key.${providerId}`;
  }

  /* ---------------- provider failover ---------------- */

  const DEFAULT_FALLBACK_ORDER = ['deepseek', 'claude-cli'];

  /* Ordered failover chain for a provider: the requested provider first,
     then the fallback order entries that are not already present. */
  function getFailoverOrder(providerId) {
    const routing = loadAgentRouting();
    const fallbacks = (Array.isArray(routing.fallbackOrder) && routing.fallbackOrder.length)
      ? routing.fallbackOrder
      : DEFAULT_FALLBACK_ORDER;
    const order = [providerId];
    for (const id of fallbacks) {
      if (id === providerId || order.includes(id)) continue;
      order.push(id);
    }
    return order;
  }

  function loadConfigs() {
    try { return JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}'); } catch { return {}; }
  }

  function saveConfig(providerId, patch) {
    const all = loadConfigs();
    all[providerId] = { ...(all[providerId] || {}), ...patch };
    try { localStorage.setItem(CONFIG_KEY, JSON.stringify(all)); } catch { /* ignore */ }
    return all[providerId];
  }

  function getProviderMeta(id) {
    return PROVIDERS.find((p) => p.id === id) || null;
  }

  function getProviderState(id) {
    const meta = getProviderMeta(id);
    if (!meta) return null;
    const cfg = loadConfigs()[id] || {};
    return {
      ...meta,
      baseUrl: cfg.baseUrl || meta.baseUrl,
      customModel: cfg.customModel || '',
      connected: !!cfg.connected,
      lastTestedAt: cfg.lastTestedAt || null,
      lastLatencyMs: cfg.lastLatencyMs || null,
      lastError: cfg.lastError || ''
    };
  }

  function loadAgentRouting() {
    try {
      const raw = JSON.parse(localStorage.getItem(AGENT_MAP_KEY) || '{}');
      return {
        architect: { ...DEFAULT_AGENT_ROUTING.architect, ...(raw.architect || {}) },
        developer: { ...DEFAULT_AGENT_ROUTING.developer, ...(raw.developer || {}) },
        debugger: { ...DEFAULT_AGENT_ROUTING.debugger, ...(raw.debugger || {}) },
        tester: { ...DEFAULT_AGENT_ROUTING.tester, ...(raw.tester || {}) },
        fallbackOrder: Array.isArray(raw.fallbackOrder) ? raw.fallbackOrder : DEFAULT_FALLBACK_ORDER
      };
    } catch {
      return { ...DEFAULT_AGENT_ROUTING, fallbackOrder: [...DEFAULT_FALLBACK_ORDER] };
    }
  }

  function saveAgentRouting(routing) {
    try { localStorage.setItem(AGENT_MAP_KEY, JSON.stringify(routing)); } catch { /* ignore */ }
  }

  function getUsage() {
    try { return JSON.parse(localStorage.getItem(USAGE_KEY) || '{"requests":0,"promptTokens":0,"completionTokens":0,"byProvider":{}}'); }
    catch { return { requests: 0, promptTokens: 0, completionTokens: 0, byProvider: {} }; }
  }

  function recordUsage(providerId, promptTokens = 0, completionTokens = 0) {
    const u = getUsage();
    u.requests += 1;
    u.promptTokens += Number(promptTokens) || 0;
    u.completionTokens += Number(completionTokens) || 0;
    u.byProvider[providerId] = u.byProvider[providerId] || { requests: 0, tokens: 0 };
    u.byProvider[providerId].requests += 1;
    u.byProvider[providerId].tokens += (Number(promptTokens) || 0) + (Number(completionTokens) || 0);
    try { localStorage.setItem(USAGE_KEY, JSON.stringify(u)); } catch { /* ignore */ }
  }

  async function setApiKey(providerId, key) {
    await window.PDLVault.saveSecret(secretKeyName(providerId), key);
    if (!key) {
      saveConfig(providerId, { connected: false, lastError: '' });
    }
  }

  async function getApiKey(providerId) {
    return window.PDLVault.getSecret(secretKeyName(providerId));
  }

  async function hasApiKey(providerId) {
    return window.PDLVault.hasSecret(secretKeyName(providerId));
  }

  /* ---------------- model account options ---------------- */

  function isEnabled(providerId) {
    const cfg = loadConfigs()[providerId] || {};
    return cfg.enabled !== false;
  }

  function setEnabled(providerId, enabled) {
    return saveConfig(providerId, { enabled: !!enabled });
  }

  async function signOutProvider(providerId) {
    try {
      await window.PDLVault.deleteSecret(secretKeyName(providerId));
    } catch { /* ignore */ }
    saveConfig(providerId, { connected: false, lastError: '' });
    return true;
  }

  /* ---------------- chat model choice ---------------- */

  function getChatModel() {
    try {
      const saved = JSON.parse(localStorage.getItem(CHAT_MODEL_KEY) || 'null');
      if (saved && saved.providerId && saved.model) return saved;
    } catch { /* ignore */ }
    return null;
  }

  function saveChatModel(providerId, model) {
    const value = { providerId, model };
    try { localStorage.setItem(CHAT_MODEL_KEY, JSON.stringify(value)); } catch { /* ignore */ }
    return value;
  }

  async function resolveChatTarget() {
    const saved = getChatModel();
    if (saved) {
      const st = getProviderState(saved.providerId);
      if (st && st.connected && isEnabled(saved.providerId)) return saved;
    }
    const connected = (await getConnectedProviders()).filter((p) => isEnabled(p.id));
    if (!connected.length) return null;
    const preferred = connected.find((p) => p.tier === 'free') || connected[0];
    const meta = getProviderMeta(preferred.id);
    const freeModel = (meta.models || []).find((m) => m.free) || meta.models[0];
    return { providerId: preferred.id, model: freeModel?.id || '' };
  }

  /* ---------------- connection test ---------------- */

  async function testConnection(providerId, overrideModel = null) {
    const state = getProviderState(providerId);
    if (!state) throw new Error('Unknown provider');
    if (state.isHarness) {
      if (!window.QLHarnesses?.testHarness) {
        return { ok: false, error: 'Ubuntu CLI harness is only available in the Android APK.' };
      }
      return window.QLHarnesses.testHarness(providerId);
    }
    const key = await getApiKey(providerId);
    if (state.requiresKey && !key) {
      saveConfig(providerId, { connected: false, lastError: 'API key missing', lastTestedAt: Date.now() });
      return { ok: false, error: 'API key is required before testing.' };
    }

    const model = overrideModel || state.customModel || state.models[0]?.id;
    const t0 = performance.now();
    try {
      const res = await complete({
        providerId,
        model,
        messages: [{ role: 'user', content: 'Reply with OK only.' }],
        maxTokens: 16,
        temperature: 0,
        skipFallback: true
      });
      const latency = Math.round(performance.now() - t0);
      saveConfig(providerId, {
        connected: true,
        lastTestedAt: Date.now(),
        lastLatencyMs: latency,
        lastError: ''
      });
      window.PDLVault.logAudit('provider.verified', { providerId, model, latency });
      return { ok: true, latency, sample: res.text.slice(0, 40) };
    } catch (err) {
      const msg = err.message || 'Connection failed';
      saveConfig(providerId, {
        connected: false,
        lastTestedAt: Date.now(),
        lastError: msg
      });
      return { ok: false, error: msg };
    }
  }

  /* ---------------- model discovery ---------------- */

  // Rank likely-working chat models from a live provider list when the
  // selected model is unavailable (e.g. an old OpenRouter model id).
  function rankWorkingModels(liveIds, failedModel = '', limit = 3) {
    const bad = /embed|rerank|tts|whisper|audio|moderation|guard|dall-e|stable-diffusion|image/i;
    const ids = (Array.isArray(liveIds) ? liveIds : []).map(String).filter((id) => id && !bad.test(id));
    if (!ids.length) return [];
    const family = (id) => String(id).split('/').pop().split(':')[0].toLowerCase();
    const failedFamily = family(failedModel);
    const free = ids.filter((id) => /:free$/.test(id));
    const pool = free.length ? free : ids;
    const ranked = [];
    const same = pool.find((id) => family(id) === failedFamily);
    if (same) ranked.push(same);
    for (const id of pool) {
      if (ranked.length >= limit) break;
      if (!ranked.includes(id)) ranked.push(id);
    }
    return ranked;
  }

  function pickWorkingModel(liveIds, failedModel = '') {
    return rankWorkingModels(liveIds, failedModel, 1)[0] || '';
  }

  // True when the provider rejected the request because the model id is
  // retired/unavailable (but not because of auth, quota or rate limits).
  function isModelUnavailableError(err) {
    const msg = String(err?.message || err || '');
    if (!msg) return false;
    if (/401|403|auth|api key|credential|rate limit|quota|too many requests|insufficient/i.test(msg)) return false;
    return /model|slug|serves|no longer|unavailable|not found|404/i.test(msg);
  }

  // Ask the provider for its live model list and switch to a working one.
  async function autoSwitchModel(providerId, failedModel, err) {
    if (!isModelUnavailableError(err)) return '';
    let live = [];
    try { live = await listModels(providerId); } catch { return ''; }
    const candidate = pickWorkingModel(live, failedModel);
    if (!candidate || candidate === failedModel) return '';
    saveConfig(providerId, { customModel: candidate });
    saveChatModel(providerId, candidate);
    try { window.dispatchEvent(new CustomEvent('pdl:refresh-ai')); } catch { /* ignore */ }
    return candidate;
  }

  async function listModels(providerId) {
    const state = getProviderState(providerId);
    if (!state) throw new Error('Unknown provider');
    const key = await getApiKey(providerId);
    if (state.requiresKey && !key) throw new Error('Add the API key first');
    const base = state.baseUrl.replace(/\/+$/, '');

    let res;
    if (providerId === 'gemini') {
      res = await window.PDLVault.httpFetch(`${base}/models?key=${encodeURIComponent(key)}&pageSize=200`, {});
    } else if (providerId === 'ollama') {
      res = await window.PDLVault.httpFetch(`${base}/api/tags`, {});
    } else {
      const headers = {};
      if (key) headers.Authorization = `Bearer ${key}`;
      res = await window.PDLVault.httpFetch(`${base}/models`, { headers });
    }

    const json = safeJson(res.body);
    if (!res.ok) throw new Error(json?.error?.message || json?.error || `HTTP ${res.status}`);
    const ids = [];
    if (Array.isArray(json?.data)) {
      for (const item of json.data) if (item && item.id) ids.push(item.id);
    } else if (Array.isArray(json?.models)) {
      for (const item of json.models) {
        if (!item) continue;
        if (item.name && item.supportedGenerationMethods && !item.supportedGenerationMethods.includes('generateContent')) continue;
        const id = item.name ? String(item.name).replace(/^models\//, '') : item.id;
        if (id) ids.push(id);
      }
    }
    ids.sort((a, b) => a.localeCompare(b));
    return ids;
  }

  /* ---------------- shared helpers ---------------- */

  function prepare(providerId, messages, system) {
    const safeSystem = window.PDLVault.redactSecrets(system);
    // Preserve structured tool-call/tool-result messages while redacting every
    // string leaf (including JSON arguments and nested image payload metadata).
    const redactDeep = (value) => {
      if (typeof value === 'string') return window.PDLVault.redactSecrets(value);
      if (Array.isArray(value)) return value.map(redactDeep);
      if (value && typeof value === 'object') {
        const out = {};
        for (const [key, inner] of Object.entries(value)) out[key] = redactDeep(inner);
        return out;
      }
      return value;
    };
    const safeMessages = (messages || []).map((m) => {
      const out = {};
      for (const [key, value] of Object.entries(m || {})) {
        out[key] = redactDeep(value);
      }
      return out;
    });
    return { safeSystem, safeMessages };
  }

  /* ---------------- tool-calling helpers ---------------- */

  function normalizeToolSchemas(tools) {
    if (!Array.isArray(tools)) return [];
    return tools.filter((tool) => tool && typeof tool.name === 'string' && tool.name).map((tool) => ({
      name: tool.name,
      description: tool.description || '',
      parameters: tool.parameters || tool.inputSchema || { type: 'object', properties: {} }
    }));
  }

  function openaiToolSchemas(tools) {
    return normalizeToolSchemas(tools).map((tool) => ({
      type: 'function',
      function: { name: tool.name, description: tool.description, parameters: tool.parameters }
    }));
  }

  function geminiToolSchemas(tools) {
    const declarations = normalizeToolSchemas(tools).map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters
    }));
    return declarations.length ? [{ functionDeclarations: declarations }] : null;
  }

  function extractToolCalls(message) {
    if (!message || typeof message !== 'object') return [];
    const raw = Array.isArray(message.toolCalls) && message.toolCalls.length
      ? message.toolCalls
      : (Array.isArray(message.tool_calls) ? message.tool_calls : []);
    return raw.map((tc, index) => {
      const fn = (tc && tc.function) || tc || {};
      const info = normalizeCallArgs(fn.arguments !== undefined ? fn.arguments : fn.args);
      const out = {
        id: tc.id || fn.id || `call_${index}`,
        name: fn.name || tc.name || '',
        args: info.args
      };
      if (info.argsRaw != null) out.argsRaw = info.argsRaw;
      if (info.argsParseError) out.argsParseError = info.argsParseError;
      return out;
    });
  }

  function normalizeCallArgs(raw) {
    if (typeof raw === 'string') {
      if (!raw.trim()) return { args: {} };
      const parsed = safeJson(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { args: {}, argsRaw: raw, argsParseError: 'Malformed JSON tool arguments' };
      }
      return { args: parsed };
    }
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return { args: raw };
    if (raw == null) return { args: {} };
    return { args: {}, argsRaw: String(raw), argsParseError: 'Tool arguments must be a JSON object' };
  }

  function parseOpenAIToolCalls(rawCalls) {
    if (!Array.isArray(rawCalls)) return [];
    return rawCalls.map((tc, index) => {
      const fn = (tc && tc.function) || tc || {};
      const info = normalizeCallArgs(fn.arguments !== undefined ? fn.arguments : fn.args);
      const out = {
        id: tc.id || fn.id || `call_${index}`,
        name: fn.name || tc.name || '',
        args: info.args
      };
      if (info.argsRaw != null) out.argsRaw = info.argsRaw;
      if (info.argsParseError) out.argsParseError = info.argsParseError;
      return out;
    });
  }

  function finalizeStreamToolCalls(entries) {
    return (entries || []).filter(Boolean).map((entry, index) => {
      const info = entry.argsRaw
        ? normalizeCallArgs(entry.argsRaw)
        : { args: entry.args || {} };
      const out = {
        id: entry.id || `call_${index}`,
        name: entry.name || '',
        args: info.args
      };
      if (info.argsRaw != null) out.argsRaw = info.argsRaw;
      if (info.argsParseError) out.argsParseError = info.argsParseError;
      return out;
    });
  }

  function getImageFromResult(result) {
    if (!result || typeof result !== 'object') return null;
    const candidates = [];
    if (result.type === 'image' && typeof result.base64 === 'string' && result.base64) {
      candidates.push({ mimeType: result.mimeType || 'image/png', base64: result.base64 });
    }
    const inline = result.inlineData || result.providerPayload?.gemini?.inlineData;
    if (inline && typeof inline.data === 'string' && inline.data && inline.mimeType) {
      candidates.push({ mimeType: inline.mimeType, base64: inline.data });
    }
    const url = result.image_url?.url || result.providerPayload?.openai?.image_url?.url;
    if (typeof url === 'string' && url.startsWith('data:image/')) {
      const match = /^data:(image\/[^;]+);base64,(.*)$/s.exec(url);
      if (match) candidates.push({ mimeType: match[1], base64: match[2] });
    }
    const image = candidates.find((item) => /^image\//i.test(item.mimeType) && item.base64);
    if (!image) return null;
    return {
      mimeType: image.mimeType,
      base64: image.base64,
      dataUrl: `data:${image.mimeType};base64,${image.base64}`
    };
  }

  function toolResultForModel(result) {
    if (result && typeof result === 'object') {
      const out = {};
      for (const [key, value] of Object.entries(result)) {
        if (['base64', 'dataUrl', 'providerPayload', 'inlineData', 'image_url', 'payload'].includes(key)) continue;
        out[key] = value;
      }
      if (out.type === 'image' && !out.text) out.text = 'Screenshot captured.';
      return out;
    }
    return { result: result == null ? null : result };
  }

  function toolResultAsText(result) {
    try { return JSON.stringify(toolResultForModel(result)); }
    catch { return JSON.stringify({ ok: false, error: 'Unserializable tool result' }); }
  }

  function buildGeminiContents(safeMessages) {
    const contents = [];
    for (const m of (safeMessages || [])) {
      if (m.role === 'assistant' || m.role === 'model') {
        const parts = [];
        if (m.content != null && m.content !== '') {
          if (Array.isArray(m.content)) {
            for (const part of m.content) {
              if (part && typeof part === 'object' && part.type === 'text') parts.push({ text: part.text || '' });
              else if (typeof part === 'string') parts.push({ text: part });
            }
          } else {
            parts.push({ text: String(m.content) });
          }
        }
        for (const tc of extractToolCalls(m)) {
          const functionCall = { name: tc.name, args: tc.args || {} };
          if (tc.id) functionCall.id = tc.id;
          parts.push({ functionCall });
        }
        if (parts.length) contents.push({ role: 'model', parts });
        continue;
      }
      if (m.role === 'tool') {
        const result = m.result !== undefined ? m.result : (typeof m.content === 'string' ? safeJson(m.content) : m.content);
        const parts = [{
          functionResponse: {
            name: m.name || 'tool',
            response: toolResultForModel(result)
          }
        }];
        const image = getImageFromResult(result);
        if (image) parts.push({ inlineData: { mimeType: image.mimeType, data: image.base64 } });
        contents.push({ role: 'user', parts });
        continue;
      }
      const parts = [];
      if (Array.isArray(m.content)) {
        for (const part of m.content) {
          if (typeof part === 'string') {
            parts.push({ text: part });
          } else if (part && typeof part === 'object') {
            if (part.inlineData) parts.push({ inlineData: part.inlineData });
            else if (part.type === 'text') parts.push({ text: part.text || '' });
            else if (part.type === 'image_url' || part.type === 'image') {
              const inline = part.inlineData || part.image_url?.inlineData;
              if (inline) parts.push({ inlineData: inline });
              else {
                const match = /^data:(image\/[^;]+);base64,(.*)$/s.exec(part.image_url?.url || part.dataUrl || '');
                if (match) parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
              }
            }
          }
        }
      } else if (m.content != null && m.content !== '') {
        parts.push({ text: String(m.content) });
      }
      if (parts.length) contents.push({ role: 'user', parts });
    }
    return contents;
  }

  function openAIContentPartImage(part) {
    if (!part || typeof part !== 'object') return '';
    if (typeof part.image_url === 'string') return part.image_url;
    if (part.image_url && typeof part.image_url.url === 'string') return part.image_url.url;
    if (typeof part.dataUrl === 'string') return part.dataUrl;
    if (part.inlineData && part.inlineData.data) {
      return `data:${part.inlineData.mimeType || 'image/png'};base64,${part.inlineData.data}`;
    }
    return '';
  }

  function buildOpenAIMessages(safeSystem, safeMessages) {
    const out = [];
    if (safeSystem) out.push({ role: 'system', content: safeSystem });
    for (const m of (safeMessages || [])) {
      if (m.role === 'assistant') {
        const tcs = extractToolCalls(m);
        if (tcs.length) {
          out.push({
            role: 'assistant',
            content: m.content != null && m.content !== '' ? (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)) : null,
            tool_calls: tcs.map((tc) => ({
              id: tc.id || `call_${tc.name}`,
              type: 'function',
              function: {
                name: tc.name,
                arguments: typeof tc.args === 'string' ? tc.args : JSON.stringify(tc.args || {})
              }
            }))
          });
        } else {
          out.push({
            role: 'assistant',
            content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content == null ? '' : m.content)
          });
        }
        continue;
      }
      if (m.role === 'tool') {
        const result = m.result !== undefined ? m.result : (typeof m.content === 'string' ? safeJson(m.content) : m.content);
        const image = getImageFromResult(result);
        const toolMsg = {
          role: 'tool',
          tool_call_id: m.toolCallId || m.tool_call_id || `call_${m.name || 'tool'}`,
          content: toolResultAsText(result)
        };
        if (m.name) toolMsg.name = m.name;
        out.push(toolMsg);
        if (image) {
          out.push({
            role: 'user',
            content: [
              { type: 'text', text: 'Browser screenshot tool result:' },
              { type: 'image_url', image_url: { url: image.dataUrl } }
            ]
          });
        }
        continue;
      }
      if (m.role === 'system') {
        out.push({ role: 'system', content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content == null ? '' : m.content) });
        continue;
      }
      if (Array.isArray(m.content)) {
        const parts = [];
        for (const part of m.content) {
          if (typeof part === 'string') parts.push({ type: 'text', text: part });
          else if (part && typeof part === 'object') {
            if (part.type === 'text') parts.push({ type: 'text', text: part.text || '' });
            else if (part.type === 'image_url' || part.type === 'image' || part.dataUrl || part.inlineData) {
              const url = openAIContentPartImage(part);
              if (url) parts.push({ type: 'image_url', image_url: { url } });
            }
          }
        }
        out.push({ role: 'user', content: parts });
      } else {
        out.push({ role: 'user', content: m.content == null ? '' : String(m.content) });
      }
    }
    return out;
  }

  function buildOllamaMessages(safeSystem, safeMessages) {
    const out = [];
    if (safeSystem) out.push({ role: 'system', content: safeSystem });
    for (const m of (safeMessages || [])) {
      if (m.role === 'assistant') {
        const tcs = extractToolCalls(m);
        if (tcs.length) {
          out.push({
            role: 'assistant',
            content: m.content == null ? '' : String(m.content),
            tool_calls: tcs.map((tc) => ({ function: { name: tc.name, arguments: tc.args || {} } }))
          });
        } else {
          out.push({ role: 'assistant', content: m.content == null ? '' : String(m.content) });
        }
        continue;
      }
      if (m.role === 'tool') {
        const result = m.result !== undefined ? m.result : (typeof m.content === 'string' ? safeJson(m.content) : m.content);
        const image = getImageFromResult(result);
        out.push({
          role: 'tool',
          content: toolResultAsText(result),
          tool_name: m.name || 'tool'
        });
        if (image) out.push({ role: 'user', content: 'Browser screenshot attached.', images: [image.base64] });
        continue;
      }
      if (m.role === 'system') {
        out.push({ role: 'system', content: m.content == null ? '' : String(m.content) });
        continue;
      }
      if (Array.isArray(m.content)) {
        const textParts = [];
        const images = [];
        for (const part of m.content) {
          if (typeof part === 'string') textParts.push(part);
          else if (part && typeof part === 'object') {
            if (part.type === 'text') textParts.push(part.text || '');
            else {
              const url = openAIContentPartImage(part);
              const match = /^data:image\/[^;]+;base64,(.*)$/s.exec(url || '');
              if (match) images.push(match[1]);
              else if (part.inlineData?.data) images.push(part.inlineData.data);
            }
          }
        }
        const msg = { role: 'user', content: textParts.join('\n') };
        if (images.length) msg.images = images;
        out.push(msg);
      } else {
        out.push({ role: 'user', content: m.content == null ? '' : String(m.content) });
      }
    }
    return out;
  }

  function parseGeminiResponse(json) {
    const parts = json?.candidates?.[0]?.content?.parts || [];
    let text = '';
    const toolCalls = [];
    parts.forEach((part, index) => {
      if (typeof part?.text === 'string') text += part.text;
      if (part?.functionCall) {
        const info = normalizeCallArgs(part.functionCall.args);
        const call = {
          id: part.functionCall.id || `call_${index}`,
          name: part.functionCall.name || '',
          args: info.args
        };
        if (info.argsRaw != null) call.argsRaw = info.argsRaw;
        if (info.argsParseError) call.argsParseError = info.argsParseError;
        toolCalls.push(call);
      }
    });
    return { text, toolCalls };
  }

  function parseOpenAIResponse(json) {
    const message = json?.choices?.[0]?.message || {};
    return {
      text: message.content || '',
      toolCalls: parseOpenAIToolCalls(message.tool_calls)
    };
  }

  function parseOllamaResponse(json) {
    const message = json?.message || {};
    return {
      text: message.content || '',
      toolCalls: parseOpenAIToolCalls(message.tool_calls)
    };
  }

  function streamHeaders(providerId, key, extra = {}) {
    const headers = { 'Content-Type': 'application/json', ...extra };
    if (key) headers.Authorization = `Bearer ${key}`;
    if (providerId === 'openrouter') {
      headers['HTTP-Referer'] = 'https://abidsheraniabro-design.github.io/quantum-lab/';
      headers['X-Title'] = 'Quantum Lab';
    }
    return headers;
  }

  async function readSSE(response, onData, signal) {
    if (!response.body || typeof response.body.getReader !== 'function') {
      const text = await response.text();
      return { fallbackText: text };
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let doneStream = false;
    while (!doneStream) {
      if (signal && signal.aborted) {
        try { await reader.cancel(); } catch { /* ignore */ }
        throw abortError();
      }
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line || line.startsWith(':')) continue;
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        if (data === '[DONE]') { doneStream = true; break; }
        try { onData(JSON.parse(data)); } catch { /* ignore malformed keepalive */ }
      }
    }
    return {};
  }

  async function readNDJSON(response, onData, signal) {
    if (!response.body || typeof response.body.getReader !== 'function') {
      const text = await response.text();
      return { fallbackText: text };
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      if (signal && signal.aborted) {
        try { await reader.cancel(); } catch { /* ignore */ }
        throw abortError();
      }
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        try { onData(JSON.parse(line)); } catch { /* ignore */ }
      }
    }
    return {};
  }

  function abortError() {
    const err = new Error('Generation stopped');
    err.name = 'AbortError';
    return err;
  }

  /* ---------------- CLI bridge + safe harness fallback ---------------- */

  function contentToPlainText(content) {
    if (content == null) return '';
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      return content.map((part) => {
        if (typeof part === 'string') return part;
        if (!part || typeof part !== 'object') return '';
        if (part.type === 'text') return String(part.text || '');
        if (part.type === 'image_url' || part.type === 'image' || part.inlineData || part.dataUrl) return '[image attachment]';
        if (typeof part.text === 'string') return part.text;
        try { return JSON.stringify(part); } catch { return ''; }
      }).filter(Boolean).join('\n');
    }
    try { return typeof content === 'object' ? JSON.stringify(content) : String(content); } catch { return String(content); }
  }

  function buildCliBridgePrompt(messages, system = '') {
    const lines = [];
    if (system) lines.push(`System instructions:\n${system}`);
    for (const m of (messages || [])) {
      lines.push(`${m.role === 'assistant' ? 'Assistant' : 'User'}: ${contentToPlainText(m.content)}`);
    }
    return lines.join('\n\n');
  }

  function geminiThinkingConfig({ effort = 'default', thinking = true } = {}) {
    if (thinking === false) return null;
    const config = { includeThoughts: true };
    const level = String(effort || 'default').toLowerCase();
    if (level === 'low') config.thinkingBudget = 512;
    else if (level === 'medium') config.thinkingBudget = 2048;
    else if (level === 'high') config.thinkingBudget = 8192;
    return config;
  }

  function openAIReasoningEffort(effort) {
    const level = String(effort || 'default').toLowerCase();
    return ['low', 'medium', 'high'].includes(level) ? level : '';
  }

  async function runHarnessWithFallback({ providerId, model, messages, system = '', onDelta = null, onProgress = null, signal = null, effort = 'default', reasoning = 'auto', thinking = true }) {
    const bridge = window.PDLCliBridge;
    // The live-progress path needs rich JSON events from QLHarnesses.runPrompt;
    // the older native bridge only forwards plain text deltas.
    const canUseBridge = !onProgress && !!bridge && typeof bridge.sendPrompt === 'function' &&
      (typeof bridge.canUse === 'function' ? bridge.canUse(providerId) : bridge.isAvailable?.());
    if (canUseBridge) {
      let emitted = false;
      try {
        return await bridge.sendPrompt({
          cliId: providerId,
          prompt: buildCliBridgePrompt(messages, system),
          model: model || '',
          effort,
          reasoning,
          thinking,
          signal,
          timeoutMs: 180000,
          onDelta: (delta, meta) => {
            if (!delta) return;
            emitted = true;
            if (onDelta) onDelta(delta, meta || {});
          }
        });
      } catch (err) {
        if (err?.name === 'AbortError') throw err;
        const code = String(err?.code || '');
        if (err?.setupRequired
            || code === 'CONFIRMATION_CANCELLED'
            || code === 'CLI_NOT_INSTALLED'
            || code === 'CLI_NOT_SIGNED_IN'
            || code === 'ENV_NOT_INSTALLED'
            || /confirmation cancelled/i.test(String(err?.message || ''))) {
          throw err;
        }
        if (emitted) throw err;
        // Bridge unavailable or unsupported for this CLI: fall back to the
        // safe argv-based harness path below (shell-free since v1.5.1).
      }
    }
    if (!window.QLHarnesses?.runPrompt) {
      throw new Error(`${providerId} requires the Android APK Ubuntu environment.`);
    }
    return window.QLHarnesses.runPrompt({ providerId, model: model || 'default', messages, system, onDelta, onProgress, signal, effort, reasoning, thinking });
  }

  /* ---------------- non-streaming ---------------- */

  async function callSingleProvider({ providerId, model, messages, system = '', maxTokens = 2048, temperature = 0.25, tools = [], effort = 'default', reasoning = 'auto', thinking = true, onProgress = null }) {
    const state = getProviderState(providerId);
    if (!state) throw new Error(`Unknown provider: ${providerId}`);
    if (state.isHarness) {
      const res = await runHarnessWithFallback({
        providerId,
        model: model || state.customModel || state.models[0]?.id,
        messages,
        system,
        effort,
        reasoning,
        thinking,
        onProgress
      });
      recordUsage(providerId, 0, Math.round((res.text || '').length / 4));
      return { ...res, toolCalls: Array.isArray(res.toolCalls) ? res.toolCalls : [] };
    }
    const key = await getApiKey(providerId);
    if (state.requiresKey && !key) {
      throw new Error(`${state.name} API key is not configured.`);
    }
    const modelId = model || state.customModel || state.models[0]?.id;
    const base = state.baseUrl.replace(/\/+$/, '');
    const { safeSystem, safeMessages } = prepare(providerId, messages, system);
    const safeTools = normalizeToolSchemas(tools);

    if (providerId === 'gemini') {
      const url = `${base}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(key)}`;
      const generationConfig = { temperature, maxOutputTokens: maxTokens };
      const thinkingConfig = geminiThinkingConfig({ effort, thinking });
      if (thinkingConfig) generationConfig.thinkingConfig = thinkingConfig;
      const payload = {
        contents: buildGeminiContents(safeMessages),
        generationConfig
      };
      if (safeSystem) payload.systemInstruction = { parts: [{ text: safeSystem }] };
      if (safeTools.length) payload.tools = geminiToolSchemas(safeTools);
      const res = await window.PDLVault.httpFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = safeJson(res.body);
      if (!res.ok) throw new Error(json?.error?.message || `Gemini HTTP ${res.status}`);
      const parsed = parseGeminiResponse(json);
      const usage = json?.usageMetadata || {};
      recordUsage(providerId, usage.promptTokenCount || 0, usage.candidatesTokenCount || 0);
      return { text: parsed.text, toolCalls: parsed.toolCalls, providerId, model: modelId, usage };
    }

    if (providerId === 'ollama') {
      const url = `${base}/api/chat`;
      const allMsgs = buildOllamaMessages(safeSystem, safeMessages);
      const payload = { model: modelId, messages: allMsgs, stream: false, options: { temperature } };
      if (safeTools.length) payload.tools = openaiToolSchemas(safeTools);
      const res = await window.PDLVault.httpFetch(url, {
        method: 'POST',
        headers: streamHeaders(providerId, key),
        body: JSON.stringify(payload)
      });
      const json = safeJson(res.body);
      if (!res.ok) throw new Error(json?.error || `Ollama HTTP ${res.status}`);
      const parsed = parseOllamaResponse(json);
      recordUsage(providerId, json?.prompt_eval_count || 0, json?.eval_count || 0);
      const ollamaUsage = (json?.prompt_eval_count != null || json?.eval_count != null)
        ? { prompt_eval_count: Number(json?.prompt_eval_count) || 0, eval_count: Number(json?.eval_count) || 0 }
        : {};
      return { text: parsed.text, toolCalls: parsed.toolCalls, providerId, model: modelId, usage: ollamaUsage };
    }

    const url = `${base}/chat/completions`;
    const allMsgs = buildOpenAIMessages(safeSystem, safeMessages);
    const payload = { model: modelId, messages: allMsgs, temperature, max_tokens: maxTokens };
    const effortLevel = openAIReasoningEffort(effort);
    if (effortLevel) payload.reasoning_effort = effortLevel;
    if (safeTools.length) payload.tools = openaiToolSchemas(safeTools);
    const res = await window.PDLVault.httpFetch(url, {
      method: 'POST',
      headers: streamHeaders(providerId, key),
      body: JSON.stringify(payload)
    });
    const json = safeJson(res.body);
    if (!res.ok) throw new Error(json?.error?.message || json?.message || `${state.name} HTTP ${res.status}`);
    const parsed = parseOpenAIResponse(json);
    const usage = json?.usage || {};
    recordUsage(providerId, usage.prompt_tokens || 0, usage.completion_tokens || 0);
    return { text: parsed.text, toolCalls: parsed.toolCalls, providerId, model: modelId, usage };
  }

  async function complete({ providerId, model, messages, system = '', maxTokens = 2048, temperature = 0.25, tools = [], skipFallback = false, effort = 'default', reasoning = 'auto', thinking = true, onProgress = null }) {
    const order = skipFallback ? [providerId] : getFailoverOrder(providerId);
    let primaryErr = null;
    for (const pid of order) {
      try {
        const out = await callSingleProvider({ providerId: pid, model, messages, system, maxTokens, temperature, tools, effort, reasoning, thinking, onProgress });
        if (!Array.isArray(out.toolCalls)) out.toolCalls = [];
        if (pid !== providerId) out.fallbackFrom = providerId;
        return out;
      } catch (err) {
        if (pid !== providerId) continue;
        primaryErr = err;
        // Retired model id: switch to a live model from the provider list and retry once.
        const switched = await autoSwitchModel(providerId, model, err);
        if (switched) {
          try {
            const out = await callSingleProvider({ providerId, model: switched, messages, system, maxTokens, temperature, tools, effort, reasoning, thinking, onProgress });
            if (!Array.isArray(out.toolCalls)) out.toolCalls = [];
            out.modelSwitchedFrom = model;
            return out;
          } catch (retryErr) {
            if (retryErr && retryErr.name === 'AbortError') throw retryErr;
          }
        }
        if (skipFallback) throw err;
        // The provider failed (rate limit, CORS, HTTP error, or any thrown
        // error) — continue with the next provider in the failover order.
      }
    }
    throw primaryErr || new Error(`No provider in the failover chain succeeded for ${providerId}`);
  }

  /* ---------------- streaming ---------------- */

  async function streamSingleProvider({ providerId, model, messages, system = '', maxTokens = 3072, temperature = 0.3, tools = [], onDelta, onProgress = null, signal, effort = 'default', reasoning = 'auto', thinking = true }) {
    const state = getProviderState(providerId);
    if (!state) throw new Error(`Unknown provider: ${providerId}`);
    if (state.isHarness) {
      const res = await runHarnessWithFallback({
        providerId,
        model: model || state.customModel || state.models[0]?.id,
        messages,
        system,
        onDelta,
        onProgress,
        signal,
        effort,
        reasoning,
        thinking
      });
      recordUsage(providerId, 0, Math.round((res.text || '').length / 4));
      return { ...res, toolCalls: Array.isArray(res.toolCalls) ? res.toolCalls : [] };
    }
    const key = await getApiKey(providerId);
    if (state.requiresKey && !key) throw new Error(`${state.name} API key is not configured.`);

    const modelId = model || state.customModel || state.models[0]?.id;
    const base = state.baseUrl.replace(/\/+$/, '');
    const { safeSystem, safeMessages } = prepare(providerId, messages, system);
    const safeTools = normalizeToolSchemas(tools);

    let url;
    let body;
    let headers;
    let parser = 'sse';
    let usage = {};
    let promptTokens = 0;
    let completionTokens = 0;
    let reasoningText = '';
    let text = '';
    const geminiStreamCalls = [];
    const openaiStreamCalls = [];
    const ollamaStreamCalls = [];

    if (providerId === 'gemini') {
      const generationConfig = { temperature, maxOutputTokens: maxTokens };
      const thinkingConfig = geminiThinkingConfig({ effort, thinking });
      if (thinkingConfig) generationConfig.thinkingConfig = thinkingConfig;
      const payload = {
        contents: buildGeminiContents(safeMessages),
        generationConfig
      };
      if (safeSystem) payload.systemInstruction = { parts: [{ text: safeSystem }] };
      if (safeTools.length) payload.tools = geminiToolSchemas(safeTools);
      url = `${base}/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`;
      headers = { 'Content-Type': 'application/json' };
      body = JSON.stringify(payload);
    } else if (providerId === 'ollama') {
      const payload = {
        model: modelId,
        messages: buildOllamaMessages(safeSystem, safeMessages),
        stream: true,
        options: { temperature }
      };
      if (safeTools.length) payload.tools = openaiToolSchemas(safeTools);
      url = `${base}/api/chat`;
      headers = streamHeaders(providerId, key);
      body = JSON.stringify(payload);
      parser = 'ndjson';
    } else {
      const payload = {
        model: modelId,
        messages: buildOpenAIMessages(safeSystem, safeMessages),
        temperature,
        max_tokens: maxTokens,
        stream: true,
        stream_options: { include_usage: true }
      };
      const effortLevel = openAIReasoningEffort(effort);
      if (effortLevel) payload.reasoning_effort = effortLevel;
      if (safeTools.length) payload.tools = openaiToolSchemas(safeTools);
      url = `${base}/chat/completions`;
      headers = streamHeaders(providerId, key);
      body = JSON.stringify(payload);
    }

    let response;
    try {
      response = await fetch(url, { method: 'POST', headers, body, signal });
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      // CORS / fetch failure: retry once through the native bridge or buffered path
      const fallback = await complete({ providerId, model: modelId, messages, system, maxTokens, temperature, tools, skipFallback: true, effort, reasoning, thinking });
      if (fallback.text) onDelta(fallback.text, { full: true });
      if (!Array.isArray(fallback.toolCalls)) fallback.toolCalls = [];
      return fallback;
    }

    if (!response.ok) {
      let message = `${state.name} HTTP ${response.status}`;
      try {
        const raw = await response.text();
        const json = safeJson(raw);
        message = json?.error?.message || json?.message || json?.error || message;
      } catch { /* ignore */ }
      throw new Error(message);
    }

    const accumulateOpenAICallChunks = (rawCalls) => {
      if (!Array.isArray(rawCalls)) return;
      for (const tc of rawCalls) {
        if (!tc) continue;
        const index = Number.isInteger(tc.index) ? tc.index : openaiStreamCalls.length;
        if (!openaiStreamCalls[index]) openaiStreamCalls[index] = { id: '', name: '', args: {}, argsRaw: '' };
        const entry = openaiStreamCalls[index];
        if (tc.id) entry.id = tc.id;
        const fn = tc.function || tc;
        if (fn && typeof fn.name === 'string' && fn.name) {
          if (!entry.name) entry.name = fn.name;
          else if (fn.name !== entry.name && !entry.name.endsWith(fn.name)) entry.name += fn.name;
        }
        const argSource = fn && fn.arguments !== undefined
          ? fn.arguments
          : (fn && fn.args !== undefined ? fn.args : undefined);
        if (typeof argSource === 'string') entry.argsRaw += argSource;
        else if (argSource && typeof argSource === 'object') Object.assign(entry.args, argSource);
      }
    };

    const handle = (json) => {
      if (!json) return;
      if (providerId === 'gemini') {
        const candidate = json.candidates && json.candidates[0];
        const parts = candidate?.content?.parts || [];
        for (const part of parts) {
          if (part.text) {
            text += part.text;
            onDelta(part.text, { reasoning: !!part.thought });
            if (part.thought) reasoningText += part.text;
          }
          if (part.functionCall) {
            const fc = part.functionCall;
            const idx = Number.isInteger(fc.index) ? fc.index : geminiStreamCalls.length;
            if (!geminiStreamCalls[idx]) {
              geminiStreamCalls[idx] = { id: fc.id || `call_${idx}`, name: fc.name || '', args: {} };
            }
            const entry = geminiStreamCalls[idx];
            if (fc.id) entry.id = fc.id;
            if (fc.name) entry.name = fc.name;
            if (typeof fc.args === 'string') entry.argsRaw = (entry.argsRaw || '') + fc.args;
            else if (fc.args && typeof fc.args === 'object') Object.assign(entry.args, fc.args);
          }
        }
        if (json.usageMetadata) usage = json.usageMetadata;
        return;
      }
      if (parser === 'ndjson') {
        if (json.message) {
          if (json.message.thinking) {
            reasoningText += json.message.thinking;
            onDelta(json.message.thinking, { reasoning: true });
          }
          if (json.message.content) {
            text += json.message.content;
            onDelta(json.message.content, {});
          }
          if (Array.isArray(json.message.tool_calls)) {
            json.message.tool_calls.forEach((tc, i) => {
              const fn = (tc && tc.function) || tc || {};
              const index = Number.isInteger(tc?.index) ? tc.index : i;
              if (!ollamaStreamCalls[index]) ollamaStreamCalls[index] = { id: tc?.id || `call_${index}`, name: '', args: {} };
              const entry = ollamaStreamCalls[index];
              if (fn.name) entry.name = fn.name;
              if (typeof fn.arguments === 'string') {
                const info = normalizeCallArgs(fn.arguments);
                Object.assign(entry.args, info.args);
                if (info.argsParseError) { entry.err = info.argsParseError; entry.raw = fn.arguments; }
              } else if (fn.arguments && typeof fn.arguments === 'object') {
                Object.assign(entry.args, fn.arguments);
              }
            });
          }
        }
        if (json.done) {
          promptTokens = json.prompt_eval_count || promptTokens;
          completionTokens = json.eval_count || completionTokens;
          if (json.prompt_eval_count != null || json.eval_count != null) {
            usage = {
              prompt_eval_count: Number(json.prompt_eval_count) || 0,
              eval_count: Number(json.eval_count) || 0
            };
          }
        }
        return;
      }
      const choice = json.choices && json.choices[0];
      const delta = choice?.delta || {};
      const piece = delta.content || (delta.message && delta.message.content) || '';
      if (piece) {
        text += piece;
        onDelta(piece, {});
      }
      const think = delta.reasoning_content || delta.reasoning || (choice?.message && choice.message.reasoning_content) || '';
      if (think) {
        reasoningText += think;
        onDelta(think, { reasoning: true });
      }
      if (Array.isArray(delta.tool_calls)) accumulateOpenAICallChunks(delta.tool_calls);
      if (Array.isArray(choice?.message?.tool_calls)) {
        for (const tc of choice.message.tool_calls) {
          const index = openaiStreamCalls.length;
          accumulateOpenAICallChunks([{ ...tc, index }]);
        }
      }
      if (json.usage) {
        promptTokens = json.usage.prompt_tokens || promptTokens;
        completionTokens = json.usage.completion_tokens || completionTokens;
        usage = json.usage;
      }
    };

    let fallbackText = '';
    if (parser === 'ndjson') {
      const out = await readNDJSON(response, handle, signal);
      fallbackText = out.fallbackText || '';
    } else {
      const out = await readSSE(response, handle, signal);
      fallbackText = out.fallbackText || '';
    }

    if (fallbackText) {
      const json = safeJson(fallbackText);
      if (json) handle(json);
    }

    if (!text && !reasoningText && !geminiStreamCalls.length && !openaiStreamCalls.length && !ollamaStreamCalls.length) {
      // provider ignored stream=true: parse as a normal completion
      const json = safeJson(fallbackText);
      const bufferText = json?.choices?.[0]?.message?.content || json?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || json?.message?.content || '';
      if (bufferText) {
        text = bufferText;
        onDelta(bufferText, {});
      }
      if (json) handle(json);
    }

    let streamToolCalls = [];
    if (providerId === 'gemini') {
      streamToolCalls = finalizeStreamToolCalls(geminiStreamCalls);
    } else if (parser === 'ndjson') {
      streamToolCalls = finalizeStreamToolCalls(ollamaStreamCalls);
    } else {
      streamToolCalls = finalizeStreamToolCalls(openaiStreamCalls);
    }

    if (providerId === 'gemini') {
      promptTokens = usage.promptTokenCount || promptTokens;
      completionTokens = usage.candidatesTokenCount || completionTokens;
    }
    recordUsage(providerId, promptTokens, completionTokens);
    return { text, reasoning: reasoningText, toolCalls: streamToolCalls, providerId, model: modelId, usage };
  }

  async function streamComplete({ providerId, model, messages, system = '', maxTokens = 3072, temperature = 0.3, tools = [], onDelta, onProgress = null, signal, skipFallback = false, effort = 'default', reasoning = 'auto', thinking = true }) {
    const order = skipFallback ? [providerId] : getFailoverOrder(providerId);
    let primaryErr = null;

    // HTTP providers buffer deltas and only emit them after the provider
    // succeeds, so a mid-stream failure can discard them. CLI harnesses stream
    // live (and report tool/session progress) because the user is watching the
    // CLI work in real time; once live text was emitted we cannot retract it.
    const attempt = async (pid, useModel) => {
      const live = !!getProviderState(pid)?.isHarness;
      const deltas = [];
      let liveEmitted = false;
      try {
        const res = await streamSingleProvider({
          providerId: pid,
          model: useModel,
          messages,
          system,
          maxTokens,
          temperature,
          tools,
          effort,
          reasoning,
          thinking,
          onProgress: live ? onProgress : null,
          onDelta: (delta, meta) => {
            if (!delta) return;
            if (meta && meta.reasoning && thinking === false) return;
            if (live) {
              liveEmitted = true;
              if (onDelta) onDelta(delta, meta || {});
            } else {
              deltas.push({ delta, meta: meta || {} });
            }
          },
          signal
        });
        return { res, deltas, live };
      } catch (err) {
        if (err && typeof err === 'object') {
          try { err.pdlPartialLive = liveEmitted; } catch { /* ignore */ }
        }
        throw err;
      }
    };

    for (const pid of order) {
      let outcome = null;
      try {
        outcome = await attempt(pid, model);
      } catch (err) {
        if (err && err.name === 'AbortError') throw err;
        if (err?.pdlPartialLive) throw err;
        if (pid !== providerId) continue;
        primaryErr = err;
        // Retired model id: switch to a live model from the provider list and retry once.
        const switched = await autoSwitchModel(providerId, model, err);
        if (switched) {
          try {
            outcome = await attempt(pid, switched);
            outcome.res.modelSwitchedFrom = model;
          } catch (retryErr) {
            if (retryErr && retryErr.name === 'AbortError') throw retryErr;
            if (retryErr?.pdlPartialLive) throw retryErr;
            outcome = null;
          }
        }
        if (!outcome && skipFallback) throw err;
      }
      if (!outcome) continue;
      if (!Array.isArray(outcome.res.toolCalls)) outcome.res.toolCalls = [];
      if (!outcome.live) {
        for (const d of outcome.deltas) {
          if (onDelta) onDelta(d.delta, d.meta);
        }
      }
      return outcome.res;
    }
    throw primaryErr || new Error(`No provider in the failover chain could stream for ${providerId}`);
  }

  async function getConnectedProviders() {
    const configs = loadConfigs();
    const out = [];
    for (const p of PROVIDERS) {
      if (configs[p.id]?.connected) out.push(getProviderState(p.id));
    }
    return out;
  }

  function safeJson(value) {
    if (value && typeof value === 'object') return value;
    try { return JSON.parse(value); } catch { return null; }
  }

  function detectProviderFromKey(rawKey = '') {
    const key = String(rawKey || '').trim();
    if (!key) return null;
    if (key.startsWith('AIza')) return 'gemini';
    if (key.startsWith('sk-ant-')) return 'claude';
    if (key.startsWith('sk-or-')) return 'openrouter';
    if (key.startsWith('gsk_')) return 'groq';
    if (key.startsWith('pplx-')) return 'perplexity';
    if (key.startsWith('hf_')) return 'huggingface';
    if (key.startsWith('sk_')) return 'pollinations';
    if (key.startsWith('r8_')) return 'replicate';
    if (key.startsWith('fw_')) return 'fireworks';
    // sk- is ambiguous (OpenAI, DeepSeek, others); prefer openai only when no other signal.
    if (key.startsWith('sk-')) return 'openai';
    return null;
  }

  async function autoValidateKey(providerId, apiKey, { baseUrl = '' } = {}) {
    const id = String(providerId || '').trim();
    const key = String(apiKey || '').trim();
    if (!id || !key) return { ok: false, error: 'Missing provider or key', models: [] };
    const meta = getProviderMeta(id);
    if (!meta) return { ok: false, error: 'Unknown provider', models: [] };
    // Store temporarily for validation/fetch using existing secure vault path.
    const prev = getApiKey(id);
    try {
      await setApiKey(id, key);
      if (baseUrl && (id === 'custom-openai' || id === 'local-openai')) saveConfig(id, { baseUrl });
      const models = await listModels(id, { force: true });
      if (Array.isArray(models) && models.length > 0) {
        const current = getChatModel();
        if (!current?.providerId || current.providerId === id) {
          saveChatModel(id, models[0].id);
        }
        saveConfig(id, { connected: true, lastError: '', lastTestedAt: Date.now() });
        return { ok: true, models, count: models.length };
      }
      // Some providers may not return models but key can still be valid.
      const tested = await testConnection(id);
      if (tested.ok) return { ok: true, models: [], count: 0 };
      return { ok: false, error: tested.error || 'Validation failed', models: [] };
    } catch (err) {
      // Restore previous key on failure.
      try {
        if (prev) await setApiKey(id, prev);
        else await setApiKey(id, '');
      } catch { /* ignore */ }
      return { ok: false, error: err?.message || 'Validation failed', models: [] };
    }
  }

  window.PDLProviders = {
    PROVIDERS,
    DEFAULT_FALLBACK_ORDER,
    detectProviderFromKey,
    autoValidateKey,
    getFailoverOrder,
    getProviderMeta,
    getProviderState,
    isConfigured: (providerId) => !!loadConfigs()[providerId]?.connected,
    saveConfig,
    setApiKey,
    getApiKey,
    hasApiKey,
    isEnabled,
    setEnabled,
    signOutProvider,
    testConnection,
    listModels,
    pickWorkingModel,
    rankWorkingModels,
    complete,
    streamComplete,
    getChatModel,
    saveChatModel,
    resolveChatTarget,
    loadAgentRouting,
    saveAgentRouting,
    getUsage,
    getConnectedProviders
  };
})();
