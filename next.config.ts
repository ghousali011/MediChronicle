export default {
  outputFileTracingIncludes: {
    "/api/*": ["./prisma/migrations/*/migration.sql"],
  },
  serverExternalPackages: ["@node-rs/argon2", "nodemailer"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: Object.entries({
          "Cache-Control": "private, no-store",
          "Referrer-Policy": "no-referrer",
          "X-Robots-Tag": "noindex, nofollow",
          "X-Frame-Options": "DENY",
          "X-Content-Type-Options": "nosniff",
          "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
        }).map(([key, value]) => ({ key, value })),
      },
    ];
  },
};
