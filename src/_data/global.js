export default () => ({
  algoliaAppId: (process.env.ALGOLIA_APP_ID ?? "").trim().toLowerCase(),
});
