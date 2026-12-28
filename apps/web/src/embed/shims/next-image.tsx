import React from "react";

export interface ImageProps
	extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src"> {
	src: string | { src: string };
	alt: string;
	fill?: boolean;
	unoptimized?: boolean;
	priority?: boolean;
	quality?: number;
	placeholder?: string;
	blurDataURL?: string;
}

function normalizeAssetSrc(rawSrc: string): string {
	if (
		rawSrc.startsWith("/") &&
		!rawSrc.startsWith("//") &&
		!rawSrc.startsWith("/@")
	) {
		return `.${rawSrc}`;
	}
	return rawSrc;
}

const Image = React.forwardRef<HTMLImageElement, ImageProps>(
	(
		{
			src,
			alt,
			fill,
			unoptimized: _unoptimized,
			priority: _priority,
			quality: _quality,
			placeholder: _placeholder,
			blurDataURL: _blurDataURL,
			style,
			...rest
		},
		ref,
	) => {
		const resolvedSrc = normalizeAssetSrc(
			typeof src === "string" ? src : src.src,
		);
		const mergedStyle: React.CSSProperties | undefined = fill
			? {
					position: "absolute",
					height: "100%",
					width: "100%",
					inset: 0,
					...style,
				}
			: style;

		return (
			<img
				ref={ref}
				src={resolvedSrc}
				alt={alt}
				style={mergedStyle}
				{...rest}
			/>
		);
	},
);

Image.displayName = "Image";

export default Image;
