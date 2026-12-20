import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { setJellyfishFavicon } from "@/components/jellyfish/jellyfish";
import "./index.css";

setJellyfishFavicon();

// For whoever opens the developer tools.
console.info("Sidecar reads ~/.claude and nothing leaves this Mac. Every state, with sample sessions: /?demo");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
