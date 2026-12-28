import type React from "react";
import { useSyncExternalStore } from "react";
import {
	applyCobrushTheme,
	getCurrentThemeMode,
	subscribeCobrushTheme,
} from "@/embed/cobrush-theme";

export interface ThemeProviderProps {
	children: React.ReactNode;
	attribute?: string;
	defaultTheme?: string;
	enableSystem?: boolean;
	disableTransitionOnChange?: boolean;
}

export function ThemeProvider({ children }: ThemeProviderProps) {
	return <>{children}</>;
}

export function useTheme() {
	const mode = useSyncExternalStore(
		subscribeCobrushTheme,
		getCurrentThemeMode,
		getCurrentThemeMode,
	);

	return {
		theme: mode,
		resolvedTheme: mode,
		systemTheme: mode,
		themes: ["light", "dark"],
		setTheme: (next: string) => {
			const isDark =
				next === "dark" ||
				(next === "system" &&
					typeof window !== "undefined" &&
					window.matchMedia("(prefers-color-scheme: dark)").matches);
			applyCobrushTheme({ dark: isDark });
		},
	};
}
