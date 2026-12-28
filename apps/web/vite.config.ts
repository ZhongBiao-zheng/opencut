import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import wasm from "vite-plugin-wasm";

export default defineConfig({
	base: "./",
	publicDir: "public",
	plugins: [wasm(), react()],
	worker: {
		format: "es",
		plugins: () => [wasm()],
	},
	resolve: {
		alias: [
			{
				find: /^next\/navigation$/,
				replacement: path.resolve(
					__dirname,
					"src/embed/shims/next-navigation.tsx",
				),
			},
			{
				find: /^next\/link$/,
				replacement: path.resolve(__dirname, "src/embed/shims/next-link.tsx"),
			},
			{
				find: /^next\/image$/,
				replacement: path.resolve(__dirname, "src/embed/shims/next-image.tsx"),
			},
			{
				find: /^next-themes$/,
				replacement: path.resolve(__dirname, "src/embed/shims/next-themes.tsx"),
			},
			{
				find: /^@\/env\/web$/,
				replacement: path.resolve(__dirname, "src/embed/shims/env-web.ts"),
			},
			{
				find: "@",
				replacement: path.resolve(__dirname, "src"),
			},
		],
	},
	define: {
		"process.env.NODE_ENV": JSON.stringify("production"),
	},
	build: {
		outDir: "dist-embed",
		emptyOutDir: true,
		target: "es2022",
		sourcemap: false,
	},
});
