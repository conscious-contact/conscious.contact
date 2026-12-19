import { liteClient as algoliasearch } from "algoliasearch/lite";
import instantsearch from "instantsearch.js";
import { history } from "instantsearch.js/es/lib/routers";
import { connectPagination } from "instantsearch.js/es/connectors";
import {
  searchBox,
  hits,
  configure,
  refinementList,
  currentRefinements,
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

function resolveContainer(container) {
  return typeof container === "string"
    ? document.querySelector(container)
    : container;
}

function createDisabledPaginationButton(label) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ais-Pagination-link";
  button.disabled = true;
  button.textContent = label;
  return button;
}

function createPaginationLink({
  label,
  page,
  currentRefinement,
  createURL,
  refine,
  ariaLabel,
  isCurrent = false,
}) {
  const link = document.createElement("a");
  link.className = "ais-Pagination-link";
  link.href = createURL(page);
  link.textContent = label;
  if (ariaLabel) {
    link.setAttribute("aria-label", ariaLabel);
  }
  if (isCurrent) {
    link.setAttribute("aria-current", "page");
  }
  link.addEventListener("click", (event) => {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    if (page !== currentRefinement) {
      refine(page);
    }
  });
  return link;
}

const accessiblePagination = connectPagination(
  (renderOptions) => {
    const {
      pages,
      currentRefinement,
      isFirstPage,
      isLastPage,
      canRefine,
      refine,
      createURL,
      widgetParams,
    } = renderOptions;

    const container = resolveContainer(widgetParams.container);
    if (!container) return;

    container.hidden = !canRefine;
    if (!canRefine) {
      container.replaceChildren();
      return;
    }

    const list = document.createElement("ul");
    list.className = "ais-Pagination-list";

    const prevItem = document.createElement("li");
    prevItem.className = isFirstPage
      ? "ais-Pagination-item ais-Pagination-item--previousPage ais-Pagination-item--disabled"
      : "ais-Pagination-item ais-Pagination-item--previousPage";
    prevItem.appendChild(
      isFirstPage
        ? createDisabledPaginationButton("Previous")
        : createPaginationLink({
            label: "Previous",
            page: currentRefinement - 1,
            currentRefinement,
            createURL,
            refine,
          })
    );
    list.appendChild(prevItem);

    for (const page of pages) {
      const isCurrent = page === currentRefinement;
      const item = document.createElement("li");
      item.className = isCurrent
        ? "ais-Pagination-item ais-Pagination-item--page ais-Pagination-item--selected"
        : "ais-Pagination-item ais-Pagination-item--page";
      item.appendChild(
        createPaginationLink({
          label: String(page + 1),
          page,
          currentRefinement,
          createURL,
          refine,
          ariaLabel: `Page ${page + 1}`,
          isCurrent,
        })
      );
      list.appendChild(item);
    }

    const nextItem = document.createElement("li");
    nextItem.className = isLastPage
      ? "ais-Pagination-item ais-Pagination-item--nextPage ais-Pagination-item--disabled"
      : "ais-Pagination-item ais-Pagination-item--nextPage";
    nextItem.appendChild(
      isLastPage
        ? createDisabledPaginationButton("Next")
        : createPaginationLink({
            label: "Next",
            page: currentRefinement + 1,
            currentRefinement,
            createURL,
            refine,
          })
    );
    list.appendChild(nextItem);

    container.replaceChildren(list);
  },
  ({ widgetParams }) => {
    const container = resolveContainer(widgetParams.container);
    if (!container) return;
    container.hidden = true;
    container.replaceChildren();
  }
);

function createSearchInstance(initialQuery = "") {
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
      autofocus: !initialQuery,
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
    accessiblePagination({
      container: "#pagination",
      padding: 2,
    }),
    refinementList({
      container: "#refinement-list",
      attribute: REFINEMENT_ATTRIBUTE,
      limit: 20,
      sortBy: ["isRefined", "count:desc", "name:asc"],
    }),
    currentRefinements({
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
    if (pendingFocusRestore) {
      const expectedQuery = pendingFocusRestore.expectedQuery;
      const currentQuery = search.renderState[INDEX_NAME]?.searchBox?.query || "";
      if (!expectedQuery || currentQuery === expectedQuery) {
        const toRestore = pendingFocusRestore;
        pendingFocusRestore = null;
        restoreInputFocus(toRestore);
      }
    }
  });

  const hitsContainer = document.getElementById("hits");
  const copyStatus = document.getElementById("copy-status");

  if (hitsContainer) {
    hitsContainer.addEventListener("click", async (event) => {
      const suggestionBtn = event.target.closest("[data-query]");
      if (suggestionBtn) {
        const nextQuery = suggestionBtn.getAttribute("data-query");
        if (nextQuery) {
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
          copyBtn.textContent = "Copied";
          copyBtn.dataset.copied = "true";
          if (copyStatus) {
            copyStatus.textContent = `Copied passage from ${citation}.`;
          }
          window.setTimeout(() => {
            copyBtn.textContent = "Copy passage";
            delete copyBtn.dataset.copied;
          }, 2000);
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

function setQuery(query) {
  if (!searchInstance) return;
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

    searchInstance = createSearchInstance(initialQuery);
    searchInstance.start();
  }

  if (initialQuery.length > 0) {
    setQuery(initialQuery);
  }

  return { setQuery };
}
