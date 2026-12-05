import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CloudDock", short_name: "CloudDock", start_url: "/", display: "standalone",
    background_color: "#000000", theme_color: "#000000",
    icons: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }],
  };
}
