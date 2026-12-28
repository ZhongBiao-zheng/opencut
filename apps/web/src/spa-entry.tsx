import React from "react";
import { createRoot } from "react-dom/client";
import "./app/globals.css";
import { initCobrushThemeSync } from "@/embed/cobrush-theme";
import { SpaEditorApp } from "@/embed/spa-app";

initCobrushThemeSync();

const rootEl = document.getElementById("root");
if (!rootEl) {
	throw new Error("Missing #root container");
}

createRoot(rootEl).render(
	<React.StrictMode>
		<SpaEditorApp />
	</React.StrictMode>,
);
