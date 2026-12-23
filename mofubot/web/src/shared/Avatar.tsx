/** 默认头像：一团毛茸茸的小动物，颜色跟随主题色 */
export function Avatar({ src, name }: { src?: string; name: string }) {
	if (src) return <img class="avatar" src={src} alt={name} />;
	return (
		<svg class="avatar" viewBox="0 0 64 64" role="img" aria-label={name}>
			<circle cx="32" cy="32" r="32" fill="currentColor" opacity=".16" />
			<path d="M17 25c-3-8-2-14 1-15 4-1 8 4 10 9M47 25c3-8 2-14-1-15-4-1-8 4-10 9" fill="currentColor" />
			<path
				d="M32 15c4 0 6 2 9 3s6 1 8 5 1 6 3 9 1 7-1 10-3 5-6 7-5 4-8 4-3 1-5 1-2-1-5-1-5-2-8-4-5-4-6-7-3-6-1-10 1-5 3-9 5-4 8-5 5-3 9-3Z"
				fill="currentColor"
			/>
			<g fill="#fff">
				<ellipse cx="24.5" cy="34" rx="3.4" ry="4" />
				<ellipse cx="39.5" cy="34" rx="3.4" ry="4" />
			</g>
			<g fill="#2b2320">
				<circle cx="25" cy="34.6" r="2" />
				<circle cx="39" cy="34.6" r="2" />
			</g>
			<path
				d="M29.5 41.5c1 1.4 2 1.4 2.5 0 .5 1.4 1.5 1.4 2.5 0"
				fill="none"
				stroke="#fff"
				stroke-width="1.8"
				stroke-linecap="round"
			/>
		</svg>
	);
}
