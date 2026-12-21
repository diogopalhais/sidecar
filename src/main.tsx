import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
// The wordmark's pixel type, bundled so it works offline.
import "@fontsource/pixelify-sans/latin-600.css";
import "./index.css";

// The app was first Sidecar, then Collie, and kept folds and open panels under
// "sidecar." and "collie." keys. Move them once, so they stay as they were.
for (const key of Object.keys(localStorage)) {
  const old = ["collie.", "sidecar."].find((prefix) => key.startsWith(prefix));
  if (!old) continue;
  const next = `ward.${key.slice(old.length)}`;
  if (localStorage.getItem(next) === null) localStorage.setItem(next, localStorage.getItem(key) ?? "");
  localStorage.removeItem(key);
}

// For whoever opens the developer tools.
console.info("Ward reads ~/.claude and nothing leaves this Mac. Every state, with sample sessions: /?demo");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
