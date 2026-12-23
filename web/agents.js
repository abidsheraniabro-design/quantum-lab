/* Quantum Lab — Four-Agent Collaboration & Diff Approval Engine */
(() => {
  'use strict';

  const AGENTS = [
    {
      id: 'architect',
      name: 'Architect AI',
      short: 'Architect',
      icon: 'code',
      role: 'Architecture, stack choices, file structure, task breakdown',
      systemPrompt:
        'You are Architect AI inside Quantum Lab. Understand user requirements, design clean modular architecture, pick the best lightweight/free stack, break down tasks clearly, and specify exact file paths to create or update. Be concise and concrete.'
    },
    {
      id: 'developer',
      name: 'Developer AI',
      short: 'Developer',
      icon: 'terminal',
      role: 'Writes complete production code across frontend, backend, mobile & scripts',
      systemPrompt:
        'You are Developer AI inside Quantum Lab. Write complete, production-quality, runnable code — never placeholders or stubs. Whenever you create or modify a file, output the complete file inside a fenced code block tagged with `file:relative/path.ext` like:\n```file:index.html\n...\n```\nExplain changes briefly outside the code blocks.'
    },
    {
      id: 'debugger',
      name: 'Debugger AI',
      short: 'Debugger',
      icon: 'bug',
      role: 'Detects bugs, stack traces, security vulnerabilities and performance issues',
      systemPrompt:
        'You are Debugger AI inside Quantum Lab. Inspect the codebase and recent proposals for syntax errors, runtime edge cases, XSS/injection/secret leaks, broken paths, and performance issues. If a fix is needed, provide the corrected complete file inside a ```file:relative/path.ext``` block.'
    },
    {
      id: 'tester',
      name: 'Tester & Reviewer AI',
      short: 'Tester',
      icon: 'flask',
      role: 'Writes tests, validates builds, reviews quality and requirement coverage',
      systemPrompt:
        'You are Tester & Reviewer AI inside Quantum Lab. Verify requirements are met, check edge cases, review code quality, and write runnable tests (for JS projects, write `tests/app.test.js` using simple `test(name, fn)` and `assert(cond, msg)` inside a ```file:tests/app.test.js``` block so the built-in test runner can execute them).'
    }
  ];

  const MODES = [
    { id: 'all', label: 'All Agents' },
    { id: 'leader', label: 'Leader (Turbo)' },
    { id: 'architect', label: 'Architect' },
    { id: 'developer', label: 'Developer' },
    { id: 'debugger', label: 'Debugging' },
    { id: 'review', label: 'Code Review' },
    { id: 'autonomous', label: 'Autonomous' }
  ];

  const CHAT_PREFIX = 'pdl.chat.v1.';
  const TASK_PREFIX = 'pdl.tasks.v1.';
  const MAX_TOOL_ROUNDS = 6;

  const runtime = {
    busy: false,
    agentStatuses: { architect: 'idle', developer: 'idle', debugger: 'idle', tester: 'idle' },
    autoApply: false,
    listeners: new Set()
  };

  function agentIsWorking() {
    if (runtime.busy) return true;
    const statuses = runtime.agentStatuses || {};
    return Object.keys(statuses).some((id) => statuses[id] !== 'idle');
  }

  function syncAgentWorkingNotification() {
    const native = window.PDNative;
    if (!native || typeof native.notifyAgentWorking !== 'function') return;
    native.notifyAgentWorking(agentIsWorking());
  }

  function emit() {
    runtime.listeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
    syncAgentWorkingNotification();
  }

  function onUpdate(fn) {
    runtime.listeners.add(fn);
    return () => runtime.listeners.delete(fn);
  }

  function loadThread(projectId) {
    if (!projectId) return [];
    try {
      const list = JSON.parse(localStorage.getItem(CHAT_PREFIX + projectId) || '[]');
      return Array.isArray(list) ? list : [];
    } catch { return []; }
  }

  function saveThread(projectId, list) {
    if (!projectId) return;
    const trimmed = list.slice(-80);
    try { localStorage.setItem(CHAT_PREFIX + projectId, JSON.stringify(trimmed)); } catch { /* ignore */ }
    emit();
  }

  function clearThread(projectId) {
    if (!projectId) return;
    try { localStorage.removeItem(CHAT_PREFIX + projectId); } catch { /* ignore */ }
    emit();
  }

  function loadTasks(projectId) {
    if (!projectId) return [];
    try {
      const list = JSON.parse(localStorage.getItem(TASK_PREFIX + projectId) || '[]');
      return Array.isArray(list) ? list : [];
    } catch { return []; }
  }

  function saveTasks(projectId, tasks) {
    if (!projectId) return;
    try { localStorage.setItem(TASK_PREFIX + projectId, JSON.stringify(tasks)); } catch { /* ignore */ }
    emit();
  }

  function parseTaggedAgents(text) {
    const tags = [];
    const lower = String(text || '').toLowerCase();
    if (/@architect\b/.test(lower)) tags.push('architect');
    if (/@developer\b/.test(lower)) tags.push('developer');
    if (/@debugger\b/.test(lower)) tags.push('debugger');
    if (/@tester\b|@reviewer\b/.test(lower)) tags.push('tester');
    return tags;
  }

  function selectAgentsForTurn(mode, userText) {
    const tagged = parseTaggedAgents(userText);
    if (tagged.length) return tagged;
    let picked;
    switch (mode) {
      case 'architect': picked = ['architect']; break;
      case 'developer': picked = ['developer']; break;
      case 'debugger': picked = ['debugger']; break;
      case 'review': picked = ['tester']; break;
      case 'all':
      case 'autonomous':
      case 'leader':
      default:
        picked = ['architect', 'developer', 'debugger', 'tester'];
    }
    try {
      const enabled = window.PDLSettings?.prefs?.().agents?.enabled || {};
      const filtered = picked.filter((id) => enabled[id] !== false);
      if (filtered.length) return filtered;
    } catch { /* ignore */ }
    return picked;
  }

  function parseFileProposals(text) {
    const proposals = [];
    const re = /```(?:file:([^\n`]+))\n([\s\S]*?)```/g;
    let match;
    while ((match = re.exec(String(text || ''))) !== null) {
      const rawPath = match[1].trim().replace(/\\/g, '/').replace(/^\.?\//, '');
      if (!rawPath || rawPath.includes('..')) continue;
      proposals.push({
        id: 'prop_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        path: rawPath,
        content: match[2],
        status: 'pending'
      });
    }
    return proposals;
  }

  async function buildProjectContext(projectId) {
    if (!projectId) return 'No active project selected.';
    const project = window.PDLVault.loadProjects().find((p) => p.id === projectId);
    const files = await window.PDLVault.listProjectFiles(projectId);
    const nonDir = files.filter((f) => !f.isDir);
    const tree = nonDir.map((f) => `- ${f.path} (${f.encoding === 'base64' ? 'binary' : `${(f.content || '').length} chars`})`).join('\n');

    let budget = 14000;
    const snippets = [];
    // Prioritize index.html, package.json, main scripts, README
    const prioritized = [...nonDir].sort((a, b) => {
      const score = (p) => (/^(index\.html|package\.json|main\.|app\.|src\/)/i.test(p) ? 0 : 1);
      return score(a.path) - score(b.path);
    });
    for (const f of prioritized) {
      if (f.encoding !== 'utf8') continue;
      if (budget <= 0) break;
      const body = (f.content || '').slice(0, Math.min(3500, budget));
      snippets.push(`### ${f.path}\n\`\`\`\n${window.PDLVault.redactSecrets(body)}\n\`\`\``);
      budget -= body.length;
    }

    const tasks = loadTasks(projectId);
    const taskText = tasks.length
      ? tasks.map((t) => `- [${t.done ? 'x' : ' '}] ${t.title} (${t.owner || 'team'})`).join('\n')
      : 'None yet.';

    return [
      `Project: ${project ? project.name : projectId} (type: ${project ? project.type : 'unknown'})`,
      `Files (${nonDir.length}):\n${tree || '(empty)'}`,
      `Tasks:\n${taskText}`,
      snippets.length ? `File contents:\n${snippets.join('\n\n')}` : ''
    ].filter(Boolean).join('\n\n');
  }

  function resolveProviderForAgent(agentId) {
    const routing = window.PDLProviders.loadAgentRouting();
    const assigned = routing[agentId] || {};
    const primary = window.PDLProviders.getProviderState(assigned.provider);
    if (primary && primary.connected && window.PDLProviders.isEnabled?.(primary.id) !== false) {
      return { providerId: primary.id, model: assigned.model || primary.models[0]?.id };
    }
    // Fallback to any connected provider
    const fallbackIds = [...(routing.fallbackOrder || []), ...window.PDLProviders.PROVIDERS.map((p) => p.id)];
    for (const pid of fallbackIds) {
      const st = window.PDLProviders.getProviderState(pid);
      if (st && st.connected && window.PDLProviders.isEnabled?.(pid) !== false) {
        return { providerId: st.id, model: st.customModel || st.models[0]?.id };
      }
    }
    return null;
  }

  function getSkillsPromptForAgent(agentId) {
    if (!window.PDLMarketplace || typeof window.PDLMarketplace.getAgentSkillsPrompt !== 'function') return '';
    return window.PDLMarketplace.getAgentSkillsPrompt(agentId);
  }

  // Team Leader: parses the leader's JSON plan into per-agent assignments.
  function parseLeaderPlan(text) {
    const raw = String(text || '');
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return { tasks: {}, summary: '' };
    try {
      const parsed = JSON.parse(match[0]);
      const tasks = {};
      for (const agent of AGENTS) {
        const value = parsed?.tasks?.[agent.id];
        if (typeof value === 'string' && value.trim()) tasks[agent.id] = value.trim();
      }
      return { tasks, summary: String(parsed?.summary || '').trim().slice(0, 500) };
    } catch {
      return { tasks: {}, summary: '' };
    }
  }

  async function planWithLeader({ projectId, userText, sequence }) {
    const target = resolveProviderForAgent('architect') || resolveProviderForAgent('developer');
    if (!target) return { tasks: {}, summary: '' };
    const roster = sequence
      .map((id) => AGENTS.find((a) => a.id === id))
      .filter(Boolean)
      .map((a) => `- ${a.id} (${a.name}): ${a.role}`)
      .join('\n');
    const ctx = await buildProjectContext(projectId);
    const res = await window.PDLProviders.complete({
      providerId: target.providerId,
      model: target.model,
      system:
        'You are the Team Leader in Quantum Lab, coordinating a team of AI agents. Reply with ONLY a JSON object: {"summary":"one line plan","tasks":{"architect":"...","developer":"...","debugger":"...","tester":"..."}}. Give each agent a focused, non-overlapping task. Omit agents that are not needed. No code fences.',
      messages: [{
        role: 'user',
        content: `User request:\n${userText}\n\nTeam:\n${roster}\n\nProject context:\n${ctx}`
      }],
      maxTokens: 700,
      temperature: 0.2
    });
    return parseLeaderPlan(res?.text);
  }

  async function leaderSummary(projectId) {
    const target = resolveProviderForAgent('architect') || resolveProviderForAgent('developer');
    if (!target) return;
    const thread = loadThread(projectId)
      .slice(-12)
      .map((m) => `${m.author}: ${String(m.text || '').slice(0, 900)}`)
      .join('\n\n');
    const res = await window.PDLProviders.complete({
      providerId: target.providerId,
      model: target.model,
      system:
        'You are the Team Leader. Summarize the team results for the user in a few short bullets: what was done, what failed or is left, and the next step. Be honest about failures. Do not invent work that is not in the conversation.',
      messages: [{ role: 'user', content: `Team conversation:\n${thread}` }],
      maxTokens: 500,
      temperature: 0.2
    });
    const updated = loadThread(projectId);
    updated.push({
      id: 'm_' + Date.now().toString(36) + '_leader',
      role: 'agent',
      agentId: 'leader',
      author: 'Team Leader',
      text: String(res?.text || '').trim(),
      at: Date.now()
    });
    saveThread(projectId, updated);
  }

  async function runTurn({ projectId, mode = 'all', userText, extraContext = '' }) {
    if (runtime.busy) throw new Error('Agents are already running.');
    if (!projectId) throw new Error('Select or create a project first.');

    const cleanPrompt = String(userText || '').trim();
    if (!cleanPrompt) throw new Error('Enter a message.');

    const connectedAny = await window.PDLProviders.getConnectedProviders();
    if (!connectedAny.length) {
      throw new Error('No AI provider connected. Connect Gemini, OpenRouter, GitHub Models, Ollama, or DeepSeek in Profile first.');
    }

    runtime.busy = true;
    emit();
    syncAgentWorkingNotification();

    const thread = loadThread(projectId);
    thread.push({
      id: 'm_' + Date.now().toString(36),
      role: 'user',
      author: 'You',
      text: cleanPrompt,
      at: Date.now()
    });
    saveThread(projectId, thread);

    const sequence = selectAgentsForTurn(mode, cleanPrompt);
    const maxRounds = mode === 'autonomous' ? 2 : 1;

    let leaderPlan = null;
    if (mode === 'leader') {
      try {
        leaderPlan = await planWithLeader({ projectId, userText: cleanPrompt, sequence });
      } catch { leaderPlan = null; }
      if (leaderPlan && (leaderPlan.summary || Object.keys(leaderPlan.tasks || {}).length)) {
        const plannedThread = loadThread(projectId);
        plannedThread.push({
          id: 'm_' + Date.now().toString(36) + '_plan',
          role: 'agent',
          agentId: 'leader',
          author: 'Team Leader',
          text: `Plan: ${leaderPlan.summary || 'Divide and execute'}\n${Object.entries(leaderPlan.tasks || {}).map(([id, task]) => `- ${id}: ${task}`).join('\n')}`,
          at: Date.now()
        });
        saveThread(projectId, plannedThread);
      }
    }

    try {
      for (let round = 0; round < maxRounds; round += 1) {
        for (const agentId of sequence) {
          const agent = AGENTS.find((a) => a.id === agentId);
          if (!agent) continue;
          const target = resolveProviderForAgent(agentId);
          if (!target) throw new Error(`No connected provider available for ${agent.name}`);

          runtime.agentStatuses[agentId] = 'thinking';
          emit();

          const projectCtx = await buildProjectContext(projectId);
          const recentHistory = loadThread(projectId)
            .slice(-10)
            .map((m) => `${m.author}: ${m.text}`)
            .join('\n\n');

          const skillsExtra = getSkillsPromptForAgent(agentId);
          const browserTools = (window.PDLBrowserAgent && typeof window.PDLBrowserAgent.toolDefinitions === 'function')
            ? window.PDLBrowserAgent.toolDefinitions()
            : [];
          const toolNote = browserTools.length
            ? `Browser tools available: ${browserTools.map((tool) => tool.name).join(', ')}. Use them only when the task needs web inspection or interaction. Starting a session and every navigation require user approval, and every result is returned in a tool message. Never claim a browser action succeeded unless the tool result shows it.`
            : '';
          const system = [
            agent.systemPrompt,
            toolNote,
            skillsExtra,
            window.PDLMemory?.buildContext?.() || '',
            'Shared Project Context:\n' + projectCtx,
            extraContext ? 'Additional Context:\n' + extraContext : ''
          ].filter(Boolean).join('\n\n');

          const assignment = leaderPlan?.tasks?.[agentId];
          const assignmentLine = assignment ? `Team Leader assigned you: ${assignment}\n\n` : '';
          const roundPrompt = assignmentLine + (round === 0
            ? `Recent shared conversation:\n${recentHistory}\n\nRespond as ${agent.name}. Coordinate with the other agents and build directly on their work.`
            : `Autonomous verification pass #${round + 1}. Review the latest code & conversation:\n${recentHistory}\n\nConfirm if everything is complete or fix any remaining issue.`);

          const messages = [{ role: 'user', content: roundPrompt }];
          const collectedText = [];
          const toolEvents = [];
          let lastReply = null;

          for (let step = 0; step < MAX_TOOL_ROUNDS; step += 1) {
            const reply = await window.PDLProviders.complete({
              providerId: target.providerId,
              model: target.model,
              system,
              messages,
              tools: browserTools,
              maxTokens: 2800,
              temperature: agentId === 'debugger' || agentId === 'tester' ? 0.15 : 0.3
            });
            lastReply = reply;
            if (reply?.text) collectedText.push(reply.text);
            const calls = Array.isArray(reply?.toolCalls) ? reply.toolCalls : [];
            if (!calls.length) break;

            messages.push({ role: 'assistant', content: reply.text || '', toolCalls: calls });
            for (const tc of calls) {
              let result;
              if (!window.PDLBrowserAgent || typeof window.PDLBrowserAgent.executeTool !== 'function') {
                result = { ok: false, error: 'Browser tools are unavailable' };
              } else {
                try {
                  result = await window.PDLBrowserAgent.executeTool(tc.name, tc.args, {
                    providerId: target.providerId,
                    agentName: agent.name
                  });
                } catch (err) {
                  result = { ok: false, error: err?.message || String(err) };
                }
              }
              const denied = result && result.error === 'denied by user';
              const status = denied ? 'denied' : (result && result.ok === false ? 'error' : 'done');
              const summary = result && result.type === 'image'
                ? `image ${result.mimeType || ''}`
                : result && result.imageUnavailable
                  ? (result.text || 'Image unavailable')
                  : result && result.error
                    ? result.error
                    : result && typeof result.text === 'string'
                      ? result.text.slice(0, 160)
                      : result && result.url
                        ? result.url
                        : '';
              toolEvents.push({
                id: tc.id,
                name: tc.name,
                args: tc.args,
                status,
                approval: denied ? 'denied' : (status === 'error' && /blocked/i.test(String(result?.error || '')) ? 'blocked' : 'approved'),
                error: result?.error || '',
                resultSummary: String(summary || '').slice(0, 240)
              });
              messages.push({
                role: 'tool',
                toolCallId: tc.id,
                name: tc.name,
                result
              });
            }
            if (step === MAX_TOOL_ROUNDS - 1) break;
          }

          const finalText = collectedText.filter(Boolean).join('\n\n');
          const proposals = parseFileProposals(finalText);

          // In autonomous mode with autoApply enabled, apply file edits directly
          if (mode === 'autonomous' && runtime.autoApply && proposals.length) {
            for (const prop of proposals) {
              await window.PDLVault.writeProjectFile(projectId, prop.path, prop.content, { source: `ai:${agentId}` });
              prop.status = 'applied';
              window.PDLVault.logAudit('ai.auto_apply', { projectId, agentId, path: prop.path });
            }
            window.dispatchEvent(new CustomEvent('pdl:workspace-reload', { detail: { projectId } }));
          }

          const updated = loadThread(projectId);
          updated.push({
            id: 'm_' + Date.now().toString(36) + '_' + agentId,
            role: 'agent',
            agentId,
            author: agent.name,
            provider: lastReply?.providerId || target.providerId,
            model: lastReply?.model || target.model,
            text: finalText,
            proposals,
            toolEvents,
            at: Date.now()
          });
          saveThread(projectId, updated);
          runtime.agentStatuses[agentId] = 'idle';
          emit();
        }
      }
      if (mode === 'leader') {
        try { await leaderSummary(projectId); } catch { /* leader summary is best-effort */ }
      }
    } finally {
      Object.keys(runtime.agentStatuses).forEach((k) => { runtime.agentStatuses[k] = 'idle'; });
      runtime.busy = false;
      emit();
      syncAgentWorkingNotification();
    }
  }

  async function applyProposal(projectId, messageId, proposalId) {
    const thread = loadThread(projectId);
    const msg = thread.find((m) => m.id === messageId);
    if (!msg || !Array.isArray(msg.proposals)) return false;
    const prop = msg.proposals.find((p) => p.id === proposalId);
    if (!prop || prop.status === 'applied') return false;

    await window.PDLVault.writeProjectFile(projectId, prop.path, prop.content, { source: `ai:${msg.agentId || 'agent'}` });
    prop.status = 'applied';
    saveThread(projectId, thread);
    window.PDLVault.logAudit('ai.approve_diff', { projectId, path: prop.path, agentId: msg.agentId });
    window.dispatchEvent(new CustomEvent('pdl:workspace-reload', { detail: { projectId } }));
    return true;
  }

  function rejectProposal(projectId, messageId, proposalId) {
    const thread = loadThread(projectId);
    const msg = thread.find((m) => m.id === messageId);
    if (!msg || !Array.isArray(msg.proposals)) return false;
    const prop = msg.proposals.find((p) => p.id === proposalId);
    if (!prop) return false;
    prop.status = 'rejected';
    saveThread(projectId, thread);
    return true;
  }

  async function scaffoldProjectFromPrompt(project, promptText) {
    const target = resolveProviderForAgent('developer') || resolveProviderForAgent('architect');
    if (!target) throw new Error('Connect an AI provider in Profile first to generate a project from a prompt.');

    const res = await window.PDLProviders.complete({
      providerId: target.providerId,
      model: target.model,
      system:
        'You are Quantum Lab scaffolding engine. Generate a complete, clean, runnable project matching the requested category and description. Output every file in a fenced block tagged `file:relative/path.ext`. Include a concise README.md.',
      messages: [{
        role: 'user',
        content: `Project name: ${project.name}\nCategory: ${project.type}\nRequirements:\n${promptText}`
      }],
      maxTokens: 3200,
      temperature: 0.25
    });

    const proposals = parseFileProposals(res.text);
    if (!proposals.length) {
      await window.PDLVault.writeProjectFile(project.id, 'README.md', `# ${project.name}\n\n${res.text}`, { source: 'ai:scaffold' });
      return 1;
    }
    for (const p of proposals) {
      await window.PDLVault.writeProjectFile(project.id, p.path, p.content, { source: 'ai:scaffold' });
    }
    window.PDLVault.logAudit('ai.scaffold_project', { projectId: project.id, files: proposals.length });
    return proposals.length;
  }

  window.PDLAgents = {
    AGENTS,
    MODES,
    runtime,
    onUpdate,
    loadThread,
    saveThread,
    clearThread,
    loadTasks,
    saveTasks,
    runTurn,
    parseLeaderPlan,
    applyProposal,
    rejectProposal,
    parseFileProposals,
    scaffoldProjectFromPrompt
  };
})();
