import "../css/search.css";

function initMobileBookFilter() {
  const toggleBtn = document.querySelector("[data-book-filter-toggle]");
  const panel = document.getElementById("book-filter-panel");
  const chevron = document.querySelector("[data-book-filter-chevron]");
  if (!toggleBtn || !panel) return;

  let open = false;
  toggleBtn.addEventListener("click", () => {
    open = !open;
    toggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
    panel.classList.toggle("hidden", !open);
    if (chevron) {
      chevron.classList.toggle("rotate-180", open);
    }
  });
}

initMobileBookFilter();

const searchboxContainer = document.getElementById("searchbox");
const hitsContainer = document.getElementById("hits");
const statsContainer = document.getElementById("stats");
const workspace = document.querySelector(".search-workspace");

const staticForm = searchboxContainer?.querySelector(".ais-SearchBox-form") ?? null;
const staticInput = searchboxContainer?.querySelector(".ais-SearchBox-input") ?? null;
const staticReset = searchboxContainer?.querySelector(".ais-SearchBox-reset") ?? null;

let modulePromise = null;
let bootPromise = null;
let controller = null;
let pendingInteraction = null;

function loadSearchModule() {
  if (!modulePromise) {
    modulePromise = import("./search-instantsearch.js").catch((error) => {
      modulePromise = null;
      throw error;
    });
  }
  return modulePromise;
}

function preloadSearchModule() {
  if (controller || modulePromise) return;
  loadSearchModule().catch(() => {
    // Swallow prefetch errors; surface feedback if the user actually submits or clicks a chip.
  });
}

function showLoadError() {
  if (workspace) {
    workspace.dataset.hasError = "true";
  }
  if (statsContainer) {
    statsContainer.innerHTML =
      '<p class="ais-Stats-text">Unable to load search right now. Check your connection and try again.</p>';
  }
}

function clearLoadError() {
  if (workspace) {
    delete workspace.dataset.hasError;
  }
  if (statsContainer && !controller) {
    statsContainer.replaceChildren();
  }
}

function syncStaticResetVisibility() {
  if (!staticInput || !staticReset) return;
  staticReset.hidden = staticInput.value.length === 0;
}

function handleStaticFocusIn(event) {
  if (
    pendingInteraction?.focusIntent &&
    event.target !== pendingInteraction.triggerElement
  ) {
    pendingInteraction.focusIntent = null;
  }
}

function detachStaticListeners() {
  document.removeEventListener("focusin", handleStaticFocusIn);
  if (staticInput) {
    staticInput.removeEventListener("focus", preloadSearchModule);
    staticInput.removeEventListener("input", handleStaticInput);
  }
  if (staticForm) {
    staticForm.removeEventListener("submit", handleStaticSubmit);
    staticForm.removeEventListener("reset", handleStaticReset);
  }
  if (hitsContainer) {
    hitsContainer.removeEventListener("pointerenter", handleChipPointerEnter, true);
    hitsContainer.removeEventListener("click", handleStaticChipClick);
  }
}

function bootSearch(interaction = null) {
  if (interaction) {
    pendingInteraction = interaction;
  }

  if (controller) {
    if (pendingInteraction?.query) {
      controller.setQuery(pendingInteraction.query, pendingInteraction.focusIntent ?? null);
      pendingInteraction = null;
    }
    return Promise.resolve(controller);
  }

  if (bootPromise) {
    return bootPromise;
  }

  clearLoadError();

  bootPromise = loadSearchModule()
    .then(({ bootInstantSearch }) => {
      const latest = pendingInteraction;
      pendingInteraction = null;

      let initialQuery = latest?.query ?? "";
      let focusInput = latest?.focusInput ?? false;
      let selectionStart = latest?.selectionStart ?? null;
      let selectionEnd = latest?.selectionEnd ?? null;

      if (latest?.source === "form" && staticInput && staticInput.isConnected) {
        initialQuery = staticInput.value;
        focusInput = document.activeElement === staticInput || focusInput;
        selectionStart = staticInput.selectionStart;
        selectionEnd = staticInput.selectionEnd;
      }

      detachStaticListeners();
      controller = bootInstantSearch({
        initialQuery,
        focusInput,
        selectionStart,
        selectionEnd,
        focusIntent: latest?.focusIntent ?? null,
      });

      if (pendingInteraction?.query && pendingInteraction.query !== initialQuery) {
        controller.setQuery(pendingInteraction.query, pendingInteraction.focusIntent ?? null);
        pendingInteraction = null;
      }

      return controller;
    })
    .catch((error) => {
      pendingInteraction = null;
      console.error("Algolia search boot error", error);
      showLoadError();
      return null;
    })
    .finally(() => {
      bootPromise = null;
    });

  return bootPromise;
}

function handleStaticInput() {
  syncStaticResetVisibility();
  preloadSearchModule();
}

function handleStaticReset() {
  window.queueMicrotask(() => {
    syncStaticResetVisibility();
    staticInput?.focus();
  });
}

function handleStaticSubmit(event) {
  event.preventDefault();
  bootSearch({
    source: "form",
    query: staticInput?.value ?? "",
    focusInput: staticInput ? document.activeElement === staticInput : false,
    selectionStart: staticInput?.selectionStart ?? null,
    selectionEnd: staticInput?.selectionEnd ?? null,
  });
}

function handleChipPointerEnter(event) {
  if (event.target instanceof Element && event.target.closest(".suggestion-chip[data-query]")) {
    preloadSearchModule();
  }
}

function handleStaticChipClick(event) {
  const suggestionBtn =
    event.target instanceof Element ? event.target.closest(".suggestion-chip[data-query]") : null;
  if (!suggestionBtn) return;

  const nextQuery = suggestionBtn.getAttribute("data-query");
  if (!nextQuery) return;

  if (staticInput) {
    staticInput.value = nextQuery;
    syncStaticResetVisibility();
  }

  bootSearch({
    source: "chip",
    query: nextQuery,
    focusInput: false,
    focusIntent: {
      type: "suggestion-chip",
      expectedQuery: nextQuery,
    },
    triggerElement: suggestionBtn,
  });
}

const urlParams = new URLSearchParams(window.location.search);
const hasSearchParams =
  urlParams.has("q") || urlParams.has("book") || urlParams.has("page");

if (hasSearchParams) {
  const initialQueryParam = urlParams.get("q");
  if (initialQueryParam && staticInput) {
    staticInput.value = initialQueryParam;
    syncStaticResetVisibility();
  }
  bootSearch();
} else {
  document.addEventListener("focusin", handleStaticFocusIn);
  if (staticInput) {
    staticInput.addEventListener("focus", preloadSearchModule);
    staticInput.addEventListener("input", handleStaticInput);
  }
  if (staticForm) {
    staticForm.addEventListener("submit", handleStaticSubmit);
    staticForm.addEventListener("reset", handleStaticReset);
  }
  if (hitsContainer) {
    hitsContainer.addEventListener("pointerenter", handleChipPointerEnter, true);
    hitsContainer.addEventListener("click", handleStaticChipClick);
  }
}
