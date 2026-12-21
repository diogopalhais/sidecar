import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { setJellyfishFavicon } from "@/components/jellyfish/jellyfish";
import "./index.css";

setJellyfishFavicon();

// Before the rename the app was Sidecar, and kept folds and open panels under
// "sidecar." keys. Move them once, so they stay as they were.
for (const key of Object.keys(localStorage)) {
  if (!key.startsWith("sidecar.")) continue;
  const next = `collie.${key.slice("sidecar.".length)}`;
  if (localStorage.getItem(next) === null) localStorage.setItem(next, localStorage.getItem(key) ?? "");
  localStorage.removeItem(key);
}

// For whoever opens the developer tools.
console.info("Collie reads ~/.claude and nothing leaves this Mac. Every state, with sample sessions: /?demo");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
