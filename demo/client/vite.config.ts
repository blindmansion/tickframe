import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

const tickframePath = path.resolve(__dirname, "../../tickframe");
const gamesPath = path.resolve(__dirname, "../games");
const serverPath = path.resolve(__dirname, "../server/src");

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      // tickframe and its submodules
      { find: /^tickframe\/browser$/, replacement: path.join(tickframePath, "browser/index.ts") },
      { find: /^tickframe\/server$/, replacement: path.join(tickframePath, "server/index.ts") },
      { find: /^tickframe$/, replacement: path.join(tickframePath, "index.ts") },
      // Demo packages
      { find: /^@demo\/games\/(.*)$/, replacement: path.join(gamesPath, "$1") },
      { find: /^@demo\/games$/, replacement: path.join(gamesPath, "index.ts") },
      { find: /^@demo\/server$/, replacement: path.join(serverPath, "index.ts") },
    ],
    // Dedupe React to the client's version
    dedupe: ["react", "react-dom"],
  },
});
