export default () => ({
  algoliaAppId: (process.env.ALGOLIA_APP_ID ?? "").trim().toLowerCase(),
  siteName: "Conscious Contact",
  siteUrl: "https://conscious.contact",
  description: "A literature concordance for those working the 12 steps.",
  email: "hello@conscious.contact",
  ogImage: "/og-image.jpg",
  ogImageWidth: 1920,
  ogImageHeight: 1281,
  ogImageAlt: "Conscious Contact — 12-step recovery literature concordance",
  logo: "/apple-touch-icon.png",
  logoWidth: 180,
  logoHeight: 180,
});
