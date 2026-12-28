import { useSyncExternalStore } from "react";

type RouteListener = () => void;

let currentProjectId: string = readProjectIdFromLocation();
const listeners = new Set<RouteListener>();
let fallbackProjectResolver: (() => Promise<string>) | null = null;

function readProjectIdFromLocation(): string {
	if (typeof window === "undefined") return "";
	const hash = window.location.hash.replace(/^#/, "");
	if (hash.startsWith("project=")) {
		return decodeURIComponent(hash.slice("project=".length));
	}
	const searchParams = new URLSearchParams(window.location.search);
	const fromQuery = searchParams.get("project_id") || searchParams.get("project");
	if (fromQuery) return fromQuery;
	const match = window.location.pathname.match(/\/editor\/([^/?#]+)/);
	return match ? decodeURIComponent(match[1]) : "";
}

function emitRouteChange() {
	for (const listener of listeners) {
		listener();
	}
}

export function registerFallbackProjectResolver(
	resolver: () => Promise<string>,
): void {
	fallbackProjectResolver = resolver;
}

export function setActiveRouteProjectId(projectId: string): void {
	if (!projectId || projectId === currentProjectId) return;
	currentProjectId = projectId;
	if (typeof window !== "undefined") {
		const url = new URL(window.location.href);
		url.hash = `project=${encodeURIComponent(projectId)}`;
		window.history.replaceState(null, "", url.toString());
	}
	emitRouteChange();
}

export function getActiveRouteProjectId(): string {
	return currentProjectId;
}

export function subscribeRouteProjectId(listener: RouteListener): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function useActiveRouteProjectId(): string {
	return useSyncExternalStore(
		subscribeRouteProjectId,
		getActiveRouteProjectId,
		getActiveRouteProjectId,
	);
}

function navigateInternal(href: string): void {
	const editorMatch = href.match(/\/editor\/([^/?#]+)/);
	if (editorMatch?.[1]) {
		setActiveRouteProjectId(decodeURIComponent(editorMatch[1]));
		return;
	}
	if (href.startsWith("/projects") || href === "/") {
		if (fallbackProjectResolver) {
			void fallbackProjectResolver().then((id) => {
				if (id) setActiveRouteProjectId(id);
			});
		}
	}
}

export function useParams<
	T extends Record<string, string> = { project_id: string },
>(): T {
	const projectId = useActiveRouteProjectId();
	return { project_id: projectId } as unknown as T;
}

const routerInstance = {
	push(href: string) {
		navigateInternal(href);
	},
	replace(href: string) {
		navigateInternal(href);
	},
	back() {},
	forward() {},
	refresh() {},
	prefetch() {
		return Promise.resolve();
	},
};

export function useRouter() {
	return routerInstance;
}

export function usePathname(): string {
	const projectId = useActiveRouteProjectId();
	return projectId ? `/editor/${projectId}` : "/editor";
}

export function useSearchParams(): URLSearchParams {
	if (typeof window === "undefined") {
		return new URLSearchParams();
	}
	return new URLSearchParams(window.location.search);
}

export function notFound(): never {
	throw new Error("Not found");
}

export function redirect(href: string): never {
	navigateInternal(href);
	throw new Error(`Redirected to ${href}`);
}
