import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CloudNest", short_name: "CloudNest", start_url: "/", display: "standalone",
    background_color: "#000000", theme_color: "#000000",
    icons: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }],
  };
}
