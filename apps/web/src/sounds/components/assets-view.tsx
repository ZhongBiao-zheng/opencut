"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { useAssetsPanelStore } from "@/components/editor/panels/assets/assets-panel-store";
import { useSoundsStore } from "@/sounds/sounds-store";
import type { SavedSound, SoundEffect } from "@/sounds/types";
import {
	Folder03Icon,
	MusicNote03Icon,
	PauseIcon,
	PlayIcon,
	PlusSignIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

function toSoundEffect(savedSound: SavedSound): SoundEffect {
	return {
		id: savedSound.id,
		name: savedSound.name,
		description: "",
		url: "",
		previewUrl: savedSound.previewUrl,
		downloadUrl: savedSound.downloadUrl,
		duration: savedSound.duration,
		filesize: 0,
		type: "audio",
		channels: 0,
		bitrate: 0,
		bitdepth: 0,
		samplerate: 0,
		username: savedSound.username,
		tags: savedSound.tags,
		license: savedSound.license,
		created: savedSound.savedAt,
		downloads: 0,
		rating: 0,
		ratingCount: 0,
	};
}

export function SoundsView() {
	const setActiveTab = useAssetsPanelStore((s) => s.setActiveTab);
	const { savedSounds, loadSavedSounds, addSoundToTimeline } = useSoundsStore();
	const [playingId, setPlayingId] = useState<number | null>(null);
	const [audioElement, setAudioElement] = useState<HTMLAudioElement | null>(
		null,
	);

	useEffect(() => {
		void loadSavedSounds();
	}, [loadSavedSounds]);

	const togglePreview = (sound: SoundEffect) => {
		if (playingId === sound.id) {
			audioElement?.pause();
			setPlayingId(null);
			return;
		}
		audioElement?.pause();
		if (!sound.previewUrl) return;
		const audio = new Audio(sound.previewUrl);
		audio.addEventListener("ended", () => setPlayingId(null));
		audio.addEventListener("error", () => setPlayingId(null));
		audio.play().catch(() => setPlayingId(null));
		setAudioElement(audio);
		setPlayingId(sound.id);
	};

	return (
		<PanelView title="音频" contentClassName="h-full flex flex-col">
			<div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-6 text-center">
				<HugeiconsIcon
					icon={MusicNote03Icon}
					className="text-muted-foreground size-9"
					strokeWidth={1.25}
				/>
				<p className="text-muted-foreground text-sm text-balance">
					可从左侧「素材」或 Cobrush 资产库导入音频
				</p>
				<Button
					variant="outline"
					size="sm"
					className="gap-1.5"
					onClick={() => setActiveTab("media")}
				>
					<HugeiconsIcon icon={Folder03Icon} className="size-4" />
					前往素材导入
				</Button>
			</div>

			{savedSounds.length > 0 && (
				<div className="border-t pt-3">
					<p className="text-muted-foreground mb-2 text-xs">已保存音效</p>
					<ScrollArea className="max-h-48">
						<div className="flex flex-col gap-2">
							{savedSounds.map((saved) => {
								const sound = toSoundEffect(saved);
								const isPlaying = playingId === sound.id;
								return (
									<div
										key={sound.id}
										className="flex items-center justify-between gap-2 rounded-sm px-1 py-1"
									>
										<button
											type="button"
											onClick={() => togglePreview(sound)}
											className="flex min-w-0 flex-1 items-center gap-2 text-left"
										>
											<HugeiconsIcon
												icon={isPlaying ? PauseIcon : PlayIcon}
												className="size-4 shrink-0"
											/>
											<span className="truncate text-xs">{sound.name}</span>
										</button>
										<Button
											variant="text"
											size="icon"
											onClick={() => void addSoundToTimeline({ sound })}
											title="添加到时间轴"
										>
											<HugeiconsIcon icon={PlusSignIcon} className="size-4" />
										</Button>
									</div>
								);
							})}
						</div>
					</ScrollArea>
				</div>
			)}
		</PanelView>
	);
}
