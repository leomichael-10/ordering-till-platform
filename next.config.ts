import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Always send metadata inside <head>. Next can otherwise stream it into <body>, where Chrome
  // ignores <link rel="manifest">, so a business's app could not be installed.
  htmlLimitedBots: /.*/,
};

export default nextConfig;
