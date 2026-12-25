(() => {
  const EDITION_DATE = document.body.dataset.editionDate || '';
  const THEME_KEY = 'morning_horizon_theme';
  const SKIM_KEY = 'morning_horizon_skim';
  const toastEl = document.getElementById('toast');
  let toastTimer = null;
  let apiOnline = false;
  let focusedCardIndex = -1;

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2800);
  }

  // Theme toggle
  const themeBtn = document.getElementById('theme-toggle');
  function applyTheme(theme) {
    const dark = theme === 'dark';
    document.body.classList.toggle('theme-dark', dark);
    if (themeBtn) themeBtn.textContent = dark ? '☀ 日间' : '☾ 夜间';
  }
  applyTheme(localStorage.getItem(THEME_KEY) || 'light');
  themeBtn?.addEventListener('click', () => {
    const next = document.body.classList.contains('theme-dark') ? 'light' : 'dark';
    localStorage.setItem(THEME_KEY, next);
    applyTheme(next);
  });

  // Skim mode toggle (3-minute rapid scan)
  const skimBtn = document.getElementById('skim-toggle');
  function applySkimMode(enabled) {
    document.body.classList.toggle('mode-skim', enabled);
    if (skimBtn) {
      skimBtn.classList.toggle('is-active', enabled);
      skimBtn.textContent = enabled ? '📖 完整报刊' : '⚡ 极简扫读';
    }
  }
  applySkimMode(localStorage.getItem(SKIM_KEY) === 'on');
  function toggleSkimMode() {
    const next = !document.body.classList.contains('mode-skim');
    localStorage.setItem(SKIM_KEY, next ? 'on' : 'off');
    applySkimMode(next);
    showToast(next ? '已切换「⚡ 极简扫读」：隐藏深读与标签，三分钟快速浏览' : '已恢复「📖 完整报刊」视图');
  }
  skimBtn?.addEventListener('click', toggleSkimMode);

  // Supplement toggle
  const supBtn = document.getElementById('toggle-supplement');
  const supGrid = document.getElementById('supplement-grid');
  supBtn?.addEventListener('click', () => {
    if (!supGrid) return;
    const expanded = supBtn.getAttribute('aria-expanded') === 'true';
    supGrid.hidden = expanded;
    supBtn.setAttribute('aria-expanded', String(!expanded));
    const count = supGrid.querySelectorAll('.story-card').length;
    supBtn.textContent = expanded ? `展开增刊 (${count})` : `收起增刊 (${count})`;
  });

  // Drawer open/close
  const drawer = document.getElementById('editor-drawer');
  const backdrop = document.getElementById('drawer-backdrop');
  const openDrawerBtn = document.getElementById('open-editor-drawer');
  const closeDrawerBtn = document.getElementById('close-editor-drawer');

  function setDrawerOpen(open) {
    if (!drawer || !backdrop) return;
    drawer.hidden = !open;
    backdrop.hidden = !open;
    drawer.setAttribute('aria-hidden', String(!open));
  }

  openDrawerBtn?.addEventListener('click', () => setDrawerOpen(true));
  closeDrawerBtn?.addEventListener('click', () => setDrawerOpen(false));
  backdrop?.addEventListener('click', () => setDrawerOpen(false));

  // Keyboard shortcuts (J/K card navigation, S skim toggle, Esc close drawer)
  function getVisibleCards() {
    return [...document.querySelectorAll('.story-card, .fun-site-card')].filter((el) => {
      const parentSup = el.closest('#supplement-grid');
      if (parentSup && parentSup.hidden) return false;
      return true;
    });
  }

  document.addEventListener('keydown', (ev) => {
    const tag = (ev.target?.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || ev.isComposing) return;

    if (ev.key === 'Escape') {
      if (drawer && !drawer.hidden) setDrawerOpen(false);
      return;
    }
    if (ev.key === 's' || ev.key === 'S') {
      ev.preventDefault();
      toggleSkimMode();
      return;
    }
    if (ev.key === 'j' || ev.key === 'J' || ev.key === 'k' || ev.key === 'K') {
      const cards = getVisibleCards();
      if (cards.length === 0) return;
      ev.preventDefault();
      cards.forEach((c) => c.classList.remove('is-kbd-focus'));
      if (ev.key === 'j' || ev.key === 'J') {
        focusedCardIndex = Math.min(cards.length - 1, focusedCardIndex + 1);
      } else {
        focusedCardIndex = Math.max(0, focusedCardIndex <= 0 ? 0 : focusedCardIndex - 1);
      }
      const targetCard = cards[focusedCardIndex];
      targetCard.classList.add('is-kbd-focus');
      targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });

  function getItemPayload(card) {
    try {
      return JSON.parse(card.dataset.item || '{}');
    } catch {
      return {};
    }
  }

  function downloadMarkdownFallback(payload) {
    const md = [
      '---',
      `title: "${(payload.title || '').replace(/"/g, '\\"')}"`,
      `source: "${(payload.source || '').replace(/"/g, '\\"')}"`,
      `url: "${payload.url || ''}"`,
      `date: ${EDITION_DATE}`,
      '---',
      '',
      `# ${payload.title || ''}`,
      '',
      `- 原文：[点击阅读](${payload.url || ''})`,
      `- 推选理由：${payload.whyRecommended || ''}`,
      '',
      '## 核心摘要',
      payload.summary || '',
      '',
      payload.deepDive ? `## 深读与背景\n${payload.deepDive}\n` : '',
      payload.perspectives ? `## 社区与多方视角\n${payload.perspectives}\n` : ''
    ]
      .filter(Boolean)
      .join('\n');

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${EDITION_DATE}-${(payload.itemId || 'clipping').slice(0, 32)}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function postJson(url, payload) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  // Card interactions (event delegation for .story-card & .fun-site-card)
  document.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('button');
    if (!btn) return;
    const card = btn.closest('.story-card, .fun-site-card');
    if (!card) return;

    const payload = getItemPayload(card);

    // Layer 2 deep-dive toggle
    if (btn.classList.contains('btn-toggle-deep')) {
      const deepEl = card.querySelector('.story-deep');
      if (!deepEl) return;
      const expanded = btn.getAttribute('aria-expanded') === 'true';
      deepEl.hidden = expanded;
      btn.setAttribute('aria-expanded', String(!expanded));
      btn.textContent = expanded ? '展开深读' : '收起深读';
      return;
    }

    // Layer 3 Probe prompt copy
    if (btn.classList.contains('btn-probe')) {
      const promptText = [
        `我想针对《晨知报》(${EDITION_DATE}) 的这条内容继续深挖：`,
        `标题：${payload.title}`,
        `来源：${payload.source} (${payload.publishedAt})`,
        `链接：${payload.url}`,
        `摘要：${payload.summary}`,
        payload.deepDive ? `已有背景：${payload.deepDive}` : '',
        '',
        '请帮我做三件事：1）拆解这件事背后的底层约束与真实证据边界；2）告诉我哪些常见解读其实是误区；3）结合我的学习/科研或产品视野，给出 2 个值得继续追问的方向。'
      ]
        .filter(Boolean)
        .join('\n');

      try {
        await navigator.clipboard.writeText(promptText);
        showToast('已复制「深挖提问包」，直接粘贴给 AI 即可继续深聊');
      } catch {
        showToast('复制失败，请检查浏览器剪贴板权限');
      }

      if (apiOnline) {
        postJson('/api/feedback', {
          date: EDITION_DATE,
          itemId: payload.itemId,
          action: 'probe',
          title: payload.title,
          url: payload.url,
          tags: payload.tags
        }).catch(() => {});
      }
      return;
    }

    // Like
    if (btn.classList.contains('btn-like')) {
      const dislikePanel = card.querySelector('.dislike-panel');
      if (dislikePanel) dislikePanel.hidden = true;
      card.querySelector('.btn-dislike')?.classList.remove('is-active');
      btn.classList.add('is-active');

      if (!apiOnline) {
        showToast('当前为离线静态页面，请用 open-paper.cmd 打开以保存反馈');
        return;
      }
      try {
        await postJson('/api/feedback', {
          date: EDITION_DATE,
          itemId: payload.itemId,
          action: 'like',
          title: payload.title,
          url: payload.url,
          tags: payload.tags
        });
        showToast('已记录「👍 对味」，下期会加权同类优质内容');
      } catch {
        showToast('记录反馈失败');
      }
      return;
    }

    // Dislike toggle
    if (btn.classList.contains('btn-dislike')) {
      const panel = card.querySelector('.dislike-panel');
      if (panel) panel.hidden = !panel.hidden;
      return;
    }

    // Dislike reason pill
    if (btn.classList.contains('pill-reason')) {
      const reason = btn.dataset.reason || '不关心';
      const panel = card.querySelector('.dislike-panel');
      if (panel) panel.hidden = true;
      card.querySelector('.btn-like')?.classList.remove('is-active');
      card.querySelector('.btn-dislike')?.classList.add('is-active');

      if (!apiOnline) {
        showToast('当前为离线静态页面，请用 open-paper.cmd 打开以保存反馈');
        return;
      }
      try {
        await postJson('/api/feedback', {
          date: EDITION_DATE,
          itemId: payload.itemId,
          action: 'dislike',
          reason,
          title: payload.title,
          url: payload.url,
          tags: payload.tags
        });
        showToast(`已记录「👎 ${reason}」，下期自动避开此类内容`);
      } catch {
        showToast('记录反馈失败');
      }
      return;
    }

    // Save to Obsidian
    if (btn.classList.contains('btn-save')) {
      if (!apiOnline) {
        downloadMarkdownFallback(payload);
        showToast('已离线导出 Markdown 文件，可放入 D:\\知识库\\晨报收藏');
        return;
      }
      btn.disabled = true;
      try {
        const result = await postJson('/api/save-obsidian', {
          date: EDITION_DATE,
          ...payload
        });
        btn.classList.add('is-saved');
        btn.textContent = `✅ 已存 (${result.fileName.slice(0, 18)}...)`;
        showToast(
          result.syncthingRescan?.triggered
            ? `已保存至 Obsidian 并触发 Syncthing 同步 (${result.fileName})`
            : `已保存到 D:\\知识库\\晨报收藏\\${result.fileName}`
        );
      } catch {
        btn.disabled = false;
        showToast('保存到知识库失败');
      }
    }
  });

  function renderEngineStatus(engineStatus) {
    const container = document.getElementById('engine-status-content');
    if (!container) return;
    container.innerHTML = '';

    if (!engineStatus) {
      const p = document.createElement('p');
      p.className = 'status-sub';
      p.textContent = '尚未运行 npm run prepare-daily 生成状态快照。';
      container.appendChild(p);
      return;
    }

    const sync = engineStatus.syncStatus || {};
    const hz = engineStatus.horizonStatus || {};

    const row1 = document.createElement('div');
    row1.className = 'status-row';
    const label1 = document.createElement('strong');
    label1.textContent = 'Obsidian · Syncthing';
    const badge1 = document.createElement('span');
    badge1.className = `status-badge ${sync.synced ? 'status-badge--ok' : 'status-badge--warn'}`;
    badge1.textContent = sync.synced ? '两端已同步' : sync.status === 'phone_offline' ? '手机离线' : sync.status || '未知';
    row1.append(label1, badge1);

    const sub1 = document.createElement('p');
    sub1.className = 'status-sub';
    sub1.textContent = sync.statusNote || '使用本地 D:\\知识库';

    const row2 = document.createElement('div');
    row2.className = 'status-row';
    const label2 = document.createElement('strong');
    label2.textContent = 'Horizon 引擎';
    const badge2 = document.createElement('span');
    badge2.className = `status-badge ${hz.chatgptAuthenticated ? 'status-badge--ok' : 'status-badge--warn'}`;
    badge2.textContent = hz.chatgptAuthenticated ? 'ChatGPT AI 评分' : hz.installed ? 'Fetch-Only 已就绪' : '未安装';
    row2.append(label2, badge2);

    const sub2 = document.createElement('p');
    sub2.className = 'status-sub';
    sub2.textContent = hz.chatgptAuthenticated
      ? `ChatGPT OAuth 已授权 · 收藏批注线索 ${engineStatus.clippingAnnotationCount || 0} 条`
      : `运行 D:\\yu\\daily-paper\\login-horizon-chatgpt.cmd 登录 ChatGPT 后可解锁 AI 0–10 评分`;

    container.append(row1, sub1, row2, sub2);
  }

  // Render drawer state & sync saved feedback
  function renderWatchlist(people) {
    const listEl = document.getElementById('watchlist-items');
    if (!listEl) return;
    listEl.innerHTML = '';
    for (const p of people) {
      const li = document.createElement('li');
      li.className = 'watchlist-item';

      const info = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = p.name;
      info.appendChild(strong);
      if (p.handle) {
        const span = document.createElement('span');
        span.textContent = ` (${p.handle})`;
        info.appendChild(span);
      }
      if (p.focus) {
        const focusDiv = document.createElement('div');
        focusDiv.style.color = 'var(--ink-muted)';
        focusDiv.textContent = p.focus;
        info.appendChild(focusDiv);
      }

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'wl-remove';
      rm.textContent = '移除';
      rm.addEventListener('click', async () => {
        if (!apiOnline) return;
        const data = await postJson('/api/watchlist', { action: 'remove', name: p.name });
        renderWatchlist(data.people || []);
        showToast(`已从追踪名单移除 ${p.name}`);
      });

      li.append(info, rm);
      listEl.appendChild(li);
    }
  }

  function renderTasteRules(rules) {
    const listEl = document.getElementById('taste-rules-list');
    if (!listEl) return;
    listEl.innerHTML = '';
    if (!rules || rules.length === 0) {
      const li = document.createElement('li');
      li.className = 'taste-rule-item';
      li.textContent = '暂无手动补充规则（下方可直接添加，将同步写入 profile/taste.md）';
      listEl.appendChild(li);
      return;
    }
    for (const rule of rules) {
      const li = document.createElement('li');
      li.className = 'taste-rule-item';
      li.textContent = rule;
      listEl.appendChild(li);
    }
  }

  function renderArchiveSelect(editions) {
    const sel = document.getElementById('archive-select');
    if (!sel || !Array.isArray(editions) || editions.length === 0) return;
    sel.innerHTML = '';
    const isArchivePage = window.location.pathname.includes('/archive/');
    for (const ed of editions) {
      const opt = document.createElement('option');
      opt.value = isArchivePage ? `${ed.date}.html` : ed.file;
      opt.textContent = ed.date === EDITION_DATE ? `${ed.date} · 第${ed.issueNumber}期 (当前)` : `${ed.date} · 第${ed.issueNumber}期`;
      if (ed.date === EDITION_DATE) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', () => {
      if (sel.value) window.location.href = sel.value;
    });
  }

  function applyFeedbackState(feedbackByItemId) {
    for (const [itemId, st] of Object.entries(feedbackByItemId || {})) {
      const card = document.querySelector(`.story-card[data-item-id="${CSS.escape(itemId)}"], .fun-site-card[data-item-id="${CSS.escape(itemId)}"]`);
      if (!card) continue;
      if (st.vote === 'like') card.querySelector('.btn-like')?.classList.add('is-active');
      if (st.vote === 'dislike') card.querySelector('.btn-dislike')?.classList.add('is-active');
      if (st.saved) {
        const saveBtn = card.querySelector('.btn-save');
        if (saveBtn) {
          saveBtn.classList.add('is-saved');
          saveBtn.disabled = true;
          saveBtn.textContent = '✅ 已存知识库';
        }
      }
    }
  }

  document.getElementById('watchlist-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!apiOnline) return showToast('请先启动本地伴侣服务');
    const name = document.getElementById('wl-name').value.trim();
    const handle = document.getElementById('wl-handle').value.trim();
    const focus = document.getElementById('wl-focus').value.trim();
    if (!name) return;
    const res = await postJson('/api/watchlist', { action: 'add', name, handle, focus });
    renderWatchlist(res.people || []);
    ev.target.reset();
    showToast(`已将 ${name} 加入重点追踪名单`);
  });

  document.getElementById('taste-form')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!apiOnline) return showToast('请先启动本地伴侣服务');
    const input = document.getElementById('taste-input');
    const note = input.value.trim();
    if (!note) return;
    const res = await postJson('/api/taste-note', { note });
    renderTasteRules(res.tasteRules || []);
    input.value = '';
    showToast('新规则已写入《主编口味手册》');
  });

  async function init() {
    try {
      const healthRes = await fetch('/api/health');
      if (!healthRes.ok) throw new Error('offline');
      apiOnline = true;
      const stateRes = await fetch('/api/state');
      const state = await stateRes.json();
      renderEngineStatus(state.engineStatus);
      renderWatchlist(state.watchlist || []);
      renderTasteRules(state.tasteRules || []);
      renderArchiveSelect(state.archive || []);
      applyFeedbackState(state.feedbackByItemId || {});
    } catch {
      apiOnline = false;
      const banner = document.getElementById('offline-banner');
      if (banner) banner.hidden = false;

      const statusEl = document.getElementById('engine-status-content');
      if (statusEl) {
        statusEl.innerHTML = '';
        const p = document.createElement('p');
        p.className = 'status-sub';
        p.textContent =
          '当前为只读网页版（如手机 GitHub Pages），离线可流畅阅读与导出 Markdown；回到电脑运行 open-paper.cmd 可同步反馈与 Obsidian。';
        statusEl.appendChild(p);
      }

      try {
        const isArchivePage = window.location.pathname.includes('/archive/');
        const indexRes = await fetch(isArchivePage ? '../archive/index.json' : 'archive/index.json');
        if (indexRes.ok) {
          const archive = await indexRes.json();
          renderArchiveSelect(archive.editions || []);
        }
      } catch {
        // ignore missing static archive index
      }
    }
  }

  init();
})();
