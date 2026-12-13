import { liteClient as algoliasearch } from "algoliasearch/lite";
import instantsearch from "instantsearch.js";
import {
  searchBox,
  hits,
  configure,
  pagination,
  refinementList,
  currentRefinements,
} from "instantsearch.js/es/widgets";
import Alpine from "@alpinejs/csp";
import "../css/search.css";

const {
  appId: APP_ID,
  searchOnlyApiKey: SEARCH_ONLY_API_KEY,
  indexName: INDEX_NAME,
  refinementAttribute: REFINEMENT_ATTRIBUTE,
} = __ALGOLIA_CONFIG__;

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
});

search.addWidgets([
  searchBox({
    container: "#searchbox",
    placeholder: "Search 12-step literature",
    searchAsYouType: false,
    autofocus: true,
  }),
  hits({
    container: "#hits",
    templates: {
      item: (hit, { html, components }) => html`
        <li class="">
          <h2 class="text-lg mb-1 font-bold">${hit.Book}, page ${hit.Page}</h2>
          <h3 class="text-xs mb-2 uppercase font-bold">${hit.Section}</h3>
          <p>${components.Highlight({ hit, attribute: "Content" })}</p>
        </li>
      `,
    },
  }),
  configure({
    hitsPerPage: 10,
  }),
  pagination({
    container: "#pagination",
    showFirst: false,
    showLast: false,
  }),
  refinementList({
    container: "#refinement-list",
    attribute: REFINEMENT_ATTRIBUTE,
  }),
  currentRefinements({
    container: "#current-refinements",
  }),
]);

try {
  window.Alpine = Alpine;
  Alpine.data("bookFilter", () => ({
    open: true,
    toggle() {
      this.open = !this.open;
    },
    get panelClass() {
      return this.open ? "" : "hidden";
    },
  }));
  Alpine.start();
} catch (error) {
  console.error("Alpinejs start error", error);
}

try {
  search.start();
} catch (error) {
  console.error("Algolia search boot error", error);
}
