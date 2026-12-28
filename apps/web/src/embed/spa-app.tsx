import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { EditorCore } from "@/core";
import { useEditor } from "@/editor/use-editor";
import { usePanelStore } from "@/editor/panel-store";
import { usePasteMedia } from "@/media/use-paste-media";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "@/components/ui/resizable";
import { AssetsPanel } from "@/components/editor/panels/assets";
import { PropertiesPanel } from "@/components/editor/panels/properties";
import { Timeline } from "@/timeline/components";
import { PreviewPanel } from "@/preview/components";
import { EditorHeader } from "@/components/editor/editor-header";
import { EditorProvider } from "@/components/providers/editor-provider";
import { MigrationDialog } from "@/project/components/migration-dialog";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import {
	createPreviewOverlayControl,
	isPreviewOverlayVisible,
	mergePreviewOverlaySources,
} from "@/preview/overlays";
import { usePreviewStore } from "@/preview/preview-store";
import { getGuidePreviewOverlaySource } from "@/guides";
import {
	bookmarkNotesPreviewOverlay,
	getBookmarkPreviewOverlaySource,
} from "@/timeline/bookmarks/index";
import {
	initializeGpuRenderer,
	isGpuAvailable,
} from "@/services/renderer/gpu-renderer";
import {
	getActiveRouteProjectId,
	registerFallbackProjectResolver,
	setActiveRouteProjectId,
	useActiveRouteProjectId,
} from "@/embed/shims/next-navigation";
import {
	CobrushHostBridge,
	DEFAULT_AUTO_PROJECT_NAME,
	setPristineAutoProjectId,
} from "@/embed/cobrush-bridge";
import { cn } from "@/utils/ui";

async function resolveOrCreateDefaultProject(): Promise<string> {
	const editor = EditorCore.getInstance();
	await editor.project.loadAllProjects();
	const saved = editor.project.getSavedProjects();
	if (saved.length > 0) {
		const sorted = [...saved].sort((a, b) => {
			const tsA =
				a.updatedAt instanceof Date
					? a.updatedAt.getTime()
					: new Date(a.updatedAt).getTime();
			const tsB =
				b.updatedAt instanceof Date
					? b.updatedAt.getTime()
					: new Date(b.updatedAt).getTime();
			return tsB - tsA;
		});
		return sorted[0].id;
	}

	const createdId = await editor.project.createNewProject({
		name: DEFAULT_AUTO_PROJECT_NAME,
	});
	setPristineAutoProjectId(createdId);
	return createdId;
}

export function SpaEditorApp() {
	const workspaceRef = useRef<HTMLDivElement>(null);
	const routeProjectId = useActiveRouteProjectId();
	const [bootError, setBootError] = useState<string | null>(null);
	const [isBootstrapped, setIsBootstrapped] = useState(false);
	const [isProjectReady, setIsProjectReady] = useState(false);

	const hideInternalHeader = useMemo(() => {
		if (typeof window === "undefined") return false;
		const params = new URLSearchParams(window.location.search);
		return params.get("host_header") === "1";
	}, []);

	useEffect(() => {
		registerFallbackProjectResolver(resolveOrCreateDefaultProject);
	}, []);

	useEffect(() => {
		let cancelled = false;

		const bootstrap = async () => {
			try {
				const editor = EditorCore.getInstance();
				await initializeGpuRenderer();
				editor.renderer.setDegraded(!isGpuAvailable());

				await editor.project.loadAllProjects();
				const saved = editor.project.getSavedProjects();
				const requestedId = getActiveRouteProjectId();
				const hasRequested =
					Boolean(requestedId) && saved.some((p) => p.id === requestedId);

				let targetId: string;
				if (hasRequested) {
					targetId = requestedId;
				} else {
					targetId = await resolveOrCreateDefaultProject();
				}

				if (cancelled) return;
				setActiveRouteProjectId(targetId);
				setIsBootstrapped(true);
			} catch (err) {
				if (cancelled) return;
				setBootError(
					err instanceof Error ? err.message : "初始化剪辑工作台失败",
				);
			}
		};

		void bootstrap();

		return () => {
			cancelled = true;
		};
	}, []);

	return (
		<TooltipProvider>
			<Toaster />
			<CobrushHostBridge
				workspaceRef={workspaceRef}
				isInitialBootReady={isBootstrapped && isProjectReady}
			/>
			<div
				ref={workspaceRef}
				tabIndex={-1}
				className="bg-background flex h-screen w-screen flex-col overflow-hidden outline-none"
			>
				{bootError ? (
					<div className="bg-background flex size-full items-center justify-center">
						<p className="text-destructive text-sm">{bootError}</p>
					</div>
				) : !isBootstrapped || !routeProjectId ? (
					<div className="bg-background flex size-full items-center justify-center">
						<div className="flex flex-col items-center gap-3">
							<Loader2 className="text-muted-foreground size-7 animate-spin" />
							<p className="text-muted-foreground text-sm">正在初始化编辑器...</p>
						</div>
					</div>
				) : (
					<EditorProvider
						projectId={routeProjectId}
						onProjectReadyChange={setIsProjectReady}
					>
						<DegradedRendererBanner />
						{!hideInternalHeader && <EditorHeader />}
						<div
							className={cn(
								"min-h-0 min-w-0 flex-1",
								hideInternalHeader && "pt-2",
							)}
						>
							<EditorLayout />
						</div>
						<MigrationDialog />
					</EditorProvider>
				)}
			</div>
		</TooltipProvider>
	);
}

function DegradedRendererBanner() {
	const isDegraded = useEditor((e) => e.renderer.isDegraded);
	const [dismissed, setDismissed] = useState(false);
	if (!isDegraded || dismissed) return null;

	return (
		<div className="bg-accent border-b h-8 flex items-center justify-center gap-2 text-xs text-muted-foreground">
			<span>当前环境未启用 WebGPU，部分特效以兼容模式预览</span>
			<Button
				variant="text"
				size="icon"
				className="p-0 w-auto [&_svg]:size-3.5"
				onClick={() => setDismissed(true)}
				aria-label="关闭提示"
			>
				<HugeiconsIcon icon={Cancel01Icon} />
			</Button>
		</div>
	);
}

function EditorLayout() {
	usePasteMedia();
	const { panels, setPanel } = usePanelStore();
	const activeScene = useEditor((editor) =>
		editor.scenes.getActiveSceneOrNull(),
	);
	const currentTime = useEditor((editor) => editor.playback.getCurrentTime());
	const activeGuide = usePreviewStore((state) => state.activeGuide);
	const overlays = usePreviewStore((state) => state.overlays);
	const setOverlayVisibility = usePreviewStore(
		(state) => state.setOverlayVisibility,
	);
	const showBookmarkNotes = isPreviewOverlayVisible({
		overlay: bookmarkNotesPreviewOverlay,
		overlays,
	});

	const overlaySource = useMemo(
		() =>
			mergePreviewOverlaySources({
				sources: [
					getGuidePreviewOverlaySource({
						guideId: activeGuide,
					}),
					activeScene
						? getBookmarkPreviewOverlaySource({
								bookmarks: activeScene.bookmarks,
								time: currentTime,
								isVisible: showBookmarkNotes,
							})
						: {
								definitions: [bookmarkNotesPreviewOverlay],
								instances: [],
							},
				],
			}),
		[activeGuide, activeScene, currentTime, showBookmarkNotes],
	);

	const overlayControls = useMemo(
		() =>
			overlaySource.definitions.map((overlay) =>
				createPreviewOverlayControl({ overlay, overlays }),
			),
		[overlaySource.definitions, overlays],
	);

	return (
		<ResizablePanelGroup
			direction="vertical"
			className="size-full gap-[0.18rem]"
			onLayout={(sizes) => {
				setPanel({
					panel: "mainContent",
					size: sizes[0] ?? panels.mainContent,
				});
				setPanel({
					panel: "timeline",
					size: sizes[1] ?? panels.timeline,
				});
			}}
		>
			<ResizablePanel
				defaultSize={panels.mainContent}
				minSize={30}
				maxSize={85}
				className="min-h-0"
			>
				<ResizablePanelGroup
					direction="horizontal"
					className="size-full gap-[0.19rem] px-3"
					onLayout={(sizes) => {
						setPanel({ panel: "tools", size: sizes[0] ?? panels.tools });
						setPanel({ panel: "preview", size: sizes[1] ?? panels.preview });
						setPanel({
							panel: "properties",
							size: sizes[2] ?? panels.properties,
						});
					}}
				>
					<ResizablePanel
						defaultSize={panels.tools}
						minSize={15}
						maxSize={40}
						className="min-w-0"
					>
						<AssetsPanel />
					</ResizablePanel>

					<ResizableHandle withHandle />

					<ResizablePanel
						defaultSize={panels.preview}
						minSize={30}
						className="min-h-0 min-w-0 flex-1"
					>
						<PreviewPanel
							overlayControls={overlayControls}
							overlayInstances={overlaySource.instances}
							onOverlayVisibilityChange={setOverlayVisibility}
						/>
					</ResizablePanel>

					<ResizableHandle withHandle />

					<ResizablePanel
						defaultSize={panels.properties}
						minSize={15}
						maxSize={40}
						className="min-w-0"
					>
						<PropertiesPanel />
					</ResizablePanel>
				</ResizablePanelGroup>
			</ResizablePanel>

			<ResizableHandle withHandle />

			<ResizablePanel
				defaultSize={panels.timeline}
				minSize={15}
				maxSize={70}
				className="min-h-0 px-3 pb-3"
			>
				<Timeline />
			</ResizablePanel>
		</ResizablePanelGroup>
	);
}
