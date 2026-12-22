import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MediChronicle",
    short_name: "MediChronicle",
    start_url: "/",
    display: "standalone",
    theme_color: "#006e69",
    background_color: "#f4f8f9",
    icons: [192, 512].map((n) => ({
      src: "/icon-" + n + ".png",
      sizes: n + "x" + n,
      type: "image/png",
    })),
  };
}
