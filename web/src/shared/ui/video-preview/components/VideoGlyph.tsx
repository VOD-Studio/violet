import { cn } from "cn";

const SHAPES = {
	play: "M8 5.6c0-1.5 1.6-2.4 2.9-1.6l8.6 5.4c1.2.8 1.2 2.4 0 3.2l-8.6 5.4C9.6 18.8 8 17.9 8 16.4Z",
	pause: "M7.5 4.5h1.2c.9 0 1.6.7 1.6 1.6v11.8c0 .9-.7 1.6-1.6 1.6H7.5c-.9 0-1.6-.7-1.6-1.6V6.1c0-.9.7-1.6 1.6-1.6Zm7.8 0h1.2c.9 0 1.6.7 1.6 1.6v11.8c0 .9-.7 1.6-1.6 1.6h-1.2c-.9 0-1.6-.7-1.6-1.6V6.1c0-.9.7-1.6 1.6-1.6Z",
	replay: "M12 4.2a7.8 7.8 0 1 0 7.8 7.8.95.95 0 0 0-1.9 0A5.9 5.9 0 1 1 12 6.1c1.5 0 2.9.6 4 1.5l-1.7 1.7c-.4.4-.1 1.1.5 1.1h4.3c.4 0 .7-.3.7-.7V5.4c0-.6-.7-.9-1.1-.5l-1.4 1.4A7.8 7.8 0 0 0 12 4.2Z",
};

/** 播放器自己的圆角图形，24 × 24。 */
export function VideoGlyph({
	shape,
	className,
}: {
	shape: keyof typeof SHAPES;
	className?: string;
}) {
	return (
		<svg aria-hidden="true" viewBox="0 0 24 24" className={cn("size-5", className)}>
			<path d={SHAPES[shape]} fill="currentColor" />
		</svg>
	);
}
