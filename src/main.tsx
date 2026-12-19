import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { setJellyfishFavicon } from "@/components/jellyfish/jellyfish";
import "./index.css";

setJellyfishFavicon();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
