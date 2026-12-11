import { defineConfig } from "vite";
export default defineConfig({
  base: "./",
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          terminal: ["@xterm/xterm", "@xterm/addon-fit", "@xterm/addon-search", "@xterm/addon-webgl", "@xterm/addon-web-links", "@xterm/addon-unicode11", "@xterm/addon-clipboard"],
          react: ["react", "react-dom"],
        },
      },
    },
  },
});
