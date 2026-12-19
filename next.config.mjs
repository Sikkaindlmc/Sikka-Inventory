/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/downloads/:file([^/]+\\.apk)",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "X-Content-Type-Options", value: "nosniff" }
        ]
      }
    ];
  },
  experimental: {
    serverActions: { bodySizeLimit: "2mb" },
    serverComponentsExternalPackages: ["pdfkit"],
    outputFileTracingIncludes: {
      "/api/reports/stack-card/pdf": [
        "./public/fonts/Kalam-Regular.ttf",
        "./node_modules/pdfkit/js/standard-fonts/**/*",
        "./node_modules/pdfkit/js/data/**/*"
      ],
      "/api/stack-cards/[id]/pdf": [
        "./public/fonts/Kalam-Regular.ttf",
        "./node_modules/pdfkit/js/standard-fonts/**/*",
        "./node_modules/pdfkit/js/data/**/*"
      ]
    }
  }
};

export default nextConfig;
