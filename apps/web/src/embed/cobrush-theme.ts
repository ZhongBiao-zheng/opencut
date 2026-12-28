export interface CobrushThemePayload {
	dark?: boolean;
	cssVars?: Record<string, string>;
}

declare global {
	interface Window {
		__cobrushInitialTheme?: CobrushThemePayload;
	}
}

type ThemeMode = "dark" | "light";

const DARK_DEFAULTS = {
	bg: "#0a0a0b",
	panel: "#111113",
	card: "#18181b",
	fg: "#f4f4f5",
	muted: "#a1a1aa",
	subtle: "#27272a",
	border: "#27272a",
	primary: "#d4f53c",
	primaryFg: "#09090b",
} as const;

const LIGHT_DEFAULTS = {
	bg: "#f2f2f3",
	panel: "#ffffff",
	card: "#f4f4f5",
	fg: "#18181b",
	muted: "#71717a",
	subtle: "#e4e4e7",
	border: "#e4e4e7",
	primary: "#18181b",
	primaryFg: "#ffffff",
} as const;

let currentMode: ThemeMode = "dark";
let lastCssVars: Record<string, string> = {};
const listeners = new Set<() => void>();

function normalizeCssVarMap(
	raw?: Record<string, string>,
): Record<string, string> {
	if (!raw || typeof raw !== "object") return {};
	const normalized: Record<string, string> = {};
	for (const [key, value] of Object.entries(raw)) {
		if (typeof value !== "string" || !value.trim()) continue;
		const varName = key.startsWith("--") ? key : `--${key}`;
		normalized[varName] = value.trim();
	}
	return normalized;
}

export function getCurrentThemeMode(): ThemeMode {
	return currentMode;
}

export function subscribeCobrushTheme(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function applyCobrushTheme(payload: CobrushThemePayload): void {
	if (typeof document === "undefined") return;

	const isDark =
		typeof payload.dark === "boolean"
			? payload.dark
			: currentMode === "dark";
	currentMode = isDark ? "dark" : "light";

	const incoming = normalizeCssVarMap(payload.cssVars);
	if (Object.keys(incoming).length > 0) {
		lastCssVars = { ...lastCssVars, ...incoming };
	}

	const defaults = isDark ? DARK_DEFAULTS : LIGHT_DEFAULTS;
	const vars = payload.cssVars ? incoming : {};
	const pick = (name: string, fallback: string): string =>
		vars[name] || (payload.cssVars ? fallback : lastCssVars[name] || fallback);

	const bg = pick("--cobrush-bg", defaults.bg);
	const panel = pick("--cobrush-panel", defaults.panel);
	const card = pick("--cobrush-card", defaults.card);
	const fg = pick("--cobrush-fg", defaults.fg);
	const muted = pick("--cobrush-muted", defaults.muted);
	const subtle = pick("--cobrush-subtle", defaults.subtle);
	const border = pick("--cobrush-border", defaults.border);
	const primary = pick("--cobrush-primary", defaults.primary);
	const primaryFg = pick("--cobrush-primary-fg", defaults.primaryFg);

	const root = document.documentElement;
	root.classList.toggle("dark", isDark);
	root.classList.toggle("light", !isDark);
	root.style.colorScheme = isDark ? "dark" : "light";

	for (const [varName, value] of Object.entries(vars)) {
		root.style.setProperty(varName, value);
	}

	const mappedVars: Record<string, string> = {
		"--cobrush-bg": bg,
		"--cobrush-panel": panel,
		"--cobrush-card": card,
		"--cobrush-fg": fg,
		"--cobrush-muted": muted,
		"--cobrush-subtle": subtle,
		"--cobrush-border": border,
		"--cobrush-primary": primary,
		"--cobrush-primary-fg": primaryFg,
		"--background": bg,
		"--foreground": fg,
		"--card": card,
		"--card-foreground": fg,
		"--popover": panel,
		"--popover-hover": card,
		"--popover-foreground": fg,
		"--secondary": card,
		"--secondary-border": border,
		"--secondary-foreground": fg,
		"--muted": subtle,
		"--muted-foreground": muted,
		"--accent": card,
		"--accent-foreground": fg,
		"--border": border,
		"--input": card,
		"--ring": primary,
		"--primary": primary,
		"--primary-foreground": primaryFg,
		"--sidebar-background": panel,
		"--sidebar-foreground": fg,
		"--sidebar-primary": primary,
		"--sidebar-primary-foreground": primaryFg,
		"--sidebar-accent": card,
		"--sidebar-accent-foreground": fg,
		"--sidebar-border": border,
		"--sidebar-ring": primary,
		"--sidebar": panel,
	};

	for (const [key, value] of Object.entries(mappedVars)) {
		root.style.setProperty(key, value);
	}

	for (const listener of listeners) {
		listener();
	}
}

export function initCobrushThemeSync(): void {
	if (typeof window === "undefined") return;

	if (window.__cobrushInitialTheme) {
		applyCobrushTheme(window.__cobrushInitialTheme);
		return;
	}

	let parentVars: Record<string, string> | undefined;
	let parentDark: boolean | undefined;
	try {
		if (window.parent && window.parent !== window) {
			const parentDoc = window.parent.document?.documentElement;
			if (parentDoc) {
				parentDark = parentDoc.classList.contains("dark");
				const computed = window.parent.getComputedStyle(parentDoc);
				const probeKeys = [
					"--cobrush-bg",
					"--cobrush-panel",
					"--cobrush-card",
					"--cobrush-fg",
					"--cobrush-muted",
					"--cobrush-subtle",
					"--cobrush-border",
					"--cobrush-primary",
					"--cobrush-primary-fg",
				];
				const extracted: Record<string, string> = {};
				for (const key of probeKeys) {
					const val = computed.getPropertyValue(key).trim();
					if (val) extracted[key] = val;
				}
				if (Object.keys(extracted).length > 0) {
					parentVars = extracted;
				}
			}
		}
	} catch {
		// Cross-origin fallback when opened outside same-origin host
	}

	const prefersDark =
		parentDark ??
		(window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? true);
	applyCobrushTheme({ dark: prefersDark, cssVars: parentVars });
}
