export default {
  serverExternalPackages: ["kuromoji"],
  allowedDevOrigins: ["127.0.0.1"],
  devIndicators: false,
  experimental: {
    // Avoid repeated page reloads after a dev-server restart (vercel/next.js#100251).
    turbopackFileSystemCacheForDev: false,
  },
};
