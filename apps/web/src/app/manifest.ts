import type { MetadataRoute } from "next";

/** PWA manifest: the same app installs from the browser and is wrapped by Capacitor for Play Store. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SSC Ranker Pro",
    short_name: "Ranker Pro",
    start_url: "/app",
    display: "standalone",
    background_color: "#f8f7f5",
    theme_color: "#9b111e",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
