import type { NextConfig } from "next";

// The browser only talks to the Next.js origin. These rewrites proxy API
// traffic to Express so Better Auth cookies stay first-party.
const apiOrigin = (process.env.API_ORIGIN ?? "http://localhost:4000").replace(
  /\/$/,
  "",
);

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      {
        source: "/api/auth/:path*",
        destination: `${apiOrigin}/api/auth/:path*`,
      },
      {
        source: "/api/v1/:path*",
        destination: `${apiOrigin}/api/v1/:path*`,
      },
      {
        source: "/api/payments/:path*",
        destination: `${apiOrigin}/api/payments/:path*`,
      },
    ];
  },
};

export default nextConfig;
