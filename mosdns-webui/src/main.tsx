import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import ToastContainer from "./components/ui/ToastContainer";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
    <ToastContainer />
  </StrictMode>,
);
