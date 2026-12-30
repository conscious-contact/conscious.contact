import "dotenv/config";
import EleventyVitePlugin from "@11ty/eleventy-plugin-vite";
import tailwindcss from "@tailwindcss/vite";

export default function (eleventyConfig) {
  eleventyConfig.addPassthroughCopy("src/assets");
  eleventyConfig.addPassthroughCopy({
    "src/robots.txt": "public/robots.txt",
    "src/sitemap.xml": "public/sitemap.xml",
    "src/_headers": "public/_headers",
    "src/_redirects": "public/_redirects",
    "src/favicon.ico": "public/favicon.ico",
    "src/favicon.svg": "public/favicon.svg",
    "src/apple-touch-icon.png": "public/apple-touch-icon.png",
    "src/assets/img/header.jpg": "public/og-image.jpg",
  });

  eleventyConfig.addPlugin(EleventyVitePlugin, {
    tempFolderName: ".11ty-vite",
    viteOptions: {
      appType: "mpa",
      plugins: [tailwindcss()],
      define: {
        __ALGOLIA_CONFIG__: JSON.stringify({
          appId: process.env.ALGOLIA_APP_ID ?? "",
          searchOnlyApiKey: process.env.ALGOLIA_SEARCH_ONLY_API_KEY ?? "",
          indexName: process.env.ALGOLIA_INDEX_NAME ?? "",
          refinementAttribute: process.env.ALGOLIA_REFINEMENT_ATTRIBUTE ?? "Book",
        }),
      },
    },
  });

  return {
    dir: {
      input: "src",
      data: "_data",
      includes: "_includes",
      layouts: "_layouts",
    },
  };
}
