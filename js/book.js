/* Drives the Book tab: a closed-cover launch state that opens into a real
   page-flip viewer (StPageFlip — drag a corner to turn, like an actual book). */
document.addEventListener("DOMContentLoaded", () => {
  const launch = document.getElementById("book-cover-launch");
  const viewer = document.getElementById("book-viewer");
  const frame = document.getElementById("book-frame");
  const flipEl = document.getElementById("book-flip");
  const prevBtn = document.getElementById("book-prev");
  const nextBtn = document.getElementById("book-next");
  const progress = document.getElementById("book-progress");
  const resetBtn = document.getElementById("book-reset");
  const maskLeft = document.getElementById("book-mask-left");
  const maskRight = document.getElementById("book-mask-right");
  const progressForm = document.getElementById("book-progress-form");
  const progressInput = document.getElementById("book-progress-input");
  const progressTotal = document.getElementById("book-progress-total");
  const indexNav = document.getElementById("book-index");
  const indexMoreBtn = document.getElementById("book-index-more");

  if (!launch || !viewer || !flipEl) return;

  let pageFlip = null;

  /* StPageFlip has no lazy-loading of its own (loadFromImages/
     updateFromImages both synchronously kick off a `new Image()` fetch for
     every single href handed to it) — passing all 272 pages up front meant
     opening the book always triggered a ~10MB burst of requests before the
     reader could see anything. Instead: open with just enough pages for an
     immediate first look (front cover + ~5 entries' worth), then swap in
     the full set in the background (see ensureFullyLoaded) once that's
     rendered, or immediately if something needs a page beyond it. */
  const BOOK_INITIAL_PAGE_BUDGET = 24;
  let fullyLoaded = false;

  /* Quick-jump index above the book, entries 1–80: a button per entry
     number, 16 per row over 5 rows. Each jumps to that entry's actual page
     via BOOK_ENTRY_PAGES (see book-data.js) — entry number and BOOK_PAGES
     index diverge because a page can hold any collaborator's (R/S/J)
     drawing of that same entry, not one page per number. Built once up
     front since it doesn't depend on pageFlip existing yet — turnToPage()
     is only called on click. */
  const INDEX_COUNT = 80;
  const indexButtons = [];
  for (let n = 1; n <= INDEX_COUNT; n++) {
    const target = BOOK_ENTRY_PAGES[n];
    if (target === undefined) continue;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "book-index__link";
    btn.textContent = n;
    btn.addEventListener("click", () => {
      if (!pageFlip) return;
      ensureFullyLoaded();
      pageFlip.turnToPage(target);
      // Left focused, this and :focus-styled circles were rendering with a
      // stray gray fill that no CSS property (background, outline,
      // appearance...) traced back to — dropping focus once the click is
      // handled sidesteps it entirely; .active already carries the "this
      // is the current page" indicator, so focus isn't needed for that.
      btn.blur();
    });
    indexNav.appendChild(btn);
    indexButtons.push({ btn, page: target });
  }

  /* Mobile-only: the index starts clipped to 4 rows (see .book-index in
     style.css); this chevron toggles the rest open and shut — a no-op on
     desktop, where the index is never clipped in the first place. */
  indexMoreBtn.addEventListener("click", () => {
    const expanded = indexNav.classList.toggle("expanded");
    indexMoreBtn.classList.toggle("expanded", expanded);
  });

  /* In landscape (two-page spread), StPageFlip's getCurrentPageIndex()
     always reports the LEFT page of the current spread — so turning to an
     entry whose BOOK_ENTRY_PAGES page happens to be the RIGHT page of its
     pair landed one page short of what page===current expected, and that
     button's circle never lit up. showCover:true shows the front cover
     (page 0) alone, so interior spreads pair as (1,2), (3,4), (5,6)... —
     odd pages are always the left/current one, even pages the right one
     one page ahead. Normalizing both sides to their spread's left page
     before comparing fixes it regardless of which side of the pair either
     number falls on. */
  function spreadStart(page) {
    return page > 0 && page % 2 === 0 ? page - 1 : page;
  }

  function updateIndexActive(current) {
    const currentSpreadStart = spreadStart(current);
    indexButtons.forEach(({ btn, page }) => btn.classList.toggle("active", spreadStart(page) === currentSpreadStart));
  }

  /* Only matters in landscape (desktop/tablet, two-page spread) — there,
     StPageFlip renders the front/back cover alone on one half of the
     spread and leaves the other half blank. Clip that blank half out of
     the frame (see .book-frame__clip in style.css) so only the cover
     itself shows. In portrait (mobile, one page at a time — see
     usePortrait below) the cover is already a full "spread" on its own,
     so no masking is needed there. */
  function updateCoverMask() {
    const isLandscape = pageFlip.getOrientation() === "landscape";
    const collection = pageFlip.getPageCollection();
    const spread = collection.getSpread()[collection.getCurrentSpreadIndex()];
    const isSinglePage = spread.length === 1;
    frame.classList.toggle("book-frame--cover-front", isLandscape && isSinglePage && spread[0] === 0);
    frame.classList.toggle(
      "book-frame--cover-back",
      isLandscape && isSinglePage && spread[0] === pageFlip.getPageCount() - 1
    );
  }

  function updateControls() {
    const current = pageFlip.getCurrentPageIndex();
    const total = pageFlip.getPageCount();
    prevBtn.disabled = current === 0;
    nextBtn.disabled = current >= total - 1;
    progress.textContent = `${current + 1} / ${total}`;
    progressTotal.textContent = `/ ${total}`;
    progressInput.max = total;
    updateCoverMask();
    updateIndexActive(current);
    // Reading linearly toward the edge of the initial (small) page set —
    // load the rest now instead of waiting for flipNext() to hit a dead
    // end right at the boundary.
    if (!fullyLoaded && current >= BOOK_INITIAL_PAGE_BUDGET - 4) ensureFullyLoaded();
  }

  /* Swaps in every page (see BOOK_INITIAL_PAGE_BUDGET above), preserving
     whatever page is currently showing. Safe to call more than once or
     before pageFlip exists — a no-op past the first real call. */
  function ensureFullyLoaded() {
    if (fullyLoaded || !pageFlip) return;
    fullyLoaded = true;
    pageFlip.updateFromImages(BOOK_PAGES);
    updateControls();
  }

  /* Clicking the "N / total" label swaps it for a number input so you can
     jump straight to a page instead of stepping through one at a time. */
  function showJumpForm() {
    progressInput.value = pageFlip.getCurrentPageIndex() + 1;
    progress.hidden = true;
    progressForm.hidden = false;
    progressInput.focus();
    progressInput.select();
  }

  function hideJumpForm() {
    progressForm.hidden = true;
    progress.hidden = false;
  }

  progress.addEventListener("click", showJumpForm);

  progressForm.addEventListener("submit", (e) => {
    e.preventDefault();
    ensureFullyLoaded();
    const total = pageFlip.getPageCount();
    const target = Math.min(total, Math.max(1, parseInt(progressInput.value, 10) || 1));
    pageFlip.turnToPage(target - 1);
    hideJumpForm();
  });

  progressInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideJumpForm();
  });

  progressInput.addEventListener("blur", hideJumpForm);

  /* StPageFlip sizes its canvas's backing store to its CSS pixel size
     (see the library's resizeCanvas: canvas.width = computed CSS width),
     with no regard for devicePixelRatio — on any Retina/HiDPI screen the
     canvas is then upscaled by the browser and looks soft. Patching the
     canvas's own resizeCanvas to allocate a devicePixelRatio-scaled
     backing store (and scale the 2D context to match) fixes this at the
     source, for the initial render and every later resize alike, since
     the library always calls `this.resizeCanvas()` on itself. */
  function sharpenCanvas() {
    const ui = pageFlip.getUI();
    const canvas = ui.getCanvas();
    ui.resizeCanvas = () => {
      const dpr = window.devicePixelRatio || 1;
      const style = getComputedStyle(canvas);
      const cssWidth = parseInt(style.getPropertyValue("width"), 10);
      const cssHeight = parseInt(style.getPropertyValue("height"), 10);
      canvas.width = cssWidth * dpr;
      canvas.height = cssHeight * dpr;
      canvas.getContext("2d").scale(dpr, dpr);
    };
    ui.resizeCanvas();
  }

  /* StPageFlip's canvas renderer wipes every frame by filling the WHOLE
     canvas white (CanvasRender.clear). The canvas spans the full frame
     width, but on mobile the page is height-limited (.book-frame
     max-height) and so narrower than the canvas — leaving white bars on
     either side of the page. Clearing to transparent instead lets the
     dark page background show through there. */
  function transparentCanvasBackground() {
    const render = pageFlip.getRender();
    render.clear = function () {
      const ctx = this.ctx;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.restore();
    };
  }

  function initFlipbook() {
    if (pageFlip) return;
    pageFlip = new St.PageFlip(flipEl, {
      /* Matches the actual exported page images (pages-single/*.jpg are
         ~612x919, not the old 500x700) — StPageFlip fits each page to this
         aspect ratio inside its per-page box, so a mismatch here left a
         blank sliver down one side of every single page once portrait mode
         (see usePortrait below) started rendering pages at real size
         instead of squeezed two to a spread. */
      width: 612,
      height: 919,
      size: "stretch",
      /* minWidth/maxWidth are PER PAGE (a single page in portrait, one half
         of the spread in landscape) — usePortrait lets StPageFlip switch
         itself between the two based on available width: below 2x minWidth
         it drops to one page at a time (mobile — full-width, no more
         squeezing two half-size pages into a narrow screen), above that it
         stays a two-page spread (desktop, where .book-frame's own 680px
         cap is already well past this 520px threshold). */
      minWidth: 260,
      maxWidth: 680,
      minHeight: 126,
      maxHeight: 952,
      maxShadowOpacity: 0.5,
      showCover: true,
      usePortrait: true,
      mobileScrollSupport: false,
      flippingTime: 700,
    });
    pageFlip.loadFromImages(BOOK_PAGES.slice(0, BOOK_INITIAL_PAGE_BUDGET));
    // Must come after loadFromImages — that's where StPageFlip creates its renderer.
    transparentCanvasBackground();
    sharpenCanvas();
    pageFlip.on("flip", updateControls);
    pageFlip.on("changeOrientation", updateCoverMask);
    let resizeTimer;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        pageFlip.update();
        sharpenCanvas();
        pageFlip.turnToPage(pageFlip.getCurrentPageIndex());
      }, 150);
    });
    updateControls();
    pageFlip.turnToPage(0);

    /* StPageFlip measures its container once at construction — if that
       happens before the surrounding flex layout has settled (it does
       here, since .book-viewer is still display:none the instant this
       runs), the size it picks up is wrong and never gets reconsidered on
       its own. Forcing one more measurement pass on the next frame, once
       the real layout is in place, fixes the size without a visible
       flash. */
    requestAnimationFrame(() => {
      pageFlip.update();
      sharpenCanvas();
      pageFlip.turnToPage(pageFlip.getCurrentPageIndex());
    });

    /* Opportunistic background top-up, well after the first pages have had
       time to actually render — requestIdleCallback looked like the right
       tool here but fires almost immediately on a page this quiet (nothing
       else competing for the main thread), which defeated the point: it
       started the other ~250 requests before the visible page had even
       finished painting. A flat delay actually keeps them out of the way;
       updateControls' edge check (above) is the real safety net if a
       reader flips through the initial pages faster than this. */
    setTimeout(ensureFullyLoaded, 4000);
  }

  /* flipNext()/flipPrev() drive the same animated page-turn (curl + shadow)
     that dragging a corner does, so the buttons, the cover's blank-area
     click target, and the keyboard all trigger the real gesture instead of
     an instant cut. */
  prevBtn.addEventListener("click", () => pageFlip && pageFlip.flipPrev());
  nextBtn.addEventListener("click", () => pageFlip && pageFlip.flipNext());

  /* The masked blank half of a cover spread (see updateCoverMask) has no
     real page underneath for StPageFlip's own click-to-flip to react to —
     without this it just swallows the click and does nothing. It's only
     interactive while covering the front cover's left side or the back
     cover's right side, and on those spreads there's only one direction
     to go — forward off the front cover, back off the last page — so
     clicking it turns the page the same way clicking the cover itself does. */
  maskLeft.addEventListener("click", () => pageFlip && pageFlip.flipNext());
  maskRight.addEventListener("click", () => pageFlip && pageFlip.flipPrev());

  document.addEventListener("keydown", (e) => {
    if (!viewer.classList.contains("active") || !pageFlip) return;
    if (e.key === "ArrowLeft") pageFlip.flipPrev();
    if (e.key === "ArrowRight") pageFlip.flipNext();
  });

  function openViewer() {
    launch.hidden = true;
    viewer.classList.add("active");
    initFlipbook();
  }

  launch.addEventListener("click", openViewer);

  resetBtn.addEventListener("click", () => {
    viewer.classList.remove("active");
    launch.hidden = false;
    if (pageFlip) pageFlip.turnToPage(0);
  });

  /* Deep link from the sitewide search (see js/words.js's exact-title
     fallback) straight into one entry's page, e.g. book.html?entry=63 —
     opens the viewer itself rather than leaving it on the closed-cover
     launch state the visitor would otherwise have to click through. */
  const entryParam = parseInt(new URLSearchParams(location.search).get("entry"), 10);
  if (entryParam && BOOK_ENTRY_PAGES[entryParam] !== undefined) {
    openViewer();
    ensureFullyLoaded();
    pageFlip.turnToPage(BOOK_ENTRY_PAGES[entryParam]);
  }
});
