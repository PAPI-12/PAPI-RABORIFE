import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Self-hosted @font-face declarations first, so the entry stylesheet that
// follows already knows every family the site sets. See styles/fonts.css.
import "./styles/fonts.css";
import "./index.css";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode><App /></StrictMode>
);
