import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.CRM_THREAD_BUILD === "1" ? {
    experimental: { workerThreads: true, webpackBuildWorker: false, cpus: 2 },
  } : {}),
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
