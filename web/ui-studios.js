/* Quantum Lab — Interactive Studios UI (GitHub, Doctor, Terminal, APK, API, DB, Deploy, Marketplace) */
(() => {
  'use strict';

  const esc = (v = '') => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function openSheet(title, html) {
    if (window.PDLShell && typeof window.PDLShell.openSheet === 'function') {
      window.PDLShell.openSheet(title, html);
    }
  }
  function closeSheet() {
    if (window.PDLShell && typeof window.PDLShell.closeSheet === 'function') {
      window.PDLShell.closeSheet();
    }
  }
  function toast(msg) {
    if (window.PDLNotify) window.PDLNotify(msg);
  }
  function activeProjectId() {
    const settings = window.PDLVault.loadSettings();
    const list = window.PDLVault.loadProjects();
    if (settings.lastProject && list.some((p) => p.id === settings.lastProject)) return settings.lastProject;
    return list[0] ? list[0].id : null;
  }

  function projectPickerHtml(selectedId, idAttr = 'studioProjSelect') {
    const list = window.PDLVault.loadProjects();
    if (!list.length) return '<p class="sheet-note">Create a project first to target workspace files.</p>';
    return `
      <div class="field">
        <label for="${idAttr}">Target Project</label>
        <select id="${idAttr}">
          ${list.map((p) => `<option value="${esc(p.id)}" ${p.id === selectedId ? 'selected' : ''}>${esc(p.name)} (${esc(p.type)})</option>`).join('')}
        </select>
      </div>`;
  }

  /* ==================== 1. PROJECT WIZARD ==================== */

  const CATEGORIES = [
    ['web', 'Web Application'],
    ['website', 'Website / Landing Page'],
    ['android', 'Android Application (Kotlin)'],
    ['pwa', 'Cross-Platform PWA'],
    ['api', 'Backend / REST API'],
    ['python', 'Python Application'],
    ['game', 'Game (HTML5 Canvas)'],
    ['automation', 'Automation Tool'],
    ['ai', 'AI Application'],
    ['database', 'Database / SQL Project'],
    ['fullstack', 'Full-Stack App']
  ];

  function openProjectWizard() {
    const catOpts = CATEGORIES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
    openSheet('New Project Wizard', `
      <div class="studio-tabs" id="wizTabs">
        <button class="studio-tab is-active" data-wiz="template">Template / Blank</button>
        <button class="studio-tab" data-wiz="ai">AI Prompt</button>
        <button class="studio-tab" data-wiz="github">GitHub Clone</button>
        <button class="studio-tab" data-wiz="import">ZIP / Files</button>
      </div>

      <div id="wizBody">
        <form id="wizTemplateForm">
          <div class="field">
            <label for="wizName">Project Name</label>
            <input id="wizName" name="name" maxlength="60" placeholder="e.g. Task Tracker" required autocomplete="off" />
          </div>
          <div class="field">
            <label for="wizCat">Category</label>
            <select id="wizCat" name="type">${catOpts}</select>
          </div>
          <div class="field"><label for="wizStarter">Starter template</label>
            <select id="wizStarter">
              <option value="blank">Blank</option>
              <option value="html">HTML/CSS/JS web app</option>
              <option value="android-kotlin">Android (Kotlin + Gradle)</option>
              <option value="android-java">Android (Java + Gradle)</option>
              <option value="flutter">Flutter app</option>
              <option value="python">Python script</option>
            </select>
          </div>
          <div class="btn-row">
            <button type="button" class="btn ghost" data-close-sheet>Cancel</button>
            <button type="submit" class="btn primary">Create Project</button>
          </div>
        </form>
      </div>
    `);

    const body = $('#wizBody');
    const seedProjectTemplate = async (projectId, starter, name) => {
      const w = (p, c) => window.PDLVault.writeProjectFile(projectId, p, c, { source: 'wizard' });
      const safe = String(name || 'MyApp').replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'MyApp';
      const pkg = 'com.quantumlab.' + safe.toLowerCase().replace(/[^a-z0-9]+/g, '');
      if (starter === 'html') {
        await w('index.html', `<!doctype html>\n<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safe}</title><link rel="stylesheet" href="style.css"></head><body>\n  <main class="app"><h1>${safe}</h1><p>Built in Quantum Lab.</p><button id="btn">Tap me</button></main>\n  <script src="app.js"></script>\n</body></html>\n`);
        await w('style.css', `body{font-family:system-ui,sans-serif;margin:0;padding:24px;background:#0b0f14;color:#e7eef7}.app{max-width:720px;margin:0 auto}button{padding:10px 14px;border-radius:10px;border:0;background:#3ddc97;color:#062016;font-weight:700}\n`);
        await w('app.js', `document.getElementById('btn')?.addEventListener('click',()=>alert('Hello from ${safe}!'));\n`);
        await w('README.md', `# ${safe}\n\nHTML/CSS/JS starter created in Quantum Lab.\n`);
      } else if (starter === 'android-kotlin') {
        await w('settings.gradle.kts', `pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }\ndependencyResolutionManagement { repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS); repositories { google(); mavenCentral() } }\nrootProject.name = "${safe}"\ninclude(":app")\n`);
        await w('build.gradle.kts', `plugins { id("com.android.application") version "8.5.2" apply false; id("org.jetbrains.kotlin.android") version "1.9.24" apply false }\n`);
        await w('gradle.properties', `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8\nandroid.useAndroidX=true\nkotlin.code.style=official\nandroid.nonTransitiveRClass=true\n`);
        await w('app/build.gradle.kts', `plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }\nandroid {\n  namespace = "${pkg}"\n  compileSdk = 35\n  defaultConfig { applicationId = "${pkg}"; minSdk = 24; targetSdk = 35; versionCode = 1; versionName = "1.0" }\n  buildTypes { release { isMinifyEnabled = false } }\n  compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }\n  kotlinOptions { jvmTarget = "17" }\n}\ndependencies { implementation("androidx.core:core-ktx:1.13.1"); implementation("androidx.appcompat:appcompat:1.7.0"); implementation("com.google.android.material:material:1.12.0") }\n`);
        await w('app/src/main/AndroidManifest.xml', `<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n  <application android:label="${safe}" android:theme="@style/Theme.Material3.DayNight.NoActionBar">\n    <activity android:name=".MainActivity" android:exported="true">\n      <intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter>\n    </activity>\n  </application>\n</manifest>\n`);
        await w('app/src/main/java/' + pkg.replace(/\./g,'/') + '/MainActivity.kt', `package ${pkg}\n\nimport android.os.Bundle\nimport android.widget.TextView\nimport androidx.appcompat.app.AppCompatActivity\n\nclass MainActivity : AppCompatActivity() {\n  override fun onCreate(savedInstanceState: Bundle?) {\n    super.onCreate(savedInstanceState)\n    val tv = TextView(this)\n    tv.text = "Hello from ${safe}"\n    tv.textSize = 22f\n    setContentView(tv)\n  }\n}\n`);
        await w('README.md', `# ${safe}\n\nKotlin Android starter (Gradle).\n\n## Build\n- Open in Android Studio / build with Gradle\n- Or push to GitHub and use Actions workflow\n`);
      } else if (starter === 'android-java') {
        await w('settings.gradle', `pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }\ndependencyResolutionManagement { repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS); repositories { google(); mavenCentral() } }\nrootProject.name = "${safe}"\ninclude ':app'\n`);
        await w('build.gradle', `plugins { id 'com.android.application' version '8.5.2' apply false }\n`);
        await w('gradle.properties', `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8\nandroid.useAndroidX=true\nandroid.nonTransitiveRClass=true\n`);
        await w('app/build.gradle', `plugins { id 'com.android.application' }\nandroid {\n  namespace '${pkg}'\n  compileSdk 35\n  defaultConfig { applicationId '${pkg}'; minSdk 24; targetSdk 35; versionCode 1; versionName "1.0" }\n  buildTypes { release { minifyEnabled false } }\n  compileOptions { sourceCompatibility JavaVersion.VERSION_17; targetCompatibility JavaVersion.VERSION_17 }\n}\ndependencies { implementation 'androidx.appcompat:appcompat:1.7.0'; implementation 'com.google.android.material:material:1.12.0' }\n`);
        await w('app/src/main/AndroidManifest.xml', `<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n  <application android:label="${safe}" android:theme="@style/Theme.Material3.DayNight.NoActionBar">\n    <activity android:name=".MainActivity" android:exported="true">\n      <intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter>\n    </activity>\n  </application>\n</manifest>\n`);
        await w('app/src/main/java/' + pkg.replace(/\./g,'/') + '/MainActivity.java', `package ${pkg};\n\nimport android.os.Bundle;\nimport android.widget.TextView;\nimport androidx.appcompat.app.AppCompatActivity;\n\npublic class MainActivity extends AppCompatActivity {\n  @Override\n  protected void onCreate(Bundle savedInstanceState) {\n    super.onCreate(savedInstanceState);\n    TextView tv = new TextView(this);\n    tv.setText("Hello from ${safe}");\n    tv.setTextSize(22f);\n    setContentView(tv);\n  }\n}\n`);
        await w('README.md', `# ${safe}\n\nJava Android starter (Gradle).\n\n## Build\n- Open in Android Studio / build with Gradle\n- Or push to GitHub and use Actions workflow\n`);
      } else if (starter === 'flutter') {
        await w('pubspec.yaml', `name: ${safe.toLowerCase().replace(/[^a-z0-9_]+/g,'_')}\ndescription: A Flutter starter created in Quantum Lab.\npublish_to: 'none'\nversion: 1.0.0+1\n\nenvironment:\n  sdk: '>=3.3.0 <4.0.0'\n\ndependencies:\n  flutter:\n    sdk: flutter\n  cupertino_icons: ^1.0.8\n\ndev_dependencies:\n  flutter_test:\n    sdk: flutter\n  flutter_lints: ^4.0.0\n\nflutter:\n  uses-material-design: true\n`);
        await w('lib/main.dart', `import 'package:flutter/material.dart';\n\nvoid main() => runApp(const MyApp());\n\nclass MyApp extends StatelessWidget {\n  const MyApp({super.key});\n  @override\n  Widget build(BuildContext context) {\n    return MaterialApp(\n      home: Scaffold(\n        appBar: AppBar(title: const Text('${safe}')),\n        body: const Center(child: Text('Hello from ${safe}')),\n      ),\n    );\n  }\n}\n`);
        await w('README.md', `# ${safe}\n\nFlutter starter created in Quantum Lab.\n\n## Run/build\n- flutter pub get\n- flutter run\n- flutter build apk\n`);
      } else if (starter === 'python') {
        await w('main.py', `def main():\n    print("Hello from ${safe}")\n\nif __name__ == "__main__":\n    main()\n`);
        await w('README.md', `# ${safe}\n\nPython starter created in Quantum Lab.\n`);
      } else {
        await w('README.md', `# ${safe}\n`, { source: 'wizard' });
      }
    };

    const bindTemplate = () => {
      $('#wizTemplateForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = $('#wizName').value.trim();
        if (!name) return;
        const type = $('#wizCat').value;
        const starter = $('#wizStarter')?.value || ($('#wizBlank')?.checked ? 'blank' : 'blank');
        const project = {
          id: `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          name,
          type,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          seededAt: Date.now(),
          status: 'draft'
        };
        const list = window.PDLVault.loadProjects();
        list.unshift(project);
        window.PDLVault.saveProjects(list);
        await seedProjectTemplate(project.id, starter, name);
        window.PDLVault.saveSettings({ lastProject: project.id });
        window.dispatchEvent(new CustomEvent('pdl:refresh-projects'));
        closeSheet();
        toast(`"${name}" created`);
        setTimeout(() => window.PDLWorkspace?.open(project.id), 150);
      });
    };
    bindTemplate();

    $('#wizTabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-wiz]');
      if (!btn) return;
      $$('#wizTabs .studio-tab').forEach((t) => t.classList.toggle('is-active', t === btn));
      const mode = btn.dataset.wiz;

      if (mode === 'template') {
        body.innerHTML = `
          <form id="wizTemplateForm">
            <div class="field"><label for="wizName">Project Name</label><input id="wizName" maxlength="60" placeholder="e.g. Habit Tracker" required /></div>
            <div class="field"><label for="wizCat">Category</label><select id="wizCat">${catOpts}</select></div>
            <div class="field"><label for="wizStarter">Starter template</label>
              <select id="wizStarter">
                <option value="blank">Blank</option>
                <option value="html">HTML/CSS/JS web app</option>
                <option value="android-kotlin">Android (Kotlin + Gradle)</option>
                <option value="android-java">Android (Java + Gradle)</option>
                <option value="flutter">Flutter app</option>
                <option value="python">Python script</option>
              </select>
            </div>
            <div class="btn-row"><button type="button" class="btn ghost" data-close-sheet>Cancel</button><button type="submit" class="btn primary">Create Project</button></div>
          </form>`;
        bindTemplate();
      } else if (mode === 'ai') {
        body.innerHTML = `
          <form id="wizAiForm">
            <div class="field"><label for="wizAiName">Project Name</label><input id="wizAiName" maxlength="60" placeholder="e.g. Expense Splitter" required /></div>
            <div class="field"><label for="wizAiCat">Category</label><select id="wizAiCat">${catOpts}</select></div>
            <div class="field"><label for="wizAiPrompt">Describe your application</label><textarea id="wizAiPrompt" rows="4" placeholder="Build a mobile-first offline expense tracker with categories, charts and localStorage..." required style="width:100%;padding:10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line)"></textarea></div>
            <div class="btn-row"><button type="button" class="btn ghost" data-close-sheet>Cancel</button><button type="submit" class="btn primary" id="wizAiBtn">Generate with AI</button></div>
          </form>`;
        $('#wizAiForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          const btnEl = $('#wizAiBtn');
          btnEl.disabled = true;
          btnEl.textContent = 'Generating…';
          const project = {
            id: `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
            name: $('#wizAiName').value.trim(),
            type: $('#wizAiCat').value,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            seededAt: Date.now(),
            status: 'ai-generated'
          };
          try {
            const count = await window.PDLAgents.scaffoldProjectFromPrompt(project, $('#wizAiPrompt').value.trim());
            const list = window.PDLVault.loadProjects();
            list.unshift(project);
            window.PDLVault.saveProjects(list);
            window.PDLVault.saveSettings({ lastProject: project.id });
            window.dispatchEvent(new CustomEvent('pdl:refresh-projects'));
            closeSheet();
            toast(`Generated ${count} file(s)`);
            setTimeout(() => window.PDLWorkspace?.open(project.id), 150);
          } catch (err) {
            toast(err.message || 'AI generation failed');
            btnEl.disabled = false;
            btnEl.textContent = 'Generate with AI';
          }
        });
      } else if (mode === 'github') {
        body.innerHTML = `
          <form id="wizGhForm">
            <div class="field"><label for="wizGhRepo">GitHub Repository (owner/repo or URL)</label><input id="wizGhRepo" placeholder="e.g. abidsheraniabro-design/quantum-lab" required /></div>
            <div class="field"><label for="wizGhBranch">Branch (optional)</label><input id="wizGhBranch" placeholder="main" /></div>
            <p class="fine">Public repositories clone without authentication; connect GitHub in Profile for private repos.</p>
            <div class="btn-row" style="margin-top:10px"><button type="button" class="btn ghost" data-close-sheet>Cancel</button><button type="submit" class="btn primary" id="wizGhBtn">Clone Repository</button></div>
          </form>`;
        $('#wizGhForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          const raw = $('#wizGhRepo').value.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
          const parts = raw.split('/').filter(Boolean);
          if (parts.length < 2) { toast('Enter owner/repo'); return; }
          const btnEl = $('#wizGhBtn');
          btnEl.disabled = true;
          btnEl.textContent = 'Cloning…';
          try {
            const project = await window.PDLGitHub.cloneRepoIntoProject(parts[0], parts[1], $('#wizGhBranch').value.trim() || null);
            window.PDLVault.saveSettings({ lastProject: project.id });
            closeSheet();
            toast(`Cloned ${parts[0]}/${parts[1]}`);
            setTimeout(() => window.PDLWorkspace?.open(project.id), 150);
          } catch (err) {
            toast(err.message || 'Clone failed');
            btnEl.disabled = false;
            btnEl.textContent = 'Clone Repository';
          }
        });
      } else if (mode === 'import') {
        body.innerHTML = `
          <div class="field"><label for="wizImpName">Project Name</label><input id="wizImpName" value="Imported Project" /></div>
          <div class="btn-row">
            <button type="button" class="btn primary" id="wizPickZip">Upload ZIP Archive</button>
            <button type="button" class="btn ghost" id="wizPickFiles">Select Local Files</button>
          </div>
          <input type="file" id="wizZipFile" accept=".zip,application/zip" hidden />
          <input type="file" id="wizLocalFiles" multiple hidden />`;
        const createAndOpen = async () => {
          const name = $('#wizImpName').value.trim() || 'Imported Project';
          const project = {
            id: `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
            name,
            type: 'web',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            seededAt: Date.now(),
            status: 'imported'
          };
          const list = window.PDLVault.loadProjects();
          list.unshift(project);
          window.PDLVault.saveProjects(list);
          window.PDLVault.saveSettings({ lastProject: project.id });
          window.dispatchEvent(new CustomEvent('pdl:refresh-projects'));
          return project;
        };
        $('#wizPickZip').addEventListener('click', () => $('#wizZipFile').click());
        $('#wizPickFiles').addEventListener('click', () => $('#wizLocalFiles').click());
        $('#wizZipFile').addEventListener('change', async (e) => {
          const file = e.target.files[0];
          if (!file || !window.PDL_EDITOR?.fflate) return;
          const project = await createAndOpen();
          const bytes = new Uint8Array(await file.arrayBuffer());
          const entries = window.PDL_EDITOR.fflate.unzipSync(bytes);
          let count = 0;
          for (const [p, data] of Object.entries(entries)) {
            if (p.endsWith('/') || p.includes('__MACOSX') || p.includes('..') || p.includes('node_modules/') || p.includes('.git/')) continue;
            await window.PDLVault.writeProjectFile(project.id, p, new TextDecoder().decode(data), { source: 'wizard:zip' });
            count += 1;
          }
          closeSheet();
          toast(`Imported ${count} files from ZIP`);
          setTimeout(() => window.PDLWorkspace?.open(project.id), 150);
        });
        $('#wizLocalFiles').addEventListener('change', async (e) => {
          const files = Array.from(e.target.files || []);
          if (!files.length) return;
          const project = await createAndOpen();
          for (const f of files) {
            await window.PDLVault.writeProjectFile(project.id, f.name, await f.text(), { source: 'wizard:file' });
          }
          closeSheet();
          toast(`Imported ${files.length} file(s)`);
          setTimeout(() => window.PDLWorkspace?.open(project.id), 150);
        });
      }
    });
  }

  /* ==================== 2. AI PROVIDER SHEET ==================== */

  async function openProviderSheet(providerId) {
    const st = window.PDLProviders.getProviderState(providerId);
    if (!st) return;
    const existingKey = await window.PDLProviders.getApiKey(providerId);
    const modelOpts = st.models.map((m) => `<option value="${esc(m.id)}" ${st.customModel === m.id ? 'selected' : ''}>${esc(m.label)} (${esc(m.ctx)} · ${m.free ? 'free' : 'paid'})</option>`).join('');

    openSheet(st.name, `
      <div class="kv"><span>Billing</span><span>${esc(st.tierLabel)}</span></div>
      <div class="kv"><span>Status</span><span id="provConnStatus">${st.connected ? `connected (${st.lastLatencyMs || 0}ms)` : 'not connected'}</span></div>
      <div class="kv"><span>Capabilities</span><span>${esc(st.capabilities.join(', '))}</span></div>
      <div class="kv"><span>Rate limits</span><span>${esc(st.rateLimits)}</span></div>
      <p class="fine" style="margin-bottom:12px">${esc(st.pricing)}</p>

      ${st.hasCustomUrl ? `
        <div class="field">
          <label for="provBaseUrl">Endpoint Base URL</label>
          <input id="provBaseUrl" value="${esc(st.baseUrl)}" placeholder="https://..." />
        </div>` : ''}

      <div class="field">
        <label for="provModelSelect">Test / Default Model</label>
        <select id="provModelSelect">${modelOpts}</select>
      </div>

      <div class="field">
        <label for="provCustomModel">Or Custom Model ID</label>
        <input id="provCustomModel" value="${esc(st.customModel)}" placeholder="Leave blank to use selected model" />
      </div>

      <div class="field">
        <label for="provApiKey">${st.requiresKey ? 'API Key' : 'Token (optional)'}</label>
        <input id="provApiKey" type="password" value="${esc(existingKey)}" placeholder="${esc(st.keyPlaceholder)}" autocomplete="off" />
        <p class="hint">Stored encrypted via ${esc(window.PDLVault.vaultBackendLabel())}. Never injected into AI prompts.</p>
        <p class="hint" id="provKeyAutoStatus" aria-live="polite"></p>
      </div>

      ${st.lastError ? `<div class="sheet-note" style="color:#ff9b9b;border-color:rgba(255,115,115,.3);background:rgba(255,115,115,.08)">Last error: ${esc(st.lastError)}</div>` : ''}

      <div class="btn-row" style="margin-top:12px">
        <button class="btn primary" id="provSaveTest">Test &amp; Save</button>
        ${existingKey ? '<button class="btn ghost" id="provClearKey">Disconnect</button>' : ''}
      </div>
      ${st.docsUrl ? `<a class="btn ghost full" href="${esc(st.docsUrl)}" target="_blank" rel="noopener">Get API key / docs</a>` : ''}
    `);

    $('#provSaveTest').addEventListener('click', async () => {
      const btn = $('#provSaveTest');
      btn.disabled = true;
      btn.textContent = 'Testing…';
      const keyVal = $('#provApiKey').value.trim();
      const customModel = $('#provCustomModel').value.trim();
      const selectedModel = customModel || $('#provModelSelect').value;
      const patch = { customModel: selectedModel };
      if ($('#provBaseUrl')) patch.baseUrl = $('#provBaseUrl').value.trim() || st.baseUrl;
      window.PDLProviders.saveConfig(providerId, patch);
      if (keyVal) await window.PDLProviders.setApiKey(providerId, keyVal);

      const res = await window.PDLProviders.testConnection(providerId, selectedModel);
      window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
      if (res.ok) {
        toast(`${st.name} connected (${res.latency}ms)`);
        closeSheet();
        return;
      }

      // The selected model may be retired. Fetch the provider's live model
      // list and retry automatically instead of making the user guess.
      const auto = await tryAutoModel(providerId, selectedModel, res.error);
      if (auto.ok) {
        toast(`Model unavailable — auto-switched to ${auto.model} (${auto.latency}ms)`);
        closeSheet();
        return;
      }

      toast(`Failed: ${res.error}`);
      btn.disabled = false;
      btn.textContent = 'Test & Save';
      const statusEl = $('#provConnStatus');
      if (statusEl) statusEl.textContent = 'error: ' + res.error;
    });

    function refreshModelSelect(ids, selected) {
      const sel = $('#provModelSelect');
      if (!sel || !ids.length) return;
      sel.innerHTML = ids.map((id) => `<option value="${esc(id)}" ${id === selected ? 'selected' : ''}>${esc(id)}</option>`).join('');
    }

    async function tryAutoModel(providerId, failedModel, errorText) {
      if (!/model|serves|available|not found|404|invalid/i.test(String(errorText || ''))) return { ok: false };
      let live = [];
      try { live = await window.PDLProviders.listModels(providerId); } catch { return { ok: false }; }
      if (!live.length) return { ok: false };
      refreshModelSelect(live, '');
      const candidates = window.PDLProviders.rankWorkingModels(live, failedModel, 3);
      for (const candidate of candidates) {
        const retry = await window.PDLProviders.testConnection(providerId, candidate);
        if (retry.ok) {
          window.PDLProviders.saveConfig(providerId, { customModel: candidate });
          refreshModelSelect(live, candidate);
          const custom = $('#provCustomModel');
          if (custom) custom.value = '';
          window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
          return { ok: true, model: candidate, latency: retry.latency };
        }
      }
      return { ok: false };
    }

    $('#provClearKey')?.addEventListener('click', async () => {
      await window.PDLProviders.setApiKey(providerId, '');
      window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
      toast(`${st.name} disconnected`);
      closeSheet();
    });

    // Auto-validate/fetch on paste or blur (debounced). Never logs keys.
    const keyInput = $('#provApiKey');
    const autoStatus = $('#provKeyAutoStatus');
    let autoTimer = null;
    let lastAutoKey = '';
    const setAutoStatus = (msg, ok) => {
      if (!autoStatus) return;
      autoStatus.textContent = msg || '';
      autoStatus.style.color = ok === true ? '#8fd7a6' : (ok === false ? '#ff9b9b' : '');
    };
    const runAutoValidate = async (reason) => {
      const keyVal = keyInput?.value?.trim() || '';
      if (!keyVal || keyVal === lastAutoKey) return;
      lastAutoKey = keyVal;
      const detected = window.PDLProviders.detectProviderFromKey?.(keyVal);
      let targetProvider = providerId;
      // Only auto-switch provider when the sheet is a generic/custom context and key clearly belongs elsewhere.
      if (detected && providerId === 'custom-openai' && detected !== 'custom-openai') {
        // keep custom-openai; detection is informational
      }
      if (providerId !== 'custom-openai' && detected && detected !== providerId) {
        // Don't silently switch fixed provider; just inform.
        setAutoStatus(`Key looks like ${detected}. Validating against ${st.name}…`, null);
      } else {
        setAutoStatus('Validating key and fetching models…', null);
      }
      const baseUrl = $('#provBaseUrl')?.value?.trim() || '';
      try {
        const res = await window.PDLProviders.autoValidateKey?.(targetProvider, keyVal, { baseUrl });
        if (!res) { setAutoStatus('Auto-validation unavailable.', false); return; }
        if (res.ok) {
          const count = Number(res.count || (res.models || []).length || 0);
          setAutoStatus(count > 0 ? `Valid · ${count} model${count === 1 ? '' : 's'} fetched` : 'Valid key.', true);
          if (Array.isArray(res.models) && res.models.length) {
            refreshModelSelect(res.models, res.models[0]);
            const custom = $('#provCustomModel');
            if (custom && !custom.value.trim()) custom.value = res.models[0];
          }
          const statusEl = $('#provConnStatus');
          if (statusEl) statusEl.textContent = 'connected';
          window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
        } else {
          setAutoStatus(res.error ? `Invalid or unreachable: ${res.error}` : 'Invalid key.', false);
        }
      } catch (err) {
        setAutoStatus(`Network/validation error: ${err?.message || err}`, false);
      }
    };
    const scheduleAuto = (reason) => {
      clearTimeout(autoTimer);
      autoTimer = setTimeout(() => { runAutoValidate(reason).catch(() => {}); }, 500);
    };
    keyInput?.addEventListener('paste', () => scheduleAuto('paste'));
    keyInput?.addEventListener('blur', () => scheduleAuto('blur'));
    keyInput?.addEventListener('change', () => scheduleAuto('change'));
  }

  /* ==================== 3. GITHUB STUDIO ==================== */

  async function openGitHubStudio(projectId = activeProjectId()) {
    const user = window.PDLGitHub.getCachedUser();
    const token = await window.PDLGitHub.getToken();

    openSheet('GitHub Studio', `
      <div class="studio-tabs" id="ghTabs">
        <button class="studio-tab is-active" data-gh="sync">Sync &amp; Push</button>
        <button class="studio-tab" data-gh="repos">Repos &amp; Clone</button>
        <button class="studio-tab" data-gh="collab">PRs &amp; Issues</button>
        <button class="studio-tab" data-gh="actions">Actions &amp; Auth</button>
      </div>
      <div id="ghBody"></div>
    `);

    const renderSync = async () => {
      const body = $('#ghBody');
      const pid = projectId;
      const projects = window.PDLVault.loadProjects();
      const project = projects.find((p) => p.id === pid);
      const gh = project?.github || null;
      const diffInfo = pid ? await window.PDLGitHub.computeLocalChanges(pid) : { linked: false, changes: [] };

      body.innerHTML = `
        ${projectPickerHtml(pid, 'ghProjPick')}
        ${gh ? `
          <div class="kv"><span>Repository</span><span>${esc(gh.owner)}/${esc(gh.repo)}</span></div>
          <div class="kv"><span>Branch</span><span>${esc(gh.branch)}</span></div>
          <div class="kv"><span>Changed files</span><span>${diffInfo.changes.length}</span></div>
          <div id="ghDiffPreview" style="margin:10px 0">
            ${diffInfo.changes.slice(0, 5).map((c) => `
              <div class="diff-card">
                <div class="diff-head"><span>${esc(c.status.toUpperCase())} · ${esc(c.path)}</span></div>
                ${window.PDLVault.renderDiffHtml(c.before, c.after, { maxLines: 40 })}
              </div>`).join('')}
          </div>
          <div class="field"><label for="ghCommitMsg">Commit Message</label><input id="ghCommitMsg" value="Update from Quantum Lab" /></div>
          <div class="btn-row">
            <button class="btn primary" id="ghPushBtn">Commit &amp; Push</button>
            <button class="btn ghost" id="ghPullBtn">Pull</button>
          </div>
          <div class="btn-row" style="margin-top:8px">
            <button class="btn ghost sm" id="ghNewBranchBtn">New Branch</button>
            <button class="btn ghost sm" id="ghCommitsBtn">History</button>
            <button class="btn ghost sm" id="ghAiReviewBtn">AI Analyze Repo</button>
          </div>
        ` : `
          <div class="sheet-note">This project is local-only. Link/push it to a GitHub repository below or clone an existing repository.</div>
          <div class="field" style="margin-top:10px"><label for="ghLinkOwner">GitHub Owner</label><input id="ghLinkOwner" value="${esc(user?.login || 'abidsheraniabro-design')}" /></div>
          <div class="field"><label for="ghLinkRepo">Repository Name</label><input id="ghLinkRepo" value="${esc((project?.name || 'pocket-app').toLowerCase().replace(/[^a-z0-9-]+/g, '-'))}" /></div>
          <div class="field"><label for="ghLinkBranch">Branch</label><input id="ghLinkBranch" value="main" /></div>
          <button class="btn primary full" id="ghInitPushBtn">Create Repo (if needed) &amp; Push</button>
        `}
      `;

      $('#ghProjPick')?.addEventListener('change', (e) => { projectId = e.target.value; renderSync(); });

      $('#ghInitPushBtn')?.addEventListener('click', async () => {
        if (!pid) return;
        const owner = $('#ghLinkOwner').value.trim();
        const repo = $('#ghLinkRepo').value.trim();
        const branch = $('#ghLinkBranch').value.trim() || 'main';
        const btn = $('#ghInitPushBtn');
        btn.disabled = true; btn.textContent = 'Pushing…';
        try {
          try { await window.PDLGitHub.ghRequest(`/repos/${owner}/${repo}`); }
          catch (err) { if (err.status === 404) await window.PDLGitHub.createRepo({ name: repo, description: project?.name || repo, isPrivate: false, autoInit: true }); else throw err; }
          await window.PDLGitHub.commitAndPushProject({ projectId: pid, owner, repo, branch, message: 'Initial push from Quantum Lab' });
          toast(`Pushed to ${owner}/${repo}`);
          renderSync();
        } catch (err) {
          toast(err.message || 'Push failed');
          btn.disabled = false; btn.textContent = 'Create Repo (if needed) & Push';
        }
      });

      $('#ghPushBtn')?.addEventListener('click', async () => {
        const btn = $('#ghPushBtn');
        btn.disabled = true; btn.textContent = 'Pushing…';
        try {
          await window.PDLGitHub.commitAndPushProject({
            projectId: pid, owner: gh.owner, repo: gh.repo, branch: gh.branch,
            message: $('#ghCommitMsg').value.trim() || 'Update from Quantum Lab'
          });
          toast('Committed & pushed');
          renderSync();
        } catch (err) {
          toast(err.message || 'Push failed');
          btn.disabled = false; btn.textContent = 'Commit & Push';
        }
      });

      $('#ghPullBtn')?.addEventListener('click', async () => {
        const btn = $('#ghPullBtn');
        btn.disabled = true; btn.textContent = 'Pulling…';
        try {
          const res = await window.PDLGitHub.pullFromGitHub(pid);
          if (res.conflicts.length) {
            body.innerHTML = `<h3>Merge Conflicts (${res.conflicts.length})</h3>` +
              res.conflicts.map((c, idx) => `
                <div class="diff-card">
                  <div class="diff-head"><span>${esc(c.path)}</span></div>
                  ${window.PDLVault.renderDiffHtml(c.local, c.remote, { maxLines: 50 })}
                  <div class="btn-row" style="padding:8px">
                    <button class="btn ghost sm" data-resolve-local="${idx}">Keep Local</button>
                    <button class="btn primary sm" data-resolve-remote="${idx}">Use Remote</button>
                  </div>
                </div>`).join('');
            res.conflicts.forEach((c, idx) => {
              $(`[data-resolve-local="${idx}"]`)?.addEventListener('click', () => { toast(`Kept local ${c.path}`); renderSync(); });
              $(`[data-resolve-remote="${idx}"]`)?.addEventListener('click', async () => {
                await window.PDLVault.writeProjectFile(pid, c.path, c.remote, { source: 'github:conflict' });
                toast(`Applied remote ${c.path}`);
                renderSync();
              });
            });
          } else {
            toast(`Pulled ${res.updated} file(s)`);
            renderSync();
          }
        } catch (err) {
          toast(err.message || 'Pull failed');
          btn.disabled = false; btn.textContent = 'Pull';
        }
      });

      $('#ghNewBranchBtn')?.addEventListener('click', async () => {
        const name = prompt('New branch name:');
        if (!name) return;
        try {
          await window.PDLGitHub.createBranch(gh.owner, gh.repo, name.trim(), gh.branch);
          const list = window.PDLVault.loadProjects();
          const prj = list.find((p) => p.id === pid);
          if (prj?.github) { prj.github.branch = name.trim(); window.PDLVault.saveProjects(list); }
          toast(`Switched to branch ${name.trim()}`);
          renderSync();
        } catch (err) { toast(err.message); }
      });

      $('#ghCommitsBtn')?.addEventListener('click', async () => {
        try {
          const commits = await window.PDLGitHub.listCommits(gh.owner, gh.repo, gh.branch);
          body.innerHTML = `<h3>Recent Commits (${esc(gh.branch)})</h3><div class="stack" style="margin-top:8px">` +
            commits.slice(0, 12).map((c) => `
              <div class="card small">
                <strong>${esc(c.commit.message.split('\n')[0])}</strong>
                <p class="fine">${esc(c.sha.slice(0, 7))} · ${esc(c.commit.author.name)} · ${new Date(c.commit.author.date).toLocaleDateString()}</p>
              </div>`).join('') + `</div><button class="btn ghost full" id="ghBackSync">Back</button>`;
          $('#ghBackSync').addEventListener('click', renderSync);
        } catch (err) { toast(err.message); }
      });

      $('#ghAiReviewBtn')?.addEventListener('click', async () => {
        closeSheet();
        window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: 'ai', projectId: pid } }));
        try {
          await window.PDLAgents.runTurn({
            projectId: pid,
            mode: 'all',
            userText: `Analyze repository ${gh.owner}/${gh.repo} (branch ${gh.branch}): explain structure, detect bugs/security issues, and suggest improvements.`
          });
        } catch (err) { toast(err.message); }
      });
    };

    const renderRepos = async () => {
      const body = $('#ghBody');
      body.innerHTML = `
        <div class="search-wrap"><input id="ghRepoQuery" placeholder="Search GitHub repos…" /></div>
        <button class="btn ghost sm full" id="ghSearchBtn" style="margin-bottom:10px">Search Public GitHub</button>
        <div id="ghRepoList" class="stack"><p class="muted">Loading your repositories…</p></div>`;
      const showRepos = (repos) => {
        $('#ghRepoList').innerHTML = repos.slice(0, 20).map((r) => `
          <div class="card small" style="display:flex;align-items:center;justify-content:space-between;gap:10px">
            <div style="min-width:0">
              <strong>${esc(r.full_name)}</strong>
              <p class="fine" style="margin-top:2px">${r.private ? 'private' : 'public'} · ★ ${r.stargazers_count || 0}</p>
            </div>
            <button class="btn primary sm" data-clone-repo="${esc(r.full_name)}" data-clone-branch="${esc(r.default_branch || 'main')}">Clone</button>
          </div>`).join('') || '<p class="muted">No repositories found.</p>';
        $$('[data-clone-repo]').forEach((b) => {
          b.addEventListener('click', async () => {
            b.disabled = true; b.textContent = '…';
            const [o, rp] = b.dataset.cloneRepo.split('/');
            try {
              const prj = await window.PDLGitHub.cloneRepoIntoProject(o, rp, b.dataset.cloneBranch);
              closeSheet();
              toast(`Cloned ${b.dataset.cloneRepo}`);
              setTimeout(() => window.PDLWorkspace?.open(prj.id), 150);
            } catch (err) { toast(err.message); b.disabled = false; b.textContent = 'Clone'; }
          });
        });
      };
      $('#ghSearchBtn').addEventListener('click', async () => {
        const q = $('#ghRepoQuery').value.trim();
        if (!q) return;
        const res = await window.PDLGitHub.searchRepos(q);
        showRepos(res.items || []);
      });
      try {
        if (token) {
          const mine = await window.PDLGitHub.listRepos();
          showRepos(mine);
        } else {
          $('#ghRepoList').innerHTML = '<p class="muted">Connect your GitHub token in the Auth tab to browse your repositories, or search public repos above.</p>';
        }
      } catch (err) { $('#ghRepoList').innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
    };

    const renderCollab = async () => {
      const body = $('#ghBody');
      const project = window.PDLVault.loadProjects().find((p) => p.id === projectId);
      const owner = project?.github?.owner || user?.login || 'abidsheraniabro-design';
      const repo = project?.github?.repo || 'quantum-lab';
      body.innerHTML = `<p class="muted">Loading PRs & Issues for ${esc(owner)}/${esc(repo)}…</p>`;
      try {
        const [pulls, issues] = await Promise.all([
          window.PDLGitHub.listPulls(owner, repo),
          window.PDLGitHub.listIssues(owner, repo)
        ]);
        body.innerHTML = `
          <div class="kv"><span>Repository</span><span>${esc(owner)}/${esc(repo)}</span></div>
          <h3 style="margin:10px 0 6px">Open Pull Requests (${pulls.length})</h3>
          <div class="stack">${pulls.slice(0, 8).map((p) => `<div class="card small"><strong>#${p.number} ${esc(p.title)}</strong><p class="fine">${esc(p.head.ref)} → ${esc(p.base.ref)} · ${esc(p.user.login)}</p></div>`).join('') || '<p class="fine">No open PRs</p>'}</div>
          <h3 style="margin:12px 0 6px">Open Issues (${issues.length})</h3>
          <div class="stack">${issues.slice(0, 8).map((i) => `<div class="card small"><strong>#${i.number} ${esc(i.title)}</strong><p class="fine">by ${esc(i.user.login)}</p></div>`).join('') || '<p class="fine">No open issues</p>'}</div>
          <div class="hr"></div>
          <div class="field"><label for="ghIssueTitle">New Issue Title</label><input id="ghIssueTitle" placeholder="Bug or feature title" /></div>
          <button class="btn primary full" id="ghCreateIssueBtn">Create Issue</button>
        `;
        $('#ghCreateIssueBtn').addEventListener('click', async () => {
          const title = $('#ghIssueTitle').value.trim();
          if (!title) return;
          try {
            await window.PDLGitHub.createIssue({ owner, repo, title });
            toast('Issue created');
            renderCollab();
          } catch (err) { toast(err.message); }
        });
      } catch (err) { body.innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
    };

    const renderAuthActions = async () => {
      const body = $('#ghBody');
      const curUser = window.PDLGitHub.getCachedUser();
      const hasTok = !!(await window.PDLGitHub.getToken());
      body.innerHTML = `
        <div class="kv"><span>Account</span><span>${curUser ? `@${esc(curUser.login)}` : 'Not connected'}</span></div>
        <div class="kv"><span>Token storage</span><span>${esc(window.PDLVault.vaultBackendLabel())}</span></div>
        <div class="field" style="margin-top:10px">
          <label for="ghPatInput">GitHub Personal Access Token (repo + workflow + read:user)</label>
          <input id="ghPatInput" type="password" placeholder="ghp_… or github_pat_…" autocomplete="off" />
          <p class="hint">Never enter your GitHub password. Tokens are encrypted on-device.</p>
        </div>
        <div class="btn-row">
          <button class="btn primary" id="ghSavePatBtn">Connect Token</button>
          ${hasTok ? '<button class="btn ghost" id="ghSignOutBtn">Sign Out</button>' : ''}
        </div>
        <button type="button" class="btn primary full" id="ghBrowserAuthBtn" style="margin-top:10px">Sign in with GitHub Browser (Auto-Auth)</button>
        <div class="hr"></div>
        <p class="fine">Or generate a token directly in GitHub Settings → Developer settings → Personal access tokens.</p>
        <a class="btn ghost full" href="https://github.com/settings/tokens/new?scopes=repo,workflow,read:user&description=Quantum+Lab" target="_blank" rel="noopener">Create GitHub Token</a>
      `;
      $('#ghBrowserAuthBtn')?.addEventListener('click', () => window.QLHarnesses?.startGitHubBrowserAuth?.());
      $('#ghSavePatBtn').addEventListener('click', async () => {
        const tok = $('#ghPatInput').value.trim();
        if (!tok) return;
        const btn = $('#ghSavePatBtn');
        btn.disabled = true; btn.textContent = 'Verifying…';
        try {
          const u = await window.PDLGitHub.setToken(tok);
          toast(`Connected as @${u.login}`);
          window.dispatchEvent(new CustomEvent('pdl:refresh-profile'));
          renderAuthActions();
        } catch (err) {
          toast(err.message || 'Invalid token');
          btn.disabled = false; btn.textContent = 'Connect Token';
        }
      });
      $('#ghSignOutBtn')?.addEventListener('click', async () => {
        await window.PDLGitHub.disconnect();
        window.dispatchEvent(new CustomEvent('pdl:refresh-profile'));
        toast('GitHub disconnected');
        renderAuthActions();
      });
    };

    $('#ghTabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-gh]');
      if (!btn) return;
      $$('#ghTabs .studio-tab').forEach((t) => t.classList.toggle('is-active', t === btn));
      if (btn.dataset.gh === 'sync') renderSync();
      else if (btn.dataset.gh === 'repos') renderRepos();
      else if (btn.dataset.gh === 'collab') renderCollab();
      else renderAuthActions();
    });

    renderSync();
  }

  /* ==================== 4. PROJECT DOCTOR STUDIO ==================== */

  async function openDoctorStudio(projectId = activeProjectId()) {
    openSheet('AI Project Doctor', `<div id="docWrap">${projectPickerHtml(projectId, 'docProjPick')}<div id="docResult"><p class="muted">Scanning…</p></div></div>`);

    const runScan = async () => {
      if (!projectId) { $('#docResult').innerHTML = '<p class="muted">No project selected.</p>'; return; }
      const scan = await window.PDLDoctor.scanProject(projectId);
      $('#docResult').innerHTML = `
        <div class="kv"><span>Health Score</span><span style="color:${scan.score >= 85 ? 'var(--accent)' : scan.score >= 60 ? 'var(--amber)' : 'var(--danger)'}">${scan.score}/100</span></div>
        <div class="kv"><span>Files Scanned</span><span>${scan.filesCount}</span></div>
        <div class="kv"><span>Findings</span><span>${scan.issues.length}</span></div>
        <div class="btn-row" style="margin:10px 0">
          <button class="btn primary sm" id="docRecheck">Recheck</button>
          <button class="btn ghost sm" id="docAiFixAll">AI Fix All</button>
          <button class="btn ghost sm" id="docGenTests">Generate Tests</button>
        </div>
        <div class="stack">
          ${scan.issues.map((i, idx) => `
            <div class="card small">
              <div style="display:flex;justify-content:space-between;gap:8px">
                <strong style="color:${i.severity === 'error' ? '#ff9b9b' : i.severity === 'warn' ? 'var(--amber)' : 'var(--blue)'}">[${esc(i.severity.toUpperCase())}] ${esc(i.path)}:${i.line}</strong>
                <span class="badge">${esc(i.category)}</span>
              </div>
              <p class="fine" style="color:var(--text);margin-top:4px">${esc(i.message)}</p>
              ${i.fixHint ? `<p class="fine">${esc(i.fixHint)}</p>` : ''}
              <button class="btn ghost sm" style="margin-top:8px" data-doc-fix="${idx}">Explain &amp; Suggest Fix</button>
            </div>`).join('') || '<div class="sheet-note">No syntax, asset, or security issues found by the static scanner.</div>'}
        </div>
      `;
      $('#docRecheck')?.addEventListener('click', runScan);
      $('#docAiFixAll')?.addEventListener('click', async () => {
        closeSheet();
        window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: 'ai', projectId } }));
        try { await window.PDLDoctor.aiDiagnoseAndFix(projectId, null); } catch (e) { toast(e.message); }
      });
      $('#docGenTests')?.addEventListener('click', async () => {
        closeSheet();
        window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: 'ai', projectId } }));
        try {
          await window.PDLAgents.runTurn({
            projectId,
            mode: 'review',
            userText: 'Generate comprehensive runnable unit tests in tests/app.test.js using test(name, fn) and assert(cond, msg).'
          });
        } catch (e) { toast(e.message); }
      });
      $$('[data-doc-fix]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const iss = scan.issues[Number(btn.dataset.docFix)];
          closeSheet();
          window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: 'ai', projectId } }));
          try { await window.PDLDoctor.aiDiagnoseAndFix(projectId, iss); } catch (e) { toast(e.message); }
        });
      });
    };

    $('#docProjPick')?.addEventListener('change', (e) => { projectId = e.target.value; runScan(); });
    runScan();
  }

  /* ==================== 5. SANDBOXED TERMINAL ==================== */

  function openTerminalStudio(projectId = activeProjectId()) {
    openSheet('Terminal (Sandboxed)', `
      ${projectPickerHtml(projectId, 'termProjPick')}
      <div class="term-chips">
        <button class="chip" data-tcmd="help">help</button>
        <button class="chip" data-tcmd="ls">ls</button>
        <button class="chip" data-tcmd="doctor">doctor</button>
        <button class="chip" data-tcmd="test">test</button>
        <button class="chip" data-tcmd="git status">git status</button>
      </div>
      <div class="term-out" id="termOut"><div class="term-line info">Quantum Lab sandbox ready. Type "help" for commands.</div></div>
      <form id="termForm" class="composer" style="border-top:0;padding-top:8px">
        <input id="termInput" placeholder="ls, node app.js, test, doctor, help…" autocomplete="off" spellcheck="false" style="flex:1;height:40px;padding:0 12px;border-radius:10px;background:rgba(255,255,255,.04);border:1px solid var(--line);font-family:var(--mono);font-size:12px" />
        <button class="send-btn" type="submit" aria-label="Run">▶</button>
      </form>
    `);

    const outEl = $('#termOut');
    const appendLine = (text, cls = 'out') => {
      const div = document.createElement('div');
      div.className = 'term-line ' + cls;
      div.textContent = text;
      outEl.appendChild(div);
      outEl.scrollTop = outEl.scrollHeight;
    };

    const run = async (cmd) => {
      const clean = cmd.trim();
      if (!clean) return;
      if (clean === 'clear') { outEl.innerHTML = ''; return; }
      appendLine('$ ' + clean, 'cmd');
      try {
        const lines = await window.PDLDoctor.execCommand(projectId, clean);
        lines.forEach((l) => appendLine(l.text, l.level));
      } catch (err) {
        appendLine(err.message || 'Error', 'error');
      }
    };

    $('#termProjPick')?.addEventListener('change', (e) => { projectId = e.target.value; });
    $$('[data-tcmd]').forEach((b) => b.addEventListener('click', () => run(b.dataset.tcmd)));
    $('#termForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = $('#termInput');
      const cmd = inp.value;
      inp.value = '';
      run(cmd);
    });
  }

  /* ==================== 6. APK BUILDER STUDIO ==================== */

  function openApkStudio(projectId = activeProjectId()) {
    const user = window.PDLGitHub.getCachedUser();
    const list = window.PDLVault.loadProjects();
    const proj = list.find((p) => p.id === projectId);
    const defaultPkg = window.PDLApkBuilder.sanitizePackageId('', proj?.name || 'myapp');
    const defaultRepo = (proj?.github?.repo) || ((proj?.name || 'my-pocket-app').toLowerCase().replace(/[^a-z0-9-]+/g, '-') + '-apk');
    const history = window.PDLApkBuilder.getHistory();

    openSheet('Android APK Builder', `
      <p class="lede">Compile real signed/debug Android APKs using Gradle 8.7 + Android SDK 34 on GitHub Actions ($0 free on public repos) or export a complete Gradle project ZIP.</p>
      ${projectPickerHtml(projectId, 'apkProjPick')}
      <div class="field"><label for="apkAppName">App Name</label><input id="apkAppName" value="${esc(proj?.name || 'My Pocket App')}" /></div>
      <div class="field"><label for="apkPkgId">Package Name (applicationId)</label><input id="apkPkgId" value="${esc(defaultPkg)}" /></div>
      <div class="btn-row">
        <div class="field" style="flex:1"><label for="apkVerName">Version</label><input id="apkVerName" value="1.0.0" /></div>
        <div class="field" style="flex:1"><label for="apkVerCode">Code</label><input id="apkVerCode" type="number" value="1" min="1" /></div>
      </div>
      <div class="btn-row">
        <div class="field" style="flex:1">
          <label for="apkFormat">Output</label>
          <select id="apkFormat">
            <option value="debug+release">Debug + Release APK</option>
            <option value="debug">Debug APK only</option>
            <option value="all">APK + App Bundle (AAB)</option>
          </select>
        </div>
        <div class="field" style="flex:1">
          <label for="apkOrient">Orientation</label>
          <select id="apkOrient">
            <option value="unspecified">Auto</option>
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>
        </div>
      </div>
      <div class="field"><label for="apkRepo">Target GitHub Repo (owner/repo)</label><input id="apkRepo" value="${esc((proj?.github?.owner || user?.login || 'abidsheraniabro-design') + '/' + defaultRepo)}" /></div>
      <div class="btn-row">
        <button class="btn primary" id="apkCloudBuildBtn">Build APK on GitHub</button>
        <button class="btn ghost" id="apkExportZipBtn">Export Gradle ZIP</button>
      </div>
      <div id="apkBuildStatus" style="margin-top:10px"></div>
      ${history.length ? `<div class="hr"></div><h3>Build History</h3><div class="stack" style="margin-top:8px">${history.slice(0, 5).map((h) => `
        <div class="card small">
          <strong>${esc(h.appName)} v${esc(h.versionName)}</strong>
          <p class="fine">${esc(h.packageId)} · ${new Date(h.at).toLocaleString()}</p>
          <div class="btn-row" style="margin-top:6px">
            <a class="btn ghost sm" href="${esc(h.actionsUrl)}" target="_blank" rel="noopener">Actions Log</a>
            <a class="btn primary sm" href="${esc(h.releaseUrl)}" target="_blank" rel="noopener">Download APK</a>
          </div>
        </div>`).join('')}</div>` : ''}
    `);

    const readConfig = () => ({
      appName: $('#apkAppName').value.trim() || 'My Pocket App',
      applicationId: $('#apkPkgId').value.trim(),
      versionName: $('#apkVerName').value.trim() || '1.0.0',
      versionCode: $('#apkVerCode').value || '1',
      buildFormat: $('#apkFormat').value,
      orientation: $('#apkOrient').value
    });

    $('#apkProjPick')?.addEventListener('change', (e) => { openApkStudio(e.target.value); });

    $('#apkExportZipBtn').addEventListener('click', async () => {
      if (!projectId) { toast('Create a project first'); return; }
      try {
        const size = await window.PDLApkBuilder.exportGradleZip(projectId, readConfig());
        toast(`Exported Gradle ZIP (${Math.round(size / 1024)} KB)`);
      } catch (err) { toast(err.message); }
    });

    $('#apkCloudBuildBtn').addEventListener('click', async () => {
      if (!projectId) { toast('Create a project first'); return; }
      const rawRepo = $('#apkRepo').value.trim();
      const [owner, repo] = rawRepo.split('/').filter(Boolean);
      if (!owner || !repo) { toast('Enter owner/repo'); return; }
      const btn = $('#apkCloudBuildBtn');
      btn.disabled = true; btn.textContent = 'Pushing Gradle project…';
      try {
        const out = await window.PDLApkBuilder.buildOnGitHubActions({ projectId, owner, repo, config: readConfig() });
        $('#apkBuildStatus').innerHTML = `
          <div class="sheet-note">
            Real Gradle build triggered on <strong>${esc(owner)}/${esc(repo)}</strong>!
            <div class="btn-row" style="margin-top:8px">
              <a class="btn ghost sm" href="${esc(out.actionsUrl)}" target="_blank" rel="noopener">Watch Gradle Logs</a>
              <a class="btn primary sm" href="${esc(out.releaseUrl)}" target="_blank" rel="noopener">Open APK Release</a>
            </div>
          </div>`;
        toast('APK build workflow started');
      } catch (err) {
        toast(err.message || 'Build failed');
      } finally {
        btn.disabled = false; btn.textContent = 'Build APK on GitHub';
      }
    });
  }

  /* ==================== 7. API STUDIO ==================== */

  function openApiStudio() {
    const history = window.PDLDevTools.getApiHistory();
    openSheet('API Studio', `
      <div class="btn-row" style="margin-bottom:10px">
        <select id="apiMethod" style="width:105px;flex:none;height:44px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line);padding:0 10px">
          <option>GET</option><option>POST</option><option>PUT</option><option>PATCH</option><option>DELETE</option>
        </select>
        <input id="apiUrl" placeholder="https://api.github.com/zen" value="https://api.github.com/repos/abidsheraniabro-design/quantum-lab" style="flex:1;height:44px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line);padding:0 12px" />
      </div>
      <div class="field"><label for="apiHeaders">Headers (JSON)</label><input id="apiHeaders" value='{"Accept":"application/json"}' /></div>
      <div class="field"><label for="apiBody">Body (for POST/PUT/PATCH)</label><textarea id="apiBody" rows="3" placeholder='{"key":"value"}' style="width:100%;padding:10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line);font-family:var(--mono);font-size:12px"></textarea></div>
      <button class="btn primary full" id="apiSendBtn">Send Request</button>
      <div id="apiRespBox" style="margin-top:12px"></div>
      ${history.length ? `<div class="hr"></div><h3>Recent Requests</h3><div class="stack" style="margin-top:6px">${history.slice(0, 5).map((h) => `<button class="card small" style="text-align:left" data-api-replay="${esc(h.url)}" data-api-method="${esc(h.method)}"><strong>${esc(h.method)} · ${h.status} (${h.durationMs}ms)</strong><p class="fine">${esc(h.url)}</p></button>`).join('')}</div>` : ''}
    `);

    $('#apiSendBtn').addEventListener('click', async () => {
      const btn = $('#apiSendBtn');
      btn.disabled = true; btn.textContent = 'Sending…';
      try {
        let headers = {};
        const rawHdr = $('#apiHeaders').value.trim();
        if (rawHdr) headers = JSON.parse(rawHdr);
        const res = await window.PDLDevTools.sendApiRequest({
          method: $('#apiMethod').value,
          url: $('#apiUrl').value.trim(),
          headers,
          body: $('#apiBody').value
        });
        $('#apiRespBox').innerHTML = `
          <div class="kv"><span>Status</span><span style="color:${res.ok ? 'var(--accent)' : 'var(--danger)'}">${res.status} · ${res.durationMs}ms</span></div>
          <pre class="mono" style="margin-top:8px;white-space:pre-wrap;font-size:11px;background:rgba(255,255,255,.04);padding:10px;border-radius:10px;max-height:220px;overflow:auto">${esc(res.body.slice(0, 12000))}</pre>`;
      } catch (err) {
        $('#apiRespBox').innerHTML = `<div class="sheet-note" style="color:#ff9b9b">${esc(err.message)}</div>`;
      } finally {
        btn.disabled = false; btn.textContent = 'Send Request';
      }
    });

    $$('[data-api-replay]').forEach((b) => {
      b.addEventListener('click', () => {
        $('#apiMethod').value = b.dataset.apiMethod;
        $('#apiUrl').value = b.dataset.apiReplay;
      });
    });
  }

  /* ==================== 8. DATABASE STUDIO ==================== */

  function openDatabaseStudio() {
    const renderTablesSummary = () => {
      const tables = window.PDLDevTools.loadTables();
      return Object.entries(tables).map(([name, t]) =>
        `<div class="kv"><span>${esc(name)}</span><span>${esc(t.columns.join(', '))} (${t.rows.length} rows)</span></div>`
      ).join('') || '<p class="fine">No tables yet.</p>';
    };

    openSheet('Database Studio', `
      <div class="studio-tabs" id="dbTabs">
        <button class="studio-tab is-active" data-db="sql">Local SQL</button>
        <button class="studio-tab" data-db="supabase">Supabase REST</button>
      </div>
      <div id="dbSqlPane">
        <div class="term-chips">
          <button class="chip" data-sql="SHOW TABLES;">SHOW TABLES</button>
          <button class="chip" data-sql="SELECT * FROM projects_meta;">SELECT *</button>
          <button class="chip" data-sql="CREATE TABLE notes (id, title, done); INSERT INTO notes VALUES (1, 'Ship APK', true); SELECT * FROM notes;">Demo Table</button>
        </div>
        <div class="field"><label for="dbSqlInput">SQL Query</label><textarea id="dbSqlInput" rows="3" style="width:100%;padding:10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line);font-family:var(--mono);font-size:12px">SELECT * FROM projects_meta;</textarea></div>
        <button class="btn primary full" id="dbRunSql">Execute SQL</button>
        <div id="dbOut" style="margin-top:10px"></div>
        <div class="hr"></div>
        <h3>Schema</h3>
        <div id="dbSchema">${renderTablesSummary()}</div>
      </div>
      <div id="dbSupaPane" hidden>
        <div class="field"><label for="supaUrl">Supabase Project URL</label><input id="supaUrl" placeholder="https://xyz.supabase.co" /></div>
        <div class="field"><label for="supaKey">Anon / Service Key</label><input id="supaKey" type="password" placeholder="eyJ…" /></div>
        <div class="field"><label for="supaTable">Table Name</label><input id="supaTable" placeholder="users" /></div>
        <button class="btn primary full" id="supaQueryBtn">Fetch Rows</button>
        <div id="supaOut" style="margin-top:10px"></div>
      </div>
    `);

    $('#dbTabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-db]');
      if (!b) return;
      $$('#dbTabs .studio-tab').forEach((t) => t.classList.toggle('is-active', t === b));
      $('#dbSqlPane').hidden = b.dataset.db !== 'sql';
      $('#dbSupaPane').hidden = b.dataset.db !== 'supabase';
    });

    $$('[data-sql]').forEach((b) => b.addEventListener('click', () => { $('#dbSqlInput').value = b.dataset.sql; }));

    $('#dbRunSql').addEventListener('click', () => {
      try {
        const res = window.PDLDevTools.runSql($('#dbSqlInput').value);
        let html = `<p class="fine" style="color:var(--accent)">${esc(res.message)}</p>`;
        if (res.columns.length && res.rows.length) {
          html += `<div style="overflow:auto;margin-top:6px"><table class="db-table"><thead><tr>${res.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${res.rows.map((r) => `<tr>${res.columns.map((c) => `<td>${esc(r[c] == null ? 'NULL' : String(r[c]))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
        }
        $('#dbOut').innerHTML = html;
        $('#dbSchema').innerHTML = renderTablesSummary();
      } catch (err) {
        $('#dbOut').innerHTML = `<div class="sheet-note" style="color:#ff9b9b">${esc(err.message)}</div>`;
      }
    });

    $('#supaQueryBtn').addEventListener('click', async () => {
      try {
        const rows = await window.PDLDevTools.querySupabase({
          url: $('#supaUrl').value.trim(),
          key: $('#supaKey').value.trim(),
          table: $('#supaTable').value.trim()
        });
        $('#supaOut').innerHTML = `<pre class="mono" style="white-space:pre-wrap;font-size:11px;background:rgba(255,255,255,.04);padding:10px;border-radius:10px;max-height:200px;overflow:auto">${esc(JSON.stringify(rows, null, 2))}</pre>`;
      } catch (err) {
        $('#supaOut').innerHTML = `<div class="sheet-note" style="color:#ff9b9b">${esc(err.message)}</div>`;
      }
    });
  }

  /* ==================== 9. DEPLOYMENT STUDIO ==================== */

  function openDeployStudio(projectId = activeProjectId()) {
    const user = window.PDLGitHub.getCachedUser();
    const list = window.PDLVault.loadProjects();
    const proj = list.find((p) => p.id === projectId);
    const history = window.PDLDevTools.getDeployHistory();

    openSheet('Website Deployment Studio', `
      ${projectPickerHtml(projectId, 'depProjPick')}
      <div class="studio-tabs" id="depTabs">
        <button class="studio-tab is-active" data-dep="ghp">GitHub Pages</button>
        <button class="studio-tab" data-dep="netlify">Netlify</button>
        <button class="studio-tab" data-dep="vercel">Vercel</button>
        <button class="studio-tab" data-dep="env">Env Vars</button>
      </div>
      <div id="depBody"></div>
      ${history.length ? `<div class="hr"></div><h3>Deployments</h3><div class="stack" style="margin-top:6px">${history.slice(0, 4).map((d) => `<a class="card small" href="${esc(d.url)}" target="_blank" rel="noopener"><strong>${esc(d.target)} · ${esc(d.status)}</strong><p class="fine">${esc(d.url)}</p></a>`).join('')}</div>` : ''}
    `);

    const renderPane = (tab) => {
      const body = $('#depBody');
      if (tab === 'ghp') {
        const defaultRepo = proj?.github?.repo || (proj?.name || 'my-site').toLowerCase().replace(/[^a-z0-9-]+/g, '-');
        body.innerHTML = `
          <div class="field"><label for="depGhOwner">Owner</label><input id="depGhOwner" value="${esc(proj?.github?.owner || user?.login || 'abidsheraniabro-design')}" /></div>
          <div class="field"><label for="depGhRepo">Repository</label><input id="depGhRepo" value="${esc(defaultRepo)}" /></div>
          <button class="btn primary full" id="depGhBtn">Deploy to GitHub Pages ($0)</button>
          <div id="depResult" style="margin-top:10px"></div>`;
        $('#depGhBtn').addEventListener('click', async () => {
          if (!projectId) { toast('Create a project first'); return; }
          const btn = $('#depGhBtn'); btn.disabled = true; btn.textContent = 'Deploying…';
          try {
            const out = await window.PDLDevTools.deployToGitHubPages({ projectId, owner: $('#depGhOwner').value.trim(), repo: $('#depGhRepo').value.trim() });
            $('#depResult').innerHTML = `<a class="btn ghost full" href="${esc(out.url)}" target="_blank" rel="noopener">Open Live Site: ${esc(out.url)}</a>`;
            toast('Deployed to GitHub Pages');
          } catch (err) { toast(err.message); }
          finally { btn.disabled = false; btn.textContent = 'Deploy to GitHub Pages ($0)'; }
        });
      } else if (tab === 'netlify') {
        body.innerHTML = `
          <div class="field"><label for="depNetSite">Existing Site ID (optional)</label><input id="depNetSite" placeholder="Leave blank to create a new Netlify site" /></div>
          <button class="btn primary full" id="depNetBtn">Deploy to Netlify</button>
          <div id="depResult" style="margin-top:10px"></div>`;
        $('#depNetBtn').addEventListener('click', async () => {
          if (!projectId) return;
          const btn = $('#depNetBtn'); btn.disabled = true; btn.textContent = 'Deploying…';
          try {
            const out = await window.PDLDevTools.deployToNetlify({ projectId, siteId: $('#depNetSite').value.trim() });
            $('#depResult').innerHTML = `<a class="btn ghost full" href="${esc(out.url)}" target="_blank" rel="noopener">Live: ${esc(out.url)}</a>`;
            toast('Deployed to Netlify');
          } catch (err) { toast(err.message); }
          finally { btn.disabled = false; btn.textContent = 'Deploy to Netlify'; }
        });
      } else if (tab === 'vercel') {
        body.innerHTML = `
          <div class="field"><label for="depVerName">Vercel Project Name</label><input id="depVerName" value="${esc((proj?.name || 'pocket-site').toLowerCase().replace(/[^a-z0-9-]+/g, '-'))}" /></div>
          <button class="btn primary full" id="depVerBtn">Deploy to Vercel</button>
          <div id="depResult" style="margin-top:10px"></div>`;
        $('#depVerBtn').addEventListener('click', async () => {
          if (!projectId) return;
          const btn = $('#depVerBtn'); btn.disabled = true; btn.textContent = 'Deploying…';
          try {
            const out = await window.PDLDevTools.deployToVercel({ projectId, projectName: $('#depVerName').value.trim() });
            $('#depResult').innerHTML = `<a class="btn ghost full" href="${esc(out.url)}" target="_blank" rel="noopener">Live: ${esc(out.url)}</a>`;
            toast('Deployed to Vercel');
          } catch (err) { toast(err.message); }
          finally { btn.disabled = false; btn.textContent = 'Deploy to Vercel'; }
        });
      } else {
        const vars = projectId ? window.PDLDevTools.getEnvVars(projectId) : {};
        body.innerHTML = `
          <p class="fine" style="margin-bottom:8px">Project environment variables (stored locally, never bundled into public repos automatically):</p>
          <div class="stack">${Object.entries(vars).map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('') || '<p class="fine">No env vars set</p>'}</div>
          <div class="btn-row" style="margin-top:10px">
            <input id="envK" placeholder="KEY" style="height:40px;padding:0 10px;border-radius:10px;background:rgba(255,255,255,.04);border:1px solid var(--line);flex:1" />
            <input id="envV" placeholder="VALUE" style="height:40px;padding:0 10px;border-radius:10px;background:rgba(255,255,255,.04);border:1px solid var(--line);flex:1" />
          </div>
          <button class="btn primary full" id="envAddBtn" style="margin-top:8px">Save Variable</button>`;
        $('#envAddBtn').addEventListener('click', () => {
          if (!projectId) return;
          const k = $('#envK').value.trim();
          const v = $('#envV').value;
          if (!k) return;
          vars[k] = v;
          window.PDLDevTools.saveEnvVars(projectId, vars);
          toast(`Saved ${k}`);
          renderPane('env');
        });
      }
    };

    $('#depProjPick')?.addEventListener('change', (e) => { projectId = e.target.value; });
    $('#depTabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-dep]');
      if (!b) return;
      $$('#depTabs .studio-tab').forEach((t) => t.classList.toggle('is-active', t === b));
      renderPane(b.dataset.dep);
    });
    renderPane('ghp');
  }

  /* ==================== 10. MARKETPLACE STUDIO ==================== */

  function openMarketplaceStudio(initialTab = 'plugins') {
    openSheet('Extensions Marketplace', `
      <div class="studio-tabs" id="mktTabs">
        <button class="studio-tab ${initialTab === 'plugins' ? 'is-active' : ''}" data-mkt="plugins">Plugins</button>
        <button class="studio-tab ${initialTab === 'connectors' ? 'is-active' : ''}" data-mkt="connectors">Connectors</button>
        <button class="studio-tab ${initialTab === 'skills' ? 'is-active' : ''}" data-mkt="skills">AI Skills</button>
        <button class="studio-tab" data-mkt="publish">Publish</button>
      </div>
      <div id="mktBody"></div>
    `);

    const renderMkt = async (tab) => {
      const body = $('#mktBody');
      const st = window.PDLMarketplace.loadState();

      if (tab === 'plugins') {
        const plugins = window.PDLMarketplace.getAllPlugins();
        body.innerHTML = `<div class="stack">${plugins.map((p) => {
          const rec = st.plugins[p.id];
          const installed = !!(rec && rec.installed);
          const enabled = !!(rec && rec.enabled);
          return `
            <div class="card small">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                <strong>${esc(p.name)} <small class="muted">v${esc(p.version)}</small></strong>
                <span class="badge">${esc(p.tier)}</span>
              </div>
              <p class="fine">${esc(p.description)}</p>
              <p class="fine">Permissions: ${esc((p.permissions || []).join(', '))}</p>
              <div class="btn-row" style="margin-top:8px">
                ${installed ? `
                  <button class="btn primary sm" data-run-plug="${esc(p.id)}">Run on Project</button>
                  <button class="btn ghost sm" data-tog-plug="${esc(p.id)}">${enabled ? 'Disable' : 'Enable'}</button>
                  <button class="btn ghost sm" data-del-plug="${esc(p.id)}">Uninstall</button>
                ` : `<button class="btn primary sm" data-inst-plug="${esc(p.id)}">Install</button>`}
              </div>
            </div>`;
        }).join('')}</div>`;
        $$('[data-inst-plug]').forEach((b) => b.addEventListener('click', () => { window.PDLMarketplace.installPlugin(b.dataset.instPlug); renderMkt('plugins'); toast('Plugin installed'); }));
        $$('[data-tog-plug]').forEach((b) => b.addEventListener('click', () => { const cur = st.plugins[b.dataset.togPlug]?.enabled; window.PDLMarketplace.togglePlugin(b.dataset.togPlug, !cur); renderMkt('plugins'); }));
        $$('[data-del-plug]').forEach((b) => b.addEventListener('click', () => { window.PDLMarketplace.uninstallPlugin(b.dataset.delPlug); renderMkt('plugins'); toast('Uninstalled'); }));
        $$('[data-run-plug]').forEach((b) => b.addEventListener('click', async () => {
          const pid = activeProjectId();
          if (!pid) { toast('Create/select a project first'); return; }
          try { const msg = await window.PDLMarketplace.runPlugin(b.dataset.runPlug, pid); toast(msg); }
          catch (e) { toast(e.message); }
        }));
      } else if (tab === 'connectors') {
        const list = window.PDLMarketplace.CATALOG.connectors;
        const statuses = await Promise.all(list.map((c) => window.PDLVault.hasSecret(c.secretKey)));
        body.innerHTML = `<div class="stack">${list.map((c, idx) => `
          <div class="card small">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <strong>${esc(c.name)}</strong>
              <span class="provider-status ${statuses[idx] ? 'free' : ''}">${statuses[idx] ? 'configured' : 'not set'}</span>
            </div>
            <p class="fine">${esc(c.sub)}</p>
            <button class="btn ghost sm" style="margin-top:8px" data-cfg-conn="${esc(c.id)}">Configure</button>
          </div>`).join('')}</div>`;
        $$('[data-cfg-conn]').forEach((b) => b.addEventListener('click', async () => {
          const c = list.find((x) => x.id === b.dataset.cfgConn);
          if (!c) return;
          const curTok = await window.PDLVault.getSecret(c.secretKey);
          const curUrl = c.urlKey ? await window.PDLVault.getSecret(c.urlKey) : '';
          body.innerHTML = `
            <h3>Configure ${esc(c.name)}</h3>
            <p class="fine">${esc(c.sub)}</p>
            ${c.urlKey ? `<div class="field" style="margin-top:10px"><label for="connUrl">Endpoint / Account ID</label><input id="connUrl" value="${esc(curUrl)}" placeholder="${esc(c.urlPlaceholder || '')}" /></div>` : ''}
            <div class="field" style="margin-top:10px"><label for="connTok">Access Token / Key</label><input id="connTok" type="password" value="${esc(curTok)}" placeholder="${esc(c.placeholder)}" /></div>
            <div class="btn-row">
              <button class="btn ghost" id="connBack">Back</button>
              <button class="btn primary" id="connSave">Save Encrypted</button>
            </div>`;
          $('#connBack').addEventListener('click', () => renderMkt('connectors'));
          $('#connSave').addEventListener('click', async () => {
            await window.PDLVault.saveSecret(c.secretKey, $('#connTok').value.trim());
            if (c.urlKey && $('#connUrl')) await window.PDLVault.saveSecret(c.urlKey, $('#connUrl').value.trim());
            toast(`${c.name} saved`);
            renderMkt('connectors');
          });
        }));
      } else if (tab === 'skills') {
        const skills = window.PDLMarketplace.getAllSkills();
        body.innerHTML = `<div class="stack">${skills.map((sk) => {
          const rec = st.skills[sk.id];
          const installed = !!(rec && rec.installed);
          const enabled = !!(rec && rec.enabled);
          return `
            <div class="card small">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <strong>${esc(sk.name)}</strong>
                <span class="badge">${esc((sk.agents || []).join(', '))}</span>
              </div>
              <p class="fine">${esc(sk.prompt)}</p>
              <div class="btn-row" style="margin-top:8px">
                ${installed ? `
                  <button class="btn ghost sm" data-tog-sk="${esc(sk.id)}">${enabled ? 'Active · Disable' : 'Disabled · Enable'}</button>
                  <button class="btn ghost sm" data-del-sk="${esc(sk.id)}">Remove</button>
                ` : `<button class="btn primary sm" data-inst-sk="${esc(sk.id)}">Install Skill</button>`}
              </div>
            </div>`;
        }).join('')}</div>`;
        $$('[data-inst-sk]').forEach((b) => b.addEventListener('click', () => { window.PDLMarketplace.installSkill(b.dataset.instSk); renderMkt('skills'); toast('Skill installed'); }));
        $$('[data-tog-sk]').forEach((b) => b.addEventListener('click', () => { const cur = st.skills[b.dataset.togSk]?.enabled; window.PDLMarketplace.toggleSkill(b.dataset.togSk, !cur); renderMkt('skills'); }));
        $$('[data-del-sk]').forEach((b) => b.addEventListener('click', () => { window.PDLMarketplace.uninstallSkill(b.dataset.delSk); renderMkt('skills'); }));
      } else {
        body.innerHTML = `
          <form id="pubForm">
            <div class="field"><label for="pubKind">Type</label><select id="pubKind"><option value="skill">AI Skill</option><option value="plugin">File Template Plugin</option></select></div>
            <div class="field"><label for="pubName">Name</label><input id="pubName" required placeholder="e.g. Tailwind Offline Kit" /></div>
            <div class="field"><label for="pubDesc">Description / Target File Path</label><input id="pubDesc" placeholder="Brief description or path e.g. utils/helper.js" /></div>
            <div class="field"><label for="pubBody">Skill Prompt or File Content</label><textarea id="pubBody" rows="4" required style="width:100%;padding:10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line)"></textarea></div>
            <button type="submit" class="btn primary full">Publish Locally</button>
          </form>`;
        $('#pubForm').addEventListener('submit', (e) => {
          e.preventDefault();
          window.PDLMarketplace.publishCustomExtension({
            kind: $('#pubKind').value,
            name: $('#pubName').value.trim(),
            description: $('#pubDesc').value.trim(),
            targetPath: $('#pubDesc').value.trim() || 'plugin-output.txt',
            promptOrCode: $('#pubBody').value
          });
          toast('Extension published');
          renderMkt($('#pubKind').value === 'skill' ? 'skills' : 'plugins');
        });
      }
    };

    $('#mktTabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-mkt]');
      if (!b) return;
      $$('#mktTabs .studio-tab').forEach((t) => t.classList.toggle('is-active', t === b));
      renderMkt(b.dataset.mkt);
    });
    renderMkt(initialTab);
  }

  /* ==================== 10b. MEDIA STUDIO ==================== */

  function openMediaStudio() {
    const media = window.PDLMedia;
    if (!media) { toast('Media Studio is not available'); return; }
    const imageModels = Array.isArray(media.IMAGE_MODELS) ? media.IMAGE_MODELS : [];
    const videoModels = Array.isArray(media.VIDEO_MODELS) ? media.VIDEO_MODELS : [];
    const imgOptions = imageModels.map((m) => `<option value="${esc(m.id)}">${esc(m.label)}${m.free ? ' · free' : ''}</option>`).join('');
    const vidOptions = videoModels.map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join('');
    const historyRows = (items) => {
      if (!items.length) return '<p class="fine">No generations yet on this device.</p>';
      return items.map((h, i) => {
        const thumb = h.kind === 'image' && h.dataUrl
          ? `<img src="${esc(h.dataUrl)}" alt="" style="width:48px;height:48px;object-fit:cover;border-radius:10px;flex:none" />`
          : `<span class="provider-status ${h.kind === 'video' ? 'paid' : 'free'}" style="flex:none">${esc(h.kind)}</span>`;
        return `<button class="row" type="button" data-media-history="${i}">
          ${thumb}
          <span class="row-text">
            <strong>${esc(String(h.prompt || '').slice(0, 84))}</strong>
            <small>${esc(h.model || '')} · ${new Date(h.createdAt || Date.now()).toLocaleString()}</small>
          </span>
        </button>`;
      }).join('');
    };

    openSheet('Media Studio', `
      <div class="studio-tabs" id="mediaTabs">
        <button class="studio-tab is-active" data-media-tab="image" type="button">Image</button>
        <button class="studio-tab" data-media-tab="video" type="button">Video</button>
      </div>
      <div id="mediaImagePane">
        <div class="field"><label for="mediaImgModel">Image model</label><select id="mediaImgModel">${imgOptions}</select></div>
        <div class="field"><label for="mediaImgPrompt">Prompt</label><textarea id="mediaImgPrompt" rows="3" placeholder="a futuristic city at sunset, cinematic lighting" style="width:100%;padding:10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line)"></textarea></div>
        <div class="btn-row">
          <div class="field" style="flex:1"><label for="mediaImgW">Width</label><select id="mediaImgW"><option>512</option><option selected>768</option><option>1024</option></select></div>
          <div class="field" style="flex:1"><label for="mediaImgH">Height</label><select id="mediaImgH"><option>512</option><option selected>768</option><option>1024</option></select></div>
          <div class="field" style="flex:1"><label for="mediaImgSeed">Seed</label><input id="mediaImgSeed" type="number" placeholder="random" /></div>
        </div>
        <button class="btn primary full" id="mediaImgBtn" type="button">Generate Image</button>
        <p class="fine" id="mediaImgHint">${esc(imageModels[0]?.note || '')}</p>
        <div id="mediaImgOut" style="margin-top:10px"></div>
      </div>
      <div id="mediaVideoPane" hidden>
        <div class="field"><label for="mediaVidModel">Video model</label><select id="mediaVidModel">${vidOptions}</select></div>
        <div class="field"><label for="mediaVidPrompt">Prompt</label><textarea id="mediaVidPrompt" rows="3" placeholder="a paper boat floating on a calm river, cinematic" style="width:100%;padding:10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line)"></textarea></div>
        <div class="btn-row">
          <div class="field" style="flex:1"><label for="mediaVidDuration">Duration (s)</label><select id="mediaVidDuration"><option>4</option><option>6</option><option>8</option></select></div>
          <div class="field" style="flex:1"><label for="mediaVidAspect">Aspect</label><select id="mediaVidAspect"><option>16:9</option><option>9:16</option><option>1:1</option></select></div>
        </div>
        <button class="btn primary full" id="mediaVidBtn" type="button">Generate Video</button>
        <p class="fine" id="mediaVidHint">${esc(videoModels[0]?.note || '')}</p>
        <p class="fine" id="mediaVidStatus"></p>
        <div id="mediaVidOut" style="margin-top:10px"></div>
      </div>
      <div class="hr"></div>
      <div class="card-head"><h3>Recent Generations</h3>${media.loadHistory().length ? '<button class="btn ghost sm" id="mediaClearHistory" type="button">Clear</button>' : ''}</div>
      <div id="mediaHistory" class="stack" style="margin-top:6px">${historyRows(media.loadHistory())}</div>
    `);

    let lastResult = null;

    const refreshHistory = () => {
      const host = $('#mediaHistory');
      if (host) host.innerHTML = historyRows(media.loadHistory());
    };

    const showResult = (target, res) => {
      if (!target) return;
      lastResult = res;
      const src = res.dataUrl || res.url || '';
      const isVideo = res.kind === 'video';
      const meta = [
        res.provider,
        res.model,
        res.width && res.height ? `${res.width}×${res.height}` : '',
        res.duration ? `${res.duration}s` : ''
      ].filter(Boolean).map(esc).join(' · ');
      target.innerHTML = src
        ? `${isVideo
            ? `<video controls playsinline src="${esc(src)}" style="width:100%;max-height:320px;border-radius:12px;background:#000;display:block"></video>`
            : `<img src="${esc(src)}" alt="Generated image" style="width:100%;border-radius:12px;display:block" />`}
           <p class="fine" style="margin-top:6px">${meta}${res.url && !res.dataUrl ? ' · direct media URL (may require sign-in)' : ''}</p>
           <button class="btn ghost sm full" id="mediaDownloadBtn" type="button" style="margin-top:6px">Download ${isVideo ? 'Video' : 'Image'}</button>`
        : '<div class="sheet-note">Generation finished but no preview data was returned.</div>';
      const dl = $('#mediaDownloadBtn');
      if (dl) dl.addEventListener('click', () => {
        if (!lastResult) return;
        const source = lastResult.dataUrl || lastResult.url || '';
        if (!source) return;
        const a = document.createElement('a');
        const mime = String(lastResult.mime || '');
        const ext = lastResult.kind === 'video' ? 'mp4' : /jpeg|jpg/.test(mime) ? 'jpg' : /webp/.test(mime) ? 'webp' : 'png';
        a.href = source;
        a.download = `quantumlab-${lastResult.kind}-${Date.now()}.${ext}`;
        if (/^https?:/i.test(source)) a.target = '_blank';
        document.body.appendChild(a);
        a.click();
        a.remove();
      });
    };

    const switchTab = (tab) => {
      $$('#mediaTabs .studio-tab').forEach((t) => t.classList.toggle('is-active', t.dataset.mediaTab === tab));
      $('#mediaImagePane').hidden = tab !== 'image';
      $('#mediaVideoPane').hidden = tab !== 'video';
    };
    $('#mediaTabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-media-tab]');
      if (b) switchTab(b.dataset.mediaTab);
    });

    const syncHint = (selectId, hintId, list) => {
      const sel = $(selectId);
      if (!sel) return;
      const meta = list.find((m) => m.id === sel.value);
      const hint = $(hintId);
      if (hint) hint.textContent = meta?.note || '';
    };
    $('#mediaImgModel').addEventListener('change', () => syncHint('#mediaImgModel', '#mediaImgHint', imageModels));
    $('#mediaVidModel').addEventListener('change', () => syncHint('#mediaVidModel', '#mediaVidHint', videoModels));

    $('#mediaImgBtn').addEventListener('click', async () => {
      const btn = $('#mediaImgBtn');
      const out = $('#mediaImgOut');
      const prompt = $('#mediaImgPrompt').value.trim();
      if (!prompt) { out.innerHTML = '<div class="sheet-note" style="color:#ff9b9b">Write a prompt first.</div>'; return; }
      const seedRaw = $('#mediaImgSeed').value.trim();
      btn.disabled = true;
      const label = btn.textContent;
      btn.textContent = 'Generating…';
      out.innerHTML = '<div class="sheet-note">Generating image…</div>';
      try {
        const res = await media.generateImage({
          model: $('#mediaImgModel').value,
          prompt,
          width: Number($('#mediaImgW').value),
          height: Number($('#mediaImgH').value),
          seed: seedRaw === '' ? undefined : Number(seedRaw)
        });
        showResult(out, res);
        refreshHistory();
      } catch (err) {
        out.innerHTML = `<div class="sheet-note" style="color:#ff9b9b">${esc(err?.message || String(err))}</div>`;
      } finally {
        btn.disabled = false;
        btn.textContent = label;
      }
    });

    $('#mediaVidBtn').addEventListener('click', async () => {
      const btn = $('#mediaVidBtn');
      const out = $('#mediaVidOut');
      const status = $('#mediaVidStatus');
      const prompt = $('#mediaVidPrompt').value.trim();
      if (!prompt) { out.innerHTML = '<div class="sheet-note" style="color:#ff9b9b">Write a prompt first.</div>'; return; }
      btn.disabled = true;
      const label = btn.textContent;
      btn.textContent = 'Rendering…';
      out.innerHTML = '';
      if (status) status.textContent = 'Starting video generation…';
      try {
        const res = await media.generateVideo({
          model: $('#mediaVidModel').value,
          prompt,
          duration: Number($('#mediaVidDuration').value),
          aspectRatio: $('#mediaVidAspect').value,
          onStatus: (msg) => { if (status) status.textContent = msg; }
        });
        if (status) status.textContent = 'Done';
        showResult(out, res);
        refreshHistory();
      } catch (err) {
        if (status) status.textContent = '';
        out.innerHTML = `<div class="sheet-note" style="color:#ff9b9b">${esc(err?.message || String(err))}</div>`;
      } finally {
        btn.disabled = false;
        btn.textContent = label;
      }
    });

    $('#mediaHistory').addEventListener('click', (e) => {
      const b = e.target.closest('[data-media-history]');
      if (!b) return;
      const item = media.loadHistory()[Number(b.dataset.mediaHistory)];
      if (!item) return;
      if (item.kind === 'video') {
        switchTab('video');
        if ($('#mediaVidPrompt')) $('#mediaVidPrompt').value = item.prompt || '';
        if ($('#mediaVidModel') && [...$('#mediaVidModel').options].some((o) => o.value === item.model)) $('#mediaVidModel').value = item.model;
        syncHint('#mediaVidModel', '#mediaVidHint', videoModels);
        if ($('#mediaVidStatus')) $('#mediaVidStatus').textContent = '';
        showResult($('#mediaVidOut'), item);
      } else {
        switchTab('image');
        if ($('#mediaImgPrompt')) $('#mediaImgPrompt').value = item.prompt || '';
        if ($('#mediaImgModel') && [...$('#mediaImgModel').options].some((o) => o.value === item.model)) $('#mediaImgModel').value = item.model;
        syncHint('#mediaImgModel', '#mediaImgHint', imageModels);
        showResult($('#mediaImgOut'), item);
      }
    });

    $('#mediaClearHistory')?.addEventListener('click', () => {
      media.clearHistory();
      refreshHistory();
      toast('Media history cleared');
    });
  }

  /* ==================== 11. SECURITY AUDIT & PLANS ==================== */

  function openSecurityAuditSheet() {
    const logs = window.PDLVault.getAuditLog();
    openSheet('Security & Audit Log', `
      <div class="kv"><span>Secret Vault</span><span>${esc(window.PDLVault.vaultBackendLabel())}</span></div>
      <div class="kv"><span>Code Preview</span><span>Sandboxed opaque iframe</span></div>
      <div class="kv"><span>Prompt Secret Filter</span><span>Active (redacts API keys)</span></div>
      <div class="hr"></div>
      <h3>Recent Audit Events (${logs.length})</h3>
      <div class="stack" style="margin-top:8px;max-height:42dvh;overflow:auto">
        ${logs.slice(0, 25).map((l) => `<div class="card small"><strong>${esc(l.event)}</strong><p class="fine">${new Date(l.at).toLocaleString()} · ${esc(JSON.stringify(l.detail))}</p></div>`).join('') || '<p class="fine">No audit events recorded yet.</p>'}
      </div>
      <button class="btn ghost full" id="clearAuditBtn">Clear Audit Log</button>
    `);
    $('#clearAuditBtn').addEventListener('click', () => {
      window.PDLVault.clearAuditLog();
      toast('Audit log cleared');
      closeSheet();
    });
  }

  function openPlansSheet() {
    const usage = window.PDLProviders.getUsage();
    openSheet('Plans & Usage', `
      <div class="kv"><span>Current Plan</span><span style="color:var(--accent)">Free Forever ($0)</span></div>
      <div class="kv"><span>AI Requests (device)</span><span>${usage.requests}</span></div>
      <div class="kv"><span>Tokens Tracked</span><span>${(usage.promptTokens + usage.completionTokens).toLocaleString()}</span></div>
      <div class="sheet-note">Quantum Lab runs on $0 infrastructure: local IndexedDB, Android Keystore, GitHub Pages, GitHub Actions, and BYOK AI providers (with free tiers on Gemini, OpenRouter, GitHub Models, Hugging Face &amp; local Ollama). Paid Pro/Team cloud checkout is intentionally disabled in this free-only build.</div>
    `);
  }

  window.PDLStudios = {
    openProjectWizard,
    openProviderSheet,
    openGitHubStudio,
    openDoctorStudio,
    openTerminalStudio,
    openApkStudio,
    openApiStudio,
    openDatabaseStudio,
    openDeployStudio,
    openMarketplaceStudio,
    openMediaStudio,
    openSecurityAuditSheet,
    openPlansSheet
  };
})();
