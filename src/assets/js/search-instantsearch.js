import { liteClient as algoliasearch } from "algoliasearch/lite";
import instantsearch from "instantsearch.js";
import { history } from "instantsearch.js/es/lib/routers";
import { connectCurrentRefinements } from "instantsearch.js/es/connectors";
import {
  searchBox,
  hits,
  configure,
  pagination,
  refinementList,
  clearRefinements,
  stats,
} from "instantsearch.js/es/widgets";
import "../css/instantsearch-reset.css";

const {
  appId: APP_ID,
  searchOnlyApiKey: SEARCH_ONLY_API_KEY,
  indexName: INDEX_NAME,
  refinementAttribute: REFINEMENT_ATTRIBUTE,
} = __ALGOLIA_CONFIG__;

const SUGGESTED_QUERIES = [
  "conscious contact",
  "serenity",
  "willingness",
  "resentment",
  "amends",
  "humility",
  "gratitude",
  "fourth step",
];

let searchInstance = null;
let pendingFocusRestore = null;
const copyResetTimers = new WeakMap();

function buildCopyAriaLabel(book, page, action = "Copy") {
  const cleanBook = String(book ?? "").trim();
  const cleanPage = String(page ?? "").trim();

  if (cleanBook && cleanPage) {
    return `${action} passage from ${cleanBook}, page ${cleanPage}`;
  }
  if (cleanBook) {
    return `${action} passage from ${cleanBook}`;
  }
  if (cleanPage) {
    return `${action} passage from page ${cleanPage}`;
  }
  return action === "Copied" ? "Copied" : "Copy passage";
}

function isElementVisible(element) {
  return (
    element instanceof HTMLElement &&
    element.isConnected &&
    !element.hasAttribute("disabled") &&
    element.getClientRects().length > 0
  );
}

function isFocusLost() {
  const active = document.activeElement;
  if (!active || active === document.body || active === document.documentElement) {
    return true;
  }
  if (!active.isConnected) {
    return true;
  }
  return active instanceof Element && active.getClientRects().length === 0;
}

function findFirstVisible(selector, root = document) {
  const elements = root.querySelectorAll(selector);
  for (const element of elements) {
    if (isElementVisible(element)) {
      return element;
    }
  }
  return null;
}

function resolveFilterFallbackTarget() {
  const firstCheckbox = findFirstVisible(".ais-RefinementList-checkbox");
  if (firstCheckbox) return firstCheckbox;

  const mobileToggle = findFirstVisible('button[aria-controls="book-filter-panel"]');
  if (mobileToggle) return mobileToggle;

  return findFirstVisible("#searchbox .ais-SearchBox-input");
}

function createFocusCoordinator() {
  let pendingIntent = null;

  function resolveTarget(intent) {
    if (intent.type === "suggestion-chip") {
      return findFirstVisible("#searchbox .ais-SearchBox-input");
    }

    if (intent.type === "remove-refinement") {
      const activeFilters = document.querySelector(".search-active-filters");
      const remainingButtons = activeFilters
        ? Array.from(activeFilters.querySelectorAll(".ais-CurrentRefinements-delete")).filter(
            isElementVisible
          )
        : [];
      if (remainingButtons.length > 0) {
        const index = Math.min(intent.chipIndex ?? 0, remainingButtons.length - 1);
        return remainingButtons[Math.max(0, index)];
      }
      return resolveFilterFallbackTarget();
    }

    if (intent.type === "clear-refinements") {
      return resolveFilterFallbackTarget();
    }

    return null;
  }

  return {
    setIntent(intent) {
      pendingIntent = intent ? { ...intent } : null;
    },
    clear() {
      pendingIntent = null;
    },
    applyOnRender(currentQuery, status) {
      if (!pendingIntent) return;
      if (pendingIntent.expectedQuery && currentQuery !== pendingIntent.expectedQuery) {
        return;
      }

      const focusLost = isFocusLost();
      if (!focusLost) {
        if (status === "loading" || status === "stalled") {
          return;
        }
        pendingIntent = null;
        return;
      }

      const target = resolveTarget(pendingIntent);
      if (target && isElementVisible(target)) {
        pendingIntent = null;
        target.focus();
      } else if (status !== "loading" && status !== "stalled") {
        pendingIntent = null;
      }
    },
  };
}

const focusCoordinator = createFocusCoordinator();

function restoreInputFocus({ focusInput, selectionStart, selectionEnd }) {
  if (!focusInput) return;
  const input = document.querySelector("#searchbox .ais-SearchBox-input");
  if (!input) return;
  input.focus({ preventScroll: true });
  if (typeof selectionStart === "number" && typeof selectionEnd === "number") {
    try {
      input.setSelectionRange(selectionStart, selectionEnd);
    } catch {
      // Some input types/browsers reject setSelectionRange in edge states.
    }
  }
}

function createAccessibleCurrentRefinementsWidget(search) {
  let pendingChipFocus = null;
  let activeDeleteButton = null;
  let boundContainer = null;

  function clearPendingChipFocus() {
    pendingChipFocus = null;
    activeDeleteButton = null;
  }

  function handleExternalInteraction(event) {
    if (pendingChipFocus === null) return;
    const target = event.target;
    if (
      activeDeleteButton &&
      target instanceof Node &&
      activeDeleteButton.contains(target)
    ) {
      return;
    }
    clearPendingChipFocus();
  }

  const handleSearchError = () => {
    clearPendingChipFocus();
  };

  function resolveContainer(container) {
    if (typeof container === "string") {
      return document.querySelector(container);
    }
    return container instanceof Element ? container : null;
  }

  const renderCurrentRefinements = (renderOptions, isFirstRender) => {
    const { items, canRefine, widgetParams } = renderOptions;
    const container = resolveContainer(widgetParams.container);
    if (!container) return;

    if (isFirstRender) {
      boundContainer = container;
      document.addEventListener("pointerdown", handleExternalInteraction, true);
      document.addEventListener("focusin", handleExternalInteraction, true);
      search.on("error", handleSearchError);
    }

    const activeEl = document.activeElement;
    const preservedFocusLabel =
      pendingChipFocus === null &&
      activeEl instanceof HTMLButtonElement &&
      activeEl.classList.contains("ais-CurrentRefinements-delete") &&
      container.contains(activeEl)
        ? activeEl.getAttribute("aria-label")
        : null;

    const root = document.createElement("div");
    root.className = canRefine
      ? "ais-CurrentRefinements"
      : "ais-CurrentRefinements ais-CurrentRefinements--noRefinement";

    const list = document.createElement("ul");
    list.className = "ais-CurrentRefinements-list";

    let buttonIndex = 0;

    for (const item of items) {
      const listItem = document.createElement("li");
      listItem.className = "ais-CurrentRefinements-item";

      const labelSpan = document.createElement("span");
      labelSpan.className = "ais-CurrentRefinements-label";
      labelSpan.textContent = `${item.label}: `;
      listItem.appendChild(labelSpan);

      for (const refinement of item.refinements) {
        const categorySpan = document.createElement("span");
        categorySpan.className = "ais-CurrentRefinements-category";

        const categoryLabel = document.createElement("span");
        categoryLabel.className = "ais-CurrentRefinements-categoryLabel";
        categoryLabel.textContent = refinement.label;
        categorySpan.appendChild(categoryLabel);

        const currentButtonIndex = buttonIndex;
        buttonIndex += 1;

        const buttonLabel = `Remove ${refinement.label} filter`;
        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.className = "ais-CurrentRefinements-delete";
        deleteButton.setAttribute("aria-label", buttonLabel);

        const iconSpan = document.createElement("span");
        iconSpan.setAttribute("aria-hidden", "true");
        iconSpan.textContent = "✕";
        deleteButton.appendChild(iconSpan);

        deleteButton.addEventListener("click", (event) => {
          event.preventDefault();
          pendingChipFocus = {
            index: currentButtonIndex,
            label: buttonLabel,
          };
          activeDeleteButton = deleteButton;
          item.refine(refinement);
        });

        categorySpan.appendChild(deleteButton);
        listItem.appendChild(categorySpan);
      }

      list.appendChild(listItem);
    }

    root.appendChild(list);
    container.replaceChildren(root);

    const remainingButtons = Array.from(
      container.querySelectorAll(".ais-CurrentRefinements-delete")
    );

    if (!isFirstRender && pendingChipFocus !== null) {
      const stillPresent = remainingButtons.some(
        (btn) => btn.getAttribute("aria-label") === pendingChipFocus.label
      );
      if (!stillPresent) {
        const targetIndex = pendingChipFocus.index;
        clearPendingChipFocus();

        if (remainingButtons.length > 0) {
          const nextButton =
            remainingButtons[
              Math.min(targetIndex, remainingButtons.length - 1)
            ];
          nextButton.focus({ preventScroll: true });
        } else {
          const searchInput = document.querySelector(
            "#searchbox .ais-SearchBox-input"
          );
          searchInput?.focus({ preventScroll: true });
        }
      }
    } else if (preservedFocusLabel) {
      const matchingButton = remainingButtons.find(
        (btn) => btn.getAttribute("aria-label") === preservedFocusLabel
      );
      matchingButton?.focus({ preventScroll: true });
    }
  };

  const unmountCurrentRefinements = () => {
    clearPendingChipFocus();
    document.removeEventListener("pointerdown", handleExternalInteraction, true);
    document.removeEventListener("focusin", handleExternalInteraction, true);
    search.removeListener("error", handleSearchError);
    boundContainer?.replaceChildren();
    boundContainer = null;
  };

  return connectCurrentRefinements(
    renderCurrentRefinements,
    unmountCurrentRefinements
  );
}

function createSearchInstance() {
  const algoliaClient = algoliasearch(APP_ID, SEARCH_ONLY_API_KEY);

  const searchClient = {
    ...algoliaClient,
    search(requests) {
      const requestList = Array.isArray(requests)
        ? requests
        : (requests?.requests ?? []);
      if (
        requestList.length > 0 &&
        requestList.every((req) => !(req.params?.query ?? req.query))
      ) {
        return Promise.resolve({
          results: requestList.map(() => ({
            hits: [],
            nbHits: 0,
            nbPages: 0,
            page: 0,
            processingTimeMS: 0,
            hitsPerPage: 0,
            exhaustiveNbHits: false,
            query: "",
            params: "",
          })),
        });
      }

      return algoliaClient.search(requests);
    },
  };

  const search = instantsearch({
    indexName: INDEX_NAME,
    searchClient,
    insights: false,
    routing: {
      router: history({
        cleanUrlOnDispose: false,
        windowTitle({ query }) {
          return query
            ? `“${query}” - Search Recovery Literature - Conscious Contact`
            : "Search Recovery Literature - Conscious Contact";
        },
        createURL({ qsModule, routeState, location }) {
          const queryParameters = {};
          if (routeState.query) {
            queryParameters.q = routeState.query;
          }
          if (routeState.books && routeState.books.length > 0) {
            queryParameters.book = routeState.books;
          }
          if (routeState.page && routeState.page > 1) {
            queryParameters.page = routeState.page;
          }
          const queryString = qsModule.stringify(queryParameters, {
            addQueryPrefix: true,
            arrayFormat: "repeat",
          });
          return `${location.origin}${location.pathname}${queryString}`;
        },
        parseURL({ qsModule, location }) {
          const { q = "", book, page } = qsModule.parse(location.search.slice(1));
          const books = Array.isArray(book) ? book : book ? [book] : [];
          return {
            query: typeof q === "string" ? q : "",
            books: books.filter((item) => typeof item === "string" && item.length > 0),
            page: page ? Number(page) : undefined,
          };
        },
      }),
      stateMapping: {
        stateToRoute(uiState) {
          const indexUiState = uiState[INDEX_NAME] || {};
          return {
            query: indexUiState.query || "",
            books: indexUiState.refinementList?.[REFINEMENT_ATTRIBUTE] || [],
            page: indexUiState.page,
          };
        },
        routeToState(routeState) {
          const state = {};
          if (routeState.query) {
            state.query = routeState.query;
          }
          if (routeState.books && routeState.books.length > 0) {
            state.refinementList = {
              [REFINEMENT_ATTRIBUTE]: routeState.books,
            };
          }
          if (routeState.page && routeState.page > 1) {
            state.page = routeState.page;
          }
          return {
            [INDEX_NAME]: state,
          };
        },
      },
    },
  });

  search.addWidgets([
    searchBox({
      container: "#searchbox",
      placeholder: "Search a phrase, step, or theme…",
      searchAsYouType: false,
      autofocus: false,
      templates: {
        submit: ({ cssClasses }, { html }) => html`
          <span class="${cssClasses.submitIcon}">Search</span>
        `,
        reset: ({ cssClasses }, { html }) => html`
          <svg
            class="${cssClasses.resetIcon}"
            width="16"
            height="16"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <path stroke-linecap="round" d="M5 5l10 10M15 5 5 15" />
          </svg>
        `,
      },
    }),
    stats({
      container: "#stats",
      templates: {
        text(data, { html }) {
          if (!data.query) {
            return "";
          }
          const label = data.nbHits === 1 ? "passage" : "passages";
          return html`
            <span>
              <strong>${data.nbHits.toLocaleString()}</strong> ${label} for “${data.query}”
            </span>
          `;
        },
      },
    }),
    hits({
      container: "#hits",
      templates: {
        item: (hit, { html, components }) => html`
          <article class="hit-card">
            <header class="hit-card__header">
              <h2 class="hit-card__title">
                <cite>${hit.Book}</cite>
              </h2>
              <span class="hit-card__page">p. ${hit.Page}</span>
            </header>
            ${hit.Section
              ? html`<p class="hit-card__section">${hit.Section}</p>`
              : ""}
            <blockquote class="hit-card__quote">
              <p>${components.Highlight({ hit, attribute: "Content" })}</p>
            </blockquote>
            <footer class="hit-card__footer">
              <button
                type="button"
                class="hit-card__copy"
                aria-label="${buildCopyAriaLabel(hit.Book, hit.Page)}"
                data-copy-book="${hit.Book ?? ""}"
                data-copy-page="${hit.Page ?? ""}"
                data-copy-content="${hit.Content ?? ""}"
              >
                Copy passage
              </button>
            </footer>
          </article>
        `,
        empty: (results, { html }) => {
          if (!results.query) {
            return html`
              <div class="concordance-intro">
                <p class="concordance-intro__eyebrow">Recovery Literature Concordance</p>
                <h2 class="concordance-intro__title">
                  Search across Big Book, NA, and SA texts
                </h2>
                <p class="concordance-intro__body">
                  Enter a word or phrase above and press Enter, or begin with a theme below.
                </p>
                <div class="concordance-intro__chips">
                  ${SUGGESTED_QUERIES.map(
                    (term) => html`
                      <button
                        type="button"
                        class="suggestion-chip"
                        data-query="${term}"
                      >
                        ${term}
                      </button>
                    `
                  )}
                </div>
                <p class="concordance-intro__note">
                  Indexed literature includes texts from Alcoholics Anonymous, Narcotics
                  Anonymous, and Sexaholics Anonymous.
                </p>
              </div>
            `;
          }

          return html`
            <div class="concordance-empty">
              <h2 class="concordance-empty__title">
                No passages found for “${results.query}”
              </h2>
              <p class="concordance-empty__body">
                Try a shorter phrase, an alternate word form, or clear any active book filters.
              </p>
            </div>
          `;
        },
      },
    }),
    configure({
      hitsPerPage: 10,
    }),
    pagination({
      container: "#pagination",
      showFirst: false,
      showLast: false,
      padding: 2,
      templates: {
        previous: () => "Previous",
        next: () => "Next",
      },
    }),
    refinementList({
      container: "#refinement-list",
      attribute: REFINEMENT_ATTRIBUTE,
      limit: 20,
      sortBy: ["isRefined", "count:desc", "name:asc"],
    }),
    createAccessibleCurrentRefinementsWidget(search)({
      container: "#current-refinements",
      includedAttributes: [REFINEMENT_ATTRIBUTE],
      transformItems(items) {
        return items.map((item) => ({
          ...item,
          label: "Book",
        }));
      },
    }),
    clearRefinements({
      container: "#clear-refinements",
      includedAttributes: [REFINEMENT_ATTRIBUTE],
      templates: {
        resetLabel: () => "Clear filters",
      },
    }),
  ]);

  function enhanceSearchInput() {
    const form = document.querySelector("#searchbox .ais-SearchBox-form");
    if (form) {
      form.setAttribute("aria-label", "Search recovery literature");
    }

    const input = document.querySelector("#searchbox .ais-SearchBox-input");
    if (!input) return;
    input.setAttribute("enterkeyhint", "search");
    input.setAttribute("autocorrect", "off");
    input.setAttribute("autocapitalize", "none");
    input.setAttribute("spellcheck", "false");
    input.setAttribute("aria-label", "Search 12-step literature");
  }

  function syncWorkspaceState() {
    const workspace = document.querySelector(".search-workspace");
    const indexState = search.renderState[INDEX_NAME];
    if (!workspace || !indexState) return;

    const query = indexState.searchBox?.query || "";
    const hasFacets = (indexState.refinementList?.[REFINEMENT_ATTRIBUTE]?.items?.length ?? 0) > 0;
    const activeCount =
      indexState.currentRefinements?.items?.reduce(
        (sum, item) => sum + item.refinements.length,
        0
      ) ?? 0;

    delete workspace.dataset.hasError;
    workspace.dataset.hasQuery = query.length > 0 ? "true" : "false";
    workspace.dataset.hasFacets = hasFacets ? "true" : "false";

    const countBadge = document.getElementById("mobile-filter-count");
    if (countBadge) {
      if (activeCount > 0) {
        countBadge.textContent = String(activeCount);
        countBadge.classList.remove("hidden");
      } else {
        countBadge.textContent = "";
        countBadge.classList.add("hidden");
      }
    }
  }

  search.on("render", () => {
    enhanceSearchInput();
    syncWorkspaceState();
    const currentQuery = search.renderState[INDEX_NAME]?.searchBox?.query || "";
    if (pendingFocusRestore) {
      const expectedQuery = pendingFocusRestore.expectedQuery;
      if (!expectedQuery || currentQuery === expectedQuery) {
        const toRestore = pendingFocusRestore;
        pendingFocusRestore = null;
        restoreInputFocus(toRestore);
      }
    }
    focusCoordinator.applyOnRender(currentQuery, search.status);
  });

  search.on("error", () => {
    focusCoordinator.clear();
  });

  document.addEventListener("focusin", () => {
    focusCoordinator.clear();
  });

  const activeFilters = document.querySelector(".search-active-filters");
  if (activeFilters) {
    activeFilters.addEventListener(
      "click",
      (event) => {
        if (!(event.target instanceof Element)) return;

        const deleteBtn = event.target.closest(".ais-CurrentRefinements-delete");
        if (deleteBtn) {
          const deleteButtons = Array.from(
            activeFilters.querySelectorAll(".ais-CurrentRefinements-delete")
          );
          const chipIndex = deleteButtons.indexOf(deleteBtn);
          focusCoordinator.setIntent({
            type: "remove-refinement",
            chipIndex: chipIndex >= 0 ? chipIndex : 0,
          });
          return;
        }

        const clearBtn = event.target.closest(".ais-ClearRefinements-button");
        if (
          clearBtn &&
          !clearBtn.hasAttribute("disabled") &&
          !clearBtn.classList.contains("ais-ClearRefinements-button--disabled")
        ) {
          focusCoordinator.setIntent({ type: "clear-refinements" });
        }
      },
      true
    );
  }

  const hitsContainer = document.getElementById("hits");
  const copyStatus = document.getElementById("copy-status");

  if (hitsContainer) {
    hitsContainer.addEventListener("click", async (event) => {
      const suggestionBtn = event.target.closest("[data-query]");
      if (suggestionBtn) {
        const nextQuery = suggestionBtn.getAttribute("data-query");
        if (nextQuery) {
          focusCoordinator.setIntent({
            type: "suggestion-chip",
            expectedQuery: nextQuery,
          });
          search.setUiState((prev) => ({
            ...prev,
            [INDEX_NAME]: {
              ...(prev[INDEX_NAME] || {}),
              query: nextQuery,
              page: 1,
            },
          }));
        }
        return;
      }

      const copyBtn = event.target.closest("[data-copy-content]");
      if (copyBtn) {
        const content = copyBtn.getAttribute("data-copy-content") || "";
        const book = copyBtn.getAttribute("data-copy-book") || "";
        const page = copyBtn.getAttribute("data-copy-page") || "";
        const citation = page ? `${book}, p. ${page}` : book;
        const formatted = `“${content}”\n— ${citation}`;

        try {
          await navigator.clipboard.writeText(formatted);
          const existingTimer = copyResetTimers.get(copyBtn);
          if (existingTimer) {
            window.clearTimeout(existingTimer);
          }
          copyBtn.textContent = "Copied";
          copyBtn.setAttribute("aria-label", buildCopyAriaLabel(book, page, "Copied"));
          copyBtn.dataset.copied = "true";
          if (copyStatus) {
            copyStatus.textContent = `Copied passage from ${citation}.`;
          }
          const timerId = window.setTimeout(() => {
            copyResetTimers.delete(copyBtn);
            copyBtn.textContent = "Copy passage";
            copyBtn.setAttribute("aria-label", buildCopyAriaLabel(book, page, "Copy"));
            delete copyBtn.dataset.copied;
          }, 2000);
          copyResetTimers.set(copyBtn, timerId);
        } catch {
          if (copyStatus) {
            copyStatus.textContent = "Unable to copy passage to clipboard.";
          }
        }
      }
    });
  }

  return search;
}

function setQuery(query, focusIntent = null) {
  if (!searchInstance) return;
  if (focusIntent) {
    focusCoordinator.setIntent(focusIntent);
  }
  searchInstance.setUiState((prev) => ({
    ...prev,
    [INDEX_NAME]: {
      ...(prev[INDEX_NAME] || {}),
      query,
      page: 1,
    },
  }));
}

export function bootInstantSearch(options = {}) {
  const initialQuery =
    typeof options.initialQuery === "string" ? options.initialQuery : "";

  if (options.focusInput) {
    pendingFocusRestore = {
      focusInput: true,
      selectionStart: options.selectionStart,
      selectionEnd: options.selectionEnd,
      expectedQuery: initialQuery,
    };
  }

  if (options.focusIntent) {
    focusCoordinator.setIntent(options.focusIntent);
  }

  if (!searchInstance) {
    const searchboxEl = document.getElementById("searchbox");
    const hitsEl = document.getElementById("hits");
    const statsEl = document.getElementById("stats");
    const workspace = document.querySelector(".search-workspace");

    if (workspace) {
      delete workspace.dataset.hasError;
    }
    if (searchboxEl) {
      searchboxEl.replaceChildren();
    }
    if (hitsEl) {
      hitsEl.replaceChildren();
    }
    if (statsEl) {
      statsEl.replaceChildren();
    }

    searchInstance = createSearchInstance();
    searchInstance.start();
  }

  if (initialQuery.length > 0) {
    setQuery(initialQuery);
  }

  return { setQuery };
}
