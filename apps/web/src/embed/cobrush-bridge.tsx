import { useEffect, useRef } from "react";
import { EditorCore } from "@/core";
import { applyCobrushTheme } from "@/embed/cobrush-theme";
import { setActiveRouteProjectId } from "@/embed/shims/next-navigation";
import { processMediaAssets } from "@/media/processing";
import { DEFAULT_NEW_ELEMENT_DURATION } from "@/timeline/creation";
import { buildElementFromMedia } from "@/timeline/element-utils";
import { InsertElementCommand } from "@/commands/timeline";
import { insertCaptionChunksAsTextTrack } from "@/subtitles/insert";
import type { SubtitleCue } from "@/subtitles/types";
import { invokeAction } from "@/actions";
import {
	EXPORT_QUALITY_VALUES,
	getExportFileExtension,
	getExportMimeType,
	type ExportFormat,
	type ExportQuality,
} from "@/export";
import { DEFAULT_EXPORT_OPTIONS } from "@/export/defaults";
import { floatToFrameRate } from "@/fps/utils";
import {
	addMediaTime,
	maxMediaTime,
	mediaTimeFromSeconds,
	mediaTimeToSeconds,
	roundFrameTime,
	ZERO_MEDIA_TIME,
	type MediaTime,
} from "@/wasm";

export const DEFAULT_AUTO_PROJECT_NAME = "未命名剪辑";
const PRISTINE_AUTO_PROJECT_KEY = "cobrush:opencut:pristine-auto-project-id";

let exportInterceptEnabled = false;
let editorReadyState = false;
let readyWaiters: Array<() => void> = [];

export function isCobrushExportInterceptEnabled(): boolean {
	return exportInterceptEnabled;
}

export function setCobrushExportInterceptEnabled(enabled: boolean): void {
	exportInterceptEnabled = enabled;
}

export function setPristineAutoProjectId(projectId: string): void {
	try {
		window.localStorage.setItem(PRISTINE_AUTO_PROJECT_KEY, projectId);
	} catch {
		// ignore storage errors
	}
}

export function getPristineAutoProjectId(): string | null {
	try {
		return window.localStorage.getItem(PRISTINE_AUTO_PROJECT_KEY);
	} catch {
		return null;
	}
}

export function clearPristineAutoProjectId(projectId?: string): void {
	try {
		const current = window.localStorage.getItem(PRISTINE_AUTO_PROJECT_KEY);
		if (!current) return;
		if (!projectId || current === projectId) {
			window.localStorage.removeItem(PRISTINE_AUTO_PROJECT_KEY);
		}
	} catch {
		// ignore storage errors
	}
}

function postToParent(
	payload: Record<string, unknown>,
	transfer?: Transferable[],
): void {
	if (typeof window === "undefined") return;
	if (!window.parent || window.parent === window) return;
	const targetOrigin =
		window.location.origin && window.location.origin !== "null"
			? window.location.origin
			: "*";
	if (transfer && transfer.length > 0) {
		window.parent.postMessage(payload, targetOrigin, transfer);
	} else {
		window.parent.postMessage(payload, targetOrigin);
	}
}

export function postCobrushExport({
	name,
	mime,
	bytes,
}: {
	name: string;
	mime: string;
	bytes: ArrayBuffer;
}): void {
	postToParent(
		{
			type: "opencut:export",
			name,
			mime,
			size: bytes.byteLength,
			bytes,
		},
		[bytes],
	);
}

export function markEditorProjectReady(ready: boolean): void {
	editorReadyState = ready;
	if (ready && readyWaiters.length > 0) {
		const waiters = readyWaiters;
		readyWaiters = [];
		for (const resolve of waiters) {
			resolve();
		}
	}
}

function waitForEditorProjectReady(): Promise<void> {
	if (editorReadyState && EditorCore.getInstance().project.getActiveOrNull()) {
		return Promise.resolve();
	}
	return new Promise<void>((resolve) => {
		readyWaiters.push(resolve);
	});
}

function inferMimeType(name: string, providedMime?: string): string {
	if (
		providedMime &&
		providedMime !== "application/octet-stream" &&
		/^(video|audio|image)\//i.test(providedMime)
	) {
		return providedMime;
	}
	const ext = name.split(".").pop()?.toLowerCase() ?? "";
	switch (ext) {
		case "mp4":
		case "m4v":
			return "video/mp4";
		case "webm":
			return "video/webm";
		case "mov":
			return "video/quicktime";
		case "mkv":
			return "video/x-matroska";
		case "mp3":
			return "audio/mpeg";
		case "wav":
			return "audio/wav";
		case "m4a":
			return "audio/mp4";
		case "aac":
			return "audio/aac";
		case "ogg":
		case "oga":
			return "audio/ogg";
		case "flac":
			return "audio/flac";
		case "png":
			return "image/png";
		case "jpg":
		case "jpeg":
			return "image/jpeg";
		case "webp":
			return "image/webp";
		case "gif":
			return "image/gif";
		case "avif":
			return "image/avif";
		case "svg":
			return "image/svg+xml";
		default:
			return providedMime || "application/octet-stream";
	}
}

function toArrayBuffer(input: unknown): ArrayBuffer {
	if (input instanceof ArrayBuffer) {
		return input;
	}
	if (ArrayBuffer.isView(input)) {
		const copy = new Uint8Array(input.byteLength);
		copy.set(new Uint8Array(input.buffer, input.byteOffset, input.byteLength));
		return copy.buffer;
	}
	throw new Error("无效的文件字节数据");
}

function getTimelineClipCount(editor: EditorCore): number {
	const scene = editor.scenes.getActiveSceneOrNull();
	if (!scene) return 0;
	return (
		scene.tracks.main.elements.length +
		scene.tracks.overlay.reduce(
			(sum, track) => sum + track.elements.length,
			0,
		) +
		scene.tracks.audio.reduce((sum, track) => sum + track.elements.length, 0)
	);
}

function getMainTrackEndTime(editor: EditorCore): MediaTime {
	const scene = editor.scenes.getActiveSceneOrNull();
	if (!scene) return ZERO_MEDIA_TIME;
	return scene.tracks.main.elements.reduce((maxEnd, el) => {
		const end = addMediaTime({ a: el.startTime, b: el.duration });
		return maxMediaTime({ a: maxEnd, b: end });
	}, ZERO_MEDIA_TIME);
}

function getAudioTrackEndTime(editor: EditorCore): MediaTime {
	const scene = editor.scenes.getActiveSceneOrNull();
	if (!scene || scene.tracks.audio.length === 0) return ZERO_MEDIA_TIME;
	return scene.tracks.audio[0].elements.reduce((maxEnd, el) => {
		const end = addMediaTime({ a: el.startTime, b: el.duration });
		return maxMediaTime({ a: maxEnd, b: end });
	}, ZERO_MEDIA_TIME);
}

function isExportQuality(value: unknown): value is ExportQuality {
	return (
		typeof value === "string" &&
		(EXPORT_QUALITY_VALUES as readonly string[]).includes(value)
	);
}

function isExportFormat(value: unknown): value is ExportFormat {
	return value === "mp4" || value === "webm";
}

export function buildSessionStatePayload(editor: EditorCore) {
	const activeProject = editor.project.getActiveOrNull();
	const mediaCount = editor.media.getAssets().filter((a) => !a.ephemeral).length;
	const clipCount = getTimelineClipCount(editor);

	if (activeProject && (mediaCount > 0 || clipCount > 0)) {
		clearPristineAutoProjectId(activeProject.metadata.id);
	}
	if (
		activeProject &&
		activeProject.metadata.name !== DEFAULT_AUTO_PROJECT_NAME
	) {
		clearPristineAutoProjectId(activeProject.metadata.id);
	}

	const pristineAutoId = getPristineAutoProjectId();
	const isPristineEmptyAutoProject =
		!!activeProject &&
		activeProject.metadata.id === pristineAutoId &&
		activeProject.metadata.name === DEFAULT_AUTO_PROJECT_NAME &&
		mediaCount === 0 &&
		clipCount === 0;

	const docCount = !activeProject || isPristineEmptyAutoProject ? 0 : 1;

	const totalDurationTicks = editor.timeline.getTotalDuration();
	const rawDurationSec =
		totalDurationTicks > 0
			? mediaTimeToSeconds({ time: totalDurationTicks })
			: 0;
	const durationSec = Number.isFinite(rawDurationSec)
		? Math.round(rawDurationSec * 1000) / 1000
		: 0;

	const savedProjects = editor.project.getSavedProjects();
	const projectMap = new Map<
		string,
		{ id: string; name: string; updatedAt: string; sortTs: number }
	>();

	for (const meta of savedProjects) {
		const date =
			meta.updatedAt instanceof Date
				? meta.updatedAt
				: new Date(meta.updatedAt);
		projectMap.set(meta.id, {
			id: meta.id,
			name: meta.name,
			updatedAt: Number.isNaN(date.getTime())
				? new Date().toISOString()
				: date.toISOString(),
			sortTs: Number.isNaN(date.getTime()) ? 0 : date.getTime(),
		});
	}

	if (activeProject) {
		const meta = activeProject.metadata;
		const date =
			meta.updatedAt instanceof Date
				? meta.updatedAt
				: new Date(meta.updatedAt);
		projectMap.set(meta.id, {
			id: meta.id,
			name: meta.name,
			updatedAt: Number.isNaN(date.getTime())
				? new Date().toISOString()
				: date.toISOString(),
			sortTs: Number.isNaN(date.getTime()) ? Date.now() : date.getTime(),
		});
	}

	const projects = Array.from(projectMap.values())
		.sort((a, b) => b.sortTs - a.sortTs)
		.map(({ id, name, updatedAt }) => ({ id, name, updatedAt }));

	const exportState = editor.project.getExportState();

	return {
		type: "opencut:session-state" as const,
		docCount,
		hasUnsaved: docCount === 0 ? false : editor.save.getIsDirty(),
		clipCount,
		durationSec,
		canUndo: editor.command.canUndo(),
		canRedo: editor.command.canRedo(),
		activeProjectId: activeProject?.metadata.id ?? "",
		activeProjectName: activeProject?.metadata.name ?? "",
		projects,
		isExporting: exportState.isExporting,
		exportProgress: exportState.isExporting
			? Math.max(0, Math.min(1, exportState.progress))
			: 0,
	};
}

export function emitSessionState(): void {
	if (!editorReadyState) return;
	const editor = EditorCore.getInstance();
	if (!editor.project.getActiveOrNull()) return;
	postToParent(buildSessionStatePayload(editor));
}

export function CobrushHostBridge({
	workspaceRef,
	isInitialBootReady,
}: {
	workspaceRef: React.RefObject<HTMLDivElement | null>;
	isInitialBootReady: boolean;
}) {
	const hasPostedReadyRef = useRef(false);
	const queueRef = useRef<Promise<void>>(Promise.resolve());

	useEffect(() => {
		if (!isInitialBootReady || hasPostedReadyRef.current) return;
		hasPostedReadyRef.current = true;
		postToParent({ type: "opencut:ready" });
		emitSessionState();
	}, [isInitialBootReady]);

	useEffect(() => {
		const editor = EditorCore.getInstance();
		let scheduled = false;

		const scheduleEmit = () => {
			if (!editorReadyState) return;
			if (editor.project.getExportState().isExporting) {
				emitSessionState();
				return;
			}
			if (scheduled) return;
			scheduled = true;
			queueMicrotask(() => {
				scheduled = false;
				emitSessionState();
			});
		};

		const unsubs = [
			editor.project.subscribe(scheduleEmit),
			editor.scenes.subscribe(scheduleEmit),
			editor.timeline.subscribe(scheduleEmit),
			editor.media.subscribe(scheduleEmit),
			editor.command.subscribe(scheduleEmit),
			editor.save.subscribe(scheduleEmit),
		];

		return () => {
			for (const unsub of unsubs) {
				unsub();
			}
		};
	}, []);

	useEffect(() => {
		const enqueue = (task: () => Promise<void>) => {
			queueRef.current = queueRef.current.then(task).catch((err) => {
				console.error("[CobrushHostBridge] Task error:", err);
			});
		};

		const focusWorkspace = () => {
			const activeEl = document.activeElement;
			if (
				activeEl instanceof HTMLElement &&
				(activeEl.tagName === "INPUT" ||
					activeEl.tagName === "TEXTAREA" ||
					activeEl.isContentEditable)
			) {
				activeEl.blur();
			}
			window.focus();
			workspaceRef.current?.focus({ preventScroll: true });
		};

		const handleOpenFile = async (data: Record<string, unknown>) => {
			const requestId = typeof data.requestId === "string" ? data.requestId : "";
			try {
				await waitForEditorProjectReady();
				const editor = EditorCore.getInstance();
				const activeProject = editor.project.getActive();
				const name =
					typeof data.name === "string" && data.name.trim()
						? data.name.trim()
						: "asset";
				const mime = inferMimeType(
					name,
					typeof data.mime === "string" ? data.mime : undefined,
				);
				const buffer = toArrayBuffer(data.bytes);
				const file = new File([buffer], name, { type: mime });

				const processed = await processMediaAssets({ files: [file] });
				if (processed.length === 0) {
					postToParent({
						type: "opencut:ack",
						requestId,
						ok: false,
						error: `不支持的媒体文件: ${name}`,
					});
					return;
				}

				const added = await editor.media.addMediaAsset({
					projectId: activeProject.metadata.id,
					asset: processed[0],
				});
				if (!added) {
					postToParent({
						type: "opencut:ack",
						requestId,
						ok: false,
						error: `导入媒体失败: ${name}`,
					});
					return;
				}

				clearPristineAutoProjectId(activeProject.metadata.id);

				const timelineEmpty = getTimelineClipCount(editor) === 0;
				const shouldPlace = data.mode === "place" || timelineEmpty;

				if (shouldPlace) {
					const fps = editor.project.getActive().settings.fps;
					const rawDuration =
						added.duration != null && added.duration > 0
							? mediaTimeFromSeconds({ seconds: added.duration })
							: DEFAULT_NEW_ELEMENT_DURATION;
					const duration =
						rawDuration > 0
							? roundFrameTime({ time: rawDuration, fps }) || rawDuration
							: DEFAULT_NEW_ELEMENT_DURATION;

					if (added.type === "video" || added.type === "image") {
						const startTime = getMainTrackEndTime(editor);
						const mainTrackId =
							editor.scenes.getActiveScene().tracks.main.id;
						const element = buildElementFromMedia({
							mediaId: added.id,
							mediaType: added.type,
							name: added.name,
							duration,
							startTime,
						});
						editor.timeline.insertElement({
							element,
							placement: { mode: "explicit", trackId: mainTrackId },
						});
					} else {
						const startTime = timelineEmpty
							? ZERO_MEDIA_TIME
							: editor.playback.getCurrentTime();
						const element = buildElementFromMedia({
							mediaId: added.id,
							mediaType: "audio",
							name: added.name,
							duration,
							startTime,
						});
						editor.timeline.insertElement({
							element,
							placement: { mode: "auto", trackType: "audio" },
						});
					}
				}

				await editor.save.flush();
				emitSessionState();
				postToParent({
					type: "opencut:ack",
					requestId,
					ok: true,
					mediaId: added.id,
				});
			} catch (err) {
				postToParent({
					type: "opencut:ack",
					requestId,
					ok: false,
					error: err instanceof Error ? err.message : "导入失败",
				});
			}
		};

		const handleImportClips = async (data: Record<string, unknown>) => {
			const requestId = typeof data.requestId === "string" ? data.requestId : "";
			try {
				await waitForEditorProjectReady();
				const editor = EditorCore.getInstance();
				const rawClips = Array.isArray(data.clips) ? data.clips : [];
				const requestedName =
					typeof data.projectName === "string" && data.projectName.trim()
						? data.projectName.trim()
						: undefined;
				const createNewProject = Boolean(data.createNewProject);

				if (createNewProject) {
					await editor.save.flush();
					editor.playback.pause();
					const newId = await editor.project.createNewProject({
						name: requestedName || DEFAULT_AUTO_PROJECT_NAME,
					});
					clearPristineAutoProjectId(newId);
					editor.command.clear();
					setActiveRouteProjectId(newId);
				} else if (requestedName) {
					const current = editor.project.getActive();
					await editor.project.renameProject({
						id: current.metadata.id,
						name: requestedName,
					});
					clearPristineAutoProjectId(current.metadata.id);
				}

				const activeProject = editor.project.getActive();
				clearPristineAutoProjectId(activeProject.metadata.id);

				let videoCursor = getMainTrackEndTime(editor);
				let audioCursor = getAudioTrackEndTime(editor);
				const subtitleCues: SubtitleCue[] = [];
				let importedCount = 0;

				for (let idx = 0; idx < rawClips.length; idx++) {
					const clip = rawClips[idx] as Record<string, unknown>;
					if (!clip || typeof clip !== "object") continue;

					const name =
						typeof clip.name === "string" && clip.name.trim()
							? clip.name.trim()
							: `clip-${idx + 1}`;
					const mime = inferMimeType(
						name,
						typeof clip.mime === "string" ? clip.mime : undefined,
					);
					const buffer = toArrayBuffer(clip.bytes);
					const file = new File([buffer], name, { type: mime });
					const durationHintSec =
						typeof clip.durationHintSec === "number" &&
						Number.isFinite(clip.durationHintSec) &&
						clip.durationHintSec > 0
							? clip.durationHintSec
							: undefined;
					const subtitleText =
						typeof clip.subtitleText === "string" && clip.subtitleText.trim()
							? clip.subtitleText.trim()
							: undefined;

					const processed = await processMediaAssets({ files: [file] });
					if (processed.length === 0) continue;

					const assetInput = processed[0];
					if (
						(assetInput.duration == null || assetInput.duration <= 0) &&
						durationHintSec &&
						assetInput.type !== "image"
					) {
						assetInput.duration = durationHintSec;
					}

					const added = await editor.media.addMediaAsset({
						projectId: activeProject.metadata.id,
						asset: assetInput,
					});
					if (!added) continue;

					const defaultDurSec = mediaTimeToSeconds({
						time: DEFAULT_NEW_ELEMENT_DURATION,
					});
					const resolvedDurSec =
						added.type === "image"
							? (durationHintSec ?? defaultDurSec)
							: added.duration != null && added.duration > 0
								? added.duration
								: (durationHintSec ?? defaultDurSec);

					const fps = editor.project.getActive().settings.fps;
					const rawTicks = mediaTimeFromSeconds({ seconds: resolvedDurSec });
					const durationTicks =
						rawTicks > 0
							? roundFrameTime({ time: rawTicks, fps }) || rawTicks
							: DEFAULT_NEW_ELEMENT_DURATION;

					if (added.type === "video" || added.type === "image") {
						const mainTrackId =
							editor.scenes.getActiveScene().tracks.main.id;
						const insertCmd = new InsertElementCommand({
							element: buildElementFromMedia({
								mediaId: added.id,
								mediaType: added.type,
								name: added.name,
								duration: durationTicks,
								startTime: videoCursor,
							}),
							placement: { mode: "explicit", trackId: mainTrackId },
						});
						editor.command.execute({ command: insertCmd });

						const inserted = editor.scenes
							.getActiveScene()
							.tracks.main.elements.find(
								(el) => el.id === insertCmd.getElementId(),
							);
						const actualStart = inserted?.startTime ?? videoCursor;
						const actualDuration = inserted?.duration ?? durationTicks;

						if (subtitleText) {
							subtitleCues.push({
								text: subtitleText,
								startTime: mediaTimeToSeconds({ time: actualStart }),
								duration: mediaTimeToSeconds({ time: actualDuration }),
							});
						}

						videoCursor = addMediaTime({
							a: actualStart,
							b: actualDuration,
						});
						importedCount += 1;
					} else {
						const insertCmd = new InsertElementCommand({
							element: buildElementFromMedia({
								mediaId: added.id,
								mediaType: "audio",
								name: added.name,
								duration: durationTicks,
								startTime: audioCursor,
							}),
							placement: { mode: "auto", trackType: "audio" },
						});
						editor.command.execute({ command: insertCmd });

						if (subtitleText) {
							subtitleCues.push({
								text: subtitleText,
								startTime: mediaTimeToSeconds({ time: audioCursor }),
								duration: mediaTimeToSeconds({ time: durationTicks }),
							});
						}

						audioCursor = addMediaTime({
							a: audioCursor,
							b: durationTicks,
						});
						importedCount += 1;
					}
				}

				if (subtitleCues.length > 0) {
					insertCaptionChunksAsTextTrack({
						editor,
						captions: subtitleCues,
					});
				}

				editor.playback.seek({ time: ZERO_MEDIA_TIME });
				await editor.save.flush();
				emitSessionState();

				postToParent({
					type: "opencut:rpc-result",
					requestId,
					ok: true,
					importedCount,
					projectId: activeProject.metadata.id,
				});
			} catch (err) {
				postToParent({
					type: "opencut:rpc-result",
					requestId,
					ok: false,
					error: err instanceof Error ? err.message : "批量导入片段失败",
				});
			}
		};

		const handleRpc = async (data: Record<string, unknown>) => {
			const requestId = typeof data.requestId === "string" ? data.requestId : "";
			const action = typeof data.action === "string" ? data.action : "";

			try {
				await waitForEditorProjectReady();
				const editor = EditorCore.getInstance();

				switch (action) {
					case "new-project": {
						await editor.save.flush();
						editor.playback.pause();
						const name =
							typeof data.name === "string" && data.name.trim()
								? data.name.trim()
								: DEFAULT_AUTO_PROJECT_NAME;
						const projectId = await editor.project.createNewProject({ name });
						clearPristineAutoProjectId(projectId);
						editor.command.clear();
						editor.playback.seek({ time: ZERO_MEDIA_TIME });
						setActiveRouteProjectId(projectId);
						emitSessionState();
						postToParent({
							type: "opencut:rpc-result",
							requestId,
							ok: true,
							projectId,
							name,
						});
						return;
					}

					case "switch-project": {
						const projectId =
							typeof data.projectId === "string" ? data.projectId.trim() : "";
						if (!projectId) {
							throw new Error("缺少 projectId");
						}
						const current = editor.project.getActiveOrNull();
						if (current?.metadata.id !== projectId) {
							await editor.save.flush();
							editor.playback.pause();
							editor.command.clear();
							await editor.project.loadProject({ id: projectId });
							editor.playback.seek({ time: ZERO_MEDIA_TIME });
							setActiveRouteProjectId(projectId);
						}
						emitSessionState();
						postToParent({
							type: "opencut:rpc-result",
							requestId,
							ok: true,
							projectId,
						});
						return;
					}

					case "rename-project": {
						const name =
							typeof data.name === "string" ? data.name.trim() : "";
						if (!name) {
							throw new Error("项目名称不能为空");
						}
						const active = editor.project.getActive();
						await editor.project.renameProject({
							id: active.metadata.id,
							name,
						});
						clearPristineAutoProjectId(active.metadata.id);
						emitSessionState();
						postToParent({
							type: "opencut:rpc-result",
							requestId,
							ok: true,
							projectId: active.metadata.id,
							name,
						});
						return;
					}

					case "delete-project": {
						const targetId =
							typeof data.projectId === "string" && data.projectId.trim()
								? data.projectId.trim()
								: editor.project.getActive().metadata.id;
						editor.playback.pause();
						await editor.project.deleteProjects({ ids: [targetId] });
						await editor.project.loadAllProjects();
						const remaining = editor.project.getSavedProjects();
						let nextId: string;
						if (remaining.length > 0) {
							nextId = remaining[0].id;
							await editor.project.loadProject({ id: nextId });
						} else {
							nextId = await editor.project.createNewProject({
								name: DEFAULT_AUTO_PROJECT_NAME,
							});
							setPristineAutoProjectId(nextId);
						}
						editor.command.clear();
						setActiveRouteProjectId(nextId);
						emitSessionState();
						postToParent({
							type: "opencut:rpc-result",
							requestId,
							ok: true,
							projectId: nextId,
						});
						return;
					}

					case "undo": {
						editor.command.undo();
						emitSessionState();
						postToParent({
							type: "opencut:rpc-result",
							requestId,
							ok: true,
							canUndo: editor.command.canUndo(),
							canRedo: editor.command.canRedo(),
						});
						return;
					}

					case "redo": {
						editor.command.redo();
						emitSessionState();
						postToParent({
							type: "opencut:rpc-result",
							requestId,
							ok: true,
							canUndo: editor.command.canUndo(),
							canRedo: editor.command.canRedo(),
						});
						return;
					}

					case "split-at-playhead": {
						invokeAction("split");
						emitSessionState();
						postToParent({
							type: "opencut:rpc-result",
							requestId,
							ok: true,
						});
						return;
					}

					case "toggle-play": {
						editor.playback.toggle();
						postToParent({
							type: "opencut:rpc-result",
							requestId,
							ok: true,
							isPlaying: editor.playback.getIsPlaying(),
						});
						return;
					}

					case "export-mp4": {
						const activeProject = editor.project.getActive();
						if (editor.timeline.getTotalDuration() <= 0) {
							postToParent({
								type: "opencut:rpc-result",
								requestId,
								ok: false,
								error: "时间轴为空，请先添加视频或图片片段",
							});
							return;
						}

						editor.playback.pause();

						const format: ExportFormat = isExportFormat(data.format)
							? data.format
							: DEFAULT_EXPORT_OPTIONS.format;
						const quality: ExportQuality = isExportQuality(data.quality)
							? data.quality
							: DEFAULT_EXPORT_OPTIONS.quality;
						const fps =
							typeof data.fps === "number" &&
							Number.isFinite(data.fps) &&
							data.fps > 0
								? floatToFrameRate(data.fps)
								: activeProject.settings.fps;

						const result = await editor.project.export({
							options: {
								format,
								quality,
								fps,
								includeAudio: true,
							},
						});

						editor.project.clearExportState();
						emitSessionState();

						if (result.cancelled) {
							postToParent({
								type: "opencut:rpc-result",
								requestId,
								ok: false,
								cancelled: true,
								error: "导出已取消",
							});
							return;
						}

						if (!result.success || !result.buffer) {
							postToParent({
								type: "opencut:rpc-result",
								requestId,
								ok: false,
								error: result.error || "导出视频失败",
							});
							return;
						}

						const safeName =
							(activeProject.metadata.name || DEFAULT_AUTO_PROJECT_NAME)
								.replace(/[\\/:*?"<>|]+/g, "_")
								.trim() || DEFAULT_AUTO_PROJECT_NAME;
						const ext = getExportFileExtension({ format });
						const mime = getExportMimeType({ format });
						const bytes = result.buffer;

						postToParent(
							{
								type: "opencut:rpc-result",
								requestId,
								ok: true,
								name: `${safeName}${ext}`,
								mime,
								size: bytes.byteLength,
								bytes,
							},
							[bytes],
						);
						return;
					}

					default: {
						postToParent({
							type: "opencut:rpc-result",
							requestId,
							ok: false,
							error: `未知 RPC 动作: ${action}`,
						});
					}
				}
			} catch (err) {
				postToParent({
					type: "opencut:rpc-result",
					requestId,
					ok: false,
					error: err instanceof Error ? err.message : "执行失败",
				});
			}
		};

		const handleMessage = (event: MessageEvent) => {
			if (window.parent && event.source !== window.parent) return;
			if (
				window.location.origin !== "null" &&
				event.origin &&
				event.origin !== window.location.origin
			) {
				return;
			}

			const data = event.data;
			if (!data || typeof data !== "object" || typeof data.type !== "string") {
				return;
			}

			switch (data.type) {
				case "cobrush:set-theme":
					applyCobrushTheme({
						dark: typeof data.dark === "boolean" ? data.dark : undefined,
						cssVars:
							data.cssVars && typeof data.cssVars === "object"
								? (data.cssVars as Record<string, string>)
								: undefined,
					});
					break;

				case "cobrush:set-intercept":
					setCobrushExportInterceptEnabled(Boolean(data.enabled));
					break;

				case "cobrush:focus-canvas":
					focusWorkspace();
					break;

				case "cobrush:open-file":
					enqueue(() => handleOpenFile(data as Record<string, unknown>));
					break;

				case "cobrush:import-clips":
					enqueue(() => handleImportClips(data as Record<string, unknown>));
					break;

				case "cobrush:rpc":
					enqueue(() => handleRpc(data as Record<string, unknown>));
					break;
			}
		};

		window.addEventListener("message", handleMessage);
		return () => {
			window.removeEventListener("message", handleMessage);
		};
	}, [workspaceRef]);

	return null;
}
