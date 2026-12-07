import { defineConfig } from "zotero-plugin-scaffold";
import pkg from "./package.json";

export default defineConfig({
  source: ["src", "addon"],
  dist: "build",
  name: pkg.config.addonName,
  id: pkg.config.addonID,
  namespace: pkg.config.addonRef,
  server: {
    asProxy: false,
  },

  build: {
    makeManifest: { enable: false },
    assets: ["addon/**/*.*"],
    define: {
      ...pkg.config,
      author: pkg.author,
      description: pkg.description,
      homepage: pkg.homepage,
      buildVersion: pkg.config.addonVersion,
      buildTime: "{{buildTime}}",
    },
    esbuildOptions: [
      {
        entryPoints: [
          { in: "src/index.ts", out: pkg.config.addonRef },
        ],
        define: {
          __env__: `"${process.env.NODE_ENV}"`,
        },
        bundle: true,
        target: "firefox115",
        outdir: "build/addon/chrome/content/scripts",
      },
    ],
    hooks: {
      // Local builds are installed from XPI; no update feed is published.
      "build:makeUpdateJSON": async ({ dist }) => {
        const { rm } = await import("node:fs/promises");
        await Promise.all(["update.json", "update-beta.json"].map(
          name => rm(`${dist}/${name}`, { force: true }),
        ));
      },
    },
  },
});
