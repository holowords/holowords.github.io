/* ---------------------------------------------------------------------- */
/* Community tab — a pan/zoomable field of planet nodes, one per person's  */
/* word, modeled after interpretationleeum.com/ousssmos/. Each node reuses */
/* one of the site's own logo-planet variants (image/Logo/, star included) */
/* rather than a plain dot, so it reads as "your own little planet" the    */
/* same way the nav mark and About's spinning "o" already do.              */
/*                                                                          */
/* This is a static GitHub Pages site with no backend of its own (the      */
/* Words page's images are the one exception, read-only from Drive). To    */
/* make submissions visible to every visitor rather than just the author's */
/* own browser, "나의 단어 남기기" also writes to a Google Sheet through a */
/* Google Apps Script Web App — see js/community-config.js and            */
/* backend/community-words-apps-script.gs. Until that URL is filled in,    */
/* submissions just save to localStorage as before.                       */
/* ---------------------------------------------------------------------- */
(() => {
  const section = document.getElementById("community");
  const viewport = document.getElementById("community-viewport");
  const field = document.getElementById("community-field");
  if (!section || !viewport || !field) return;

  const LOGOS = [
    "image/Logo/로고_2.png",
    "image/Logo/Artboard 72x.png",
    "image/Logo/Artboard 7 copy2x.png",
    "image/Logo/Artboard 7 copy 22x.png",
    "image/Logo/Artboard 7 copy 32x.png",
    "image/Logo/Artboard 7 copy 42x.png",
    "image/Logo/Artboard 7 copy 52x.png",
    "image/Logo/Artboard 7 copy 62x.png",
    "image/Logo/Artboard 7 copy 72x.png",
    "image/Logo/Artboard 7 copy 82x.png",
    "image/Logo/Artboard 7 copy 92x.png",
    "image/Logo/Artboard 7 copy 102x.png",
    "image/Logo/Artboard 7 copy 112x.png",
    "image/Logo/Artboard 7 copy 122x.png",
    "image/Logo/Artboard 7 copy 132x.png",
    "image/Logo/Artboard 7 copy 142x.png",
    "image/Logo/Artboard 7 copy 152x.png",
    "image/Logo/Artboard 7 copy 162x.png",
    "image/Logo/Artboard 7 copy 172x.png",
    "image/Logo/Artboard 7 copy 182x.png",
  ];

  const STORAGE_KEY = "holoCommunityWords";
  const SHARED_SCRIPT_URL = (typeof COMMUNITY_CONFIG !== "undefined" && COMMUNITY_CONFIG.scriptUrl) || "";
  const renderedIds = new Set(); // dedupes a submitter's own optimistic node against that same entry coming back from the shared sheet

  function loadSaved() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (err) {
      return [];
    }
  }

  function persistSaved(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (err) {
      // Storage full/unavailable (private browsing, etc.) — the entry still
      // renders for this page view, it just won't survive a reload.
    }
  }

  const placed = []; // { x, y } of every node already on the field, for spacing new ones apart

  function pickLogo(avoid) {
    let src;
    do {
      src = LOGOS[Math.floor(Math.random() * LOGOS.length)];
    } while (LOGOS.length > 1 && src === avoid);
    return src;
  }

  function pickPosition() {
    let best = null;
    let bestScore = -Infinity;
    for (let i = 0; i < 24; i++) {
      const x = 8 + Math.random() * 84;
      const y = 14 + Math.random() * 76;
      let minDist = Infinity;
      for (const p of placed) {
        const d = Math.hypot(x - p.x, (y - p.y) * 1.4);
        if (d < minDist) minDist = d;
      }
      if (minDist > bestScore) {
        bestScore = minDist;
        best = { x, y };
      }
    }
    return best || { x: 50, y: 50 };
  }

  let lastLogo = null;

  function buildNode(entry) {
    return {
      id: entry.id || null,
      nickname: entry.nickname || "",
      word: entry.word,
      story: entry.story,
      logo: entry.logo,
      x: entry.x,
      y: entry.y,
      size: entry.size,
    };
  }

  function renderNode(node, { enter } = {}) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "community-node" + (enter ? " community-node--enter" : "");
    btn.style.left = node.x + "%";
    btn.style.top = node.y + "%";
    btn.style.setProperty("--node-size", node.size + "px");
    btn.setAttribute("aria-label", `${node.nickname || "익명"}의 단어: ${node.word}`);

    const img = document.createElement("img");
    img.className = "community-node__img";
    img.src = node.logo;
    img.alt = "";
    img.loading = "lazy";
    btn.appendChild(img);

    btn.__communityNode = node; // read back by the pointerup tap-check below (see the pointerdown listener's comment)
    btn.addEventListener("click", () => {
      // Real pointer-driven clicks are resolved in endPointer instead (see
      // its comment); this only ever fires for keyboard activation
      // (Enter/Space on a focused node), which has no pointer event to
      // intercept.
      if (dragMoved) return;
      if (!expanded) {
        setExpanded(true);
      } else {
        openWordModal(node);
      }
    });

    field.appendChild(btn);
    placed.push({ x: node.x, y: node.y });
    if (node.id) renderedIds.add(node.id);
    return btn;
  }

  /* Everything is drawn in one pass so the field never shows "just this
     browser's own 2 words" first and then pops in the rest. The last
     shared list is cached locally, so repeat visits render the full field
     instantly and only redraw if the sheet has actually changed. On a
     first visit (no cache) we wait for the sheet, with a timeout fallback
     so a dead backend never leaves the field empty. */
  const SHARED_CACHE_KEY = "holoCommunitySharedCache";
  const SHARED_TIMEOUT_MS = 8000;
  let renderedSignature = null;

  function entryKey(entry) {
    return entry.id || `${entry.word}|${entry.story}`;
  }

  function mergeEntries(shared) {
    const seen = new Set(shared.map(entryKey));
    return shared.concat(loadSaved().filter((e) => !seen.has(entryKey(e))));
  }

  function renderAll(list) {
    const signature = list.map(entryKey).join("\n");
    if (signature === renderedSignature) return;
    renderedSignature = signature;
    field.innerHTML = "";
    placed.length = 0;
    renderedIds.clear();
    list.forEach((entry) => {
      const node = buildNode(entry);
      renderNode(node);
      lastLogo = node.logo;
    });
  }

  function loadSharedCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(SHARED_CACHE_KEY) || "null");
      return Array.isArray(raw) ? raw : null;
    } catch (err) {
      return null;
    }
  }

  function saveSharedCache(list) {
    try {
      localStorage.setItem(SHARED_CACHE_KEY, JSON.stringify(list));
    } catch (err) {
      // Cache is only a speed-up; ignore storage failures.
    }
  }

  async function loadWords() {
    if (!SHARED_SCRIPT_URL) {
      renderAll(loadSaved());
      return;
    }

    const cached = loadSharedCache();
    let fallbackTimer = null;
    if (cached) {
      renderAll(mergeEntries(cached));
    } else {
      fallbackTimer = setTimeout(() => renderAll(loadSaved()), SHARED_TIMEOUT_MS);
    }

    try {
      const res = await fetch(SHARED_SCRIPT_URL, { cache: "no-store" });
      const list = await res.json();
      if (!Array.isArray(list)) throw new Error("bad payload");
      saveSharedCache(list);
      clearTimeout(fallbackTimer);
      renderAll(mergeEntries(list));
    } catch (err) {
      // Backend unreachable — show whatever we have right away.
      clearTimeout(fallbackTimer);
      if (!cached) renderAll(loadSaved());
    }
  }
  loadWords();

  /* ---------------------------------------------------------------------- */
  /* Pan + zoom — pointer events cover mouse drag, single-finger touch pan, */
  /* and (via the two-pointer branch) pinch zoom all through one code path. */
  /* The dashed grid lives on #community itself and never moves — only this */
  /* field transforms — so panning/zooming never reveals an edge: emptied   */
  /* space is just more of the same "fixed" background showing through.    */
  /* ---------------------------------------------------------------------- */
  const MIN_SCALE = 0.75;
  const MAX_SCALE = 2.4;
  let scale = 1;
  let tx = 0;
  let ty = 0;
  let dragMoved = false;

  function applyTransform() {
    field.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
  }

  function clampPan(x, y) {
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    const fw = vw * scale;
    const fh = vh * scale;
    const slackX = vw * 0.45;
    const slackY = vh * 0.45;
    const minX = Math.min(0, vw - fw) - slackX;
    const maxX = Math.max(0, vw - fw) + slackX;
    const minY = Math.min(0, vh - fh) - slackY;
    const maxY = Math.max(0, vh - fh) + slackY;
    return [Math.min(maxX, Math.max(minX, x)), Math.min(maxY, Math.max(minY, y))];
  }

  function zoomAt(px, py, nextScale) {
    nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, nextScale));
    const fx = (px - tx) / scale;
    const fy = (py - ty) / scale;
    scale = nextScale;
    const [cx, cy] = clampPan(px - fx * scale, py - fy * scale);
    tx = cx;
    ty = cy;
    applyTransform();
  }

  viewport.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * 0.0015);
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, scale * factor);
    },
    { passive: false }
  );

  const pointers = new Map();
  let dragStart = null; // { x, y, tx, ty } captured in page coordinates at the start of a single-finger pan
  let pinchStart = null; // { dist, scale } captured at the start of a two-finger pinch
  let downNode = null; // the .community-node (if any) under the pointer at pointerdown, for the tap-to-open check below

  function currentPoints() {
    return [...pointers.values()];
  }

  /* setPointerCapture (needed so a fast drag past the viewport's edge keeps
     delivering pointermove/up here instead of going silent) also redirects
     the native "click" that would otherwise follow a mouseup — including on
     a node button — away from its target, straight to the viewport. So a
     real click never reaches a node's own click listener (kept below only
     for keyboard activation via Enter/Space, which involves no pointer
     event at all); tapping a node to open its word has to be resolved here
     instead, from the pointerdown/up pair. */
  viewport.addEventListener("pointerdown", (e) => {
    viewport.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragMoved = false;
    if (pointers.size === 1) {
      dragStart = { x: e.clientX, y: e.clientY, tx, ty };
      downNode = e.target.closest(".community-node");
      viewport.classList.add("dragging");
    } else if (pointers.size === 2) {
      dragStart = null;
      const [a, b] = currentPoints();
      pinchStart = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale };
    }
  });

  viewport.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const rect = viewport.getBoundingClientRect();

    if (pointers.size === 2 && pinchStart) {
      const [a, b] = currentPoints();
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const midX = (a.x + b.x) / 2 - rect.left;
      const midY = (a.y + b.y) / 2 - rect.top;
      if (Math.abs(dist - pinchStart.dist) > 4) dragMoved = true;
      zoomAt(midX, midY, pinchStart.scale * (dist / pinchStart.dist));
      return;
    }

    if (pointers.size === 1 && dragStart) {
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      if (Math.hypot(dx, dy) > 4) dragMoved = true;
      const [cx, cy] = clampPan(dragStart.tx + dx, dragStart.ty + dy);
      tx = cx;
      ty = cy;
      applyTransform();
    }
  });

  function endPointer(e) {
    const wasSinglePointer = pointers.size === 1;
    pointers.delete(e.pointerId);
    viewport.classList.remove("dragging");

    if (e.type === "pointerup" && wasSinglePointer && pointers.size === 0 && !dragMoved) {
      if (downNode) {
        if (!expanded) {
          setExpanded(true);
        } else {
          openWordModal(downNode.__communityNode);
        }
      } else if (expanded) {
        setExpanded(false);
      }
    }

    if (pointers.size === 1) {
      const [p] = currentPoints();
      dragStart = { x: p.x, y: p.y, tx, ty };
      pinchStart = null;
      downNode = null;
    } else if (pointers.size === 0) {
      dragStart = null;
      pinchStart = null;
      downNode = null;
    }
  }

  viewport.addEventListener("pointerup", endPointer);
  viewport.addEventListener("pointercancel", endPointer);

  const zoomInBtn = document.getElementById("community-zoom-in");
  const zoomOutBtn = document.getElementById("community-zoom-out");
  if (zoomInBtn && zoomOutBtn) {
    zoomInBtn.addEventListener("click", () => {
      zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, scale * 1.35);
    });
    zoomOutBtn.addEventListener("click", () => {
      zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, scale / 1.35);
    });
  }

  /* ---------------------------------------------------------------------- */
  /* Expanded (fullscreen) view — tapping a planet, when not already        */
  /* expanded, swaps the bounded field for a fullscreen one (see            */
  /* .community--expanded in community.css); tapping empty space collapses  */
  /* back. A second tap on a planet while already expanded opens its word.  */
  /* ---------------------------------------------------------------------- */
  let expanded = false;
  function setExpanded(value) {
    if (expanded === value) return;
    expanded = value;
    section.classList.toggle("community--expanded", value);
    // First planet tap: move the CTA from under the intro text to the
    // bottom dock, where it then stays for the rest of the visit.
    if (value) {
      const ctaBtn = document.getElementById("community-cta");
      const dock = document.getElementById("community-cta-dock");
      if (ctaBtn && dock && ctaBtn.parentElement !== dock) dock.appendChild(ctaBtn);
    }
    const [cx, cy] = clampPan(tx, ty);
    tx = cx;
    ty = cy;
    applyTransform();
  }

  /* ---------------------------------------------------------------------- */
  /* Info ("i") dropdown — same open/close pattern as .work-info.            */
  /* ---------------------------------------------------------------------- */
  const info = document.getElementById("community-info");
  const infoToggle = document.getElementById("community-info-toggle");
  if (info && infoToggle) {
    infoToggle.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = info.classList.toggle("open");
      infoToggle.setAttribute("aria-expanded", open ? "true" : "false");
    });
    document.addEventListener("click", (e) => {
      if (info.classList.contains("open") && !info.contains(e.target)) {
        info.classList.remove("open");
        infoToggle.setAttribute("aria-expanded", "false");
      }
    });
  }

  /* ---------------------------------------------------------------------- */
  /* Word-detail modal — opened by clicking a planet node.                   */
  /* ---------------------------------------------------------------------- */
  const wordOverlay = document.getElementById("community-word-overlay");
  const wordModal = document.getElementById("community-word-modal");
  const wordClose = document.getElementById("community-word-close");
  const wordPlanet = document.getElementById("community-word-planet");
  const wordNickname = document.getElementById("community-word-nickname");
  const wordWord = document.getElementById("community-word-word");
  const wordStory = document.getElementById("community-word-story");

  function openWordModal(node) {
    wordPlanet.src = node.logo;
    wordNickname.textContent = node.nickname ? node.nickname : "익명";
    wordWord.textContent = node.word;
    wordStory.textContent = node.story;
    wordOverlay.classList.add("open");
    wordModal.classList.add("open");
  }

  function closeWordModal() {
    wordOverlay.classList.remove("open");
    wordModal.classList.remove("open");
  }

  wordClose.addEventListener("click", closeWordModal);
  wordOverlay.addEventListener("click", closeWordModal);

  /* ---------------------------------------------------------------------- */
  /* "나의 단어 남기기" form modal — submissions save to localStorage only   */
  /* (see file header), so they persist on a reload in this browser but     */
  /* never reach other visitors without a real backend.                     */
  /* ---------------------------------------------------------------------- */
  const cta = document.getElementById("community-cta");
  const formOverlay = document.getElementById("community-form-overlay");
  const formModal = document.getElementById("community-form-modal");
  const formClose = document.getElementById("community-form-close");
  const form = document.getElementById("community-form");
  const nicknameInput = document.getElementById("community-form-nickname");
  const wordInput = document.getElementById("community-form-word");
  const storyInput = document.getElementById("community-form-story");
  const countEl = document.getElementById("community-form-count");
  const statusEl = document.getElementById("community-form-status");

  function openFormModal() {
    statusEl.hidden = true;
    formOverlay.classList.add("open");
    formModal.classList.add("open");
    nicknameInput.focus();
  }

  function closeFormModal() {
    formOverlay.classList.remove("open");
    formModal.classList.remove("open");
  }

  cta.addEventListener("click", openFormModal);
  formClose.addEventListener("click", closeFormModal);
  formOverlay.addEventListener("click", closeFormModal);

  storyInput.addEventListener("input", () => {
    countEl.textContent = `${storyInput.value.length} / 300`;
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (wordModal.classList.contains("open")) closeWordModal();
    if (formModal.classList.contains("open")) closeFormModal();
    if (expanded) setExpanded(false);
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const word = wordInput.value.trim();
    const story = storyInput.value.trim();
    if (!word || !story) return;

    const nickname = nicknameInput.value.trim();
    const logo = pickLogo(lastLogo);
    lastLogo = logo;
    const pos = pickPosition();
    const node = buildNode({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      nickname,
      word,
      story,
      logo,
      x: pos.x,
      y: pos.y,
      size: 32 + Math.random() * 14,
    });

    const list = loadSaved();
    list.push(node);
    persistSaved(list);

    renderNode(node, { enter: true });

    if (SHARED_SCRIPT_URL) {
      const query = new URLSearchParams({
        action: "submit",
        id: node.id,
        nickname: node.nickname,
        word: node.word,
        story: node.story,
        logo: node.logo,
        x: node.x,
        y: node.y,
        size: node.size,
      });
      // Fire-and-forget: the node above already rendered for this visitor,
      // so a failed/offline write here just means other visitors won't see
      // it yet — nothing in this browser's own experience depends on it.
      fetch(`${SHARED_SCRIPT_URL}?${query.toString()}`, { cache: "no-store" }).catch(() => {});
    }

    form.reset();
    countEl.textContent = "0 / 300";
    statusEl.hidden = false;
    statusEl.textContent = "당신의 단어가 행성에 남겨졌어요.";
    setTimeout(closeFormModal, 900);
  });
})();
