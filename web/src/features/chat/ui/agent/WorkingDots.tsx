/** 还没有具体在做哪件事时，三个小点绕着转。 */
export function WorkingDots() {
	return (
		<span aria-hidden="true" className="grid size-8.5 shrink-0 place-items-center">
			<svg
				aria-hidden="true"
				viewBox="-12 -12 24 24"
				data-running="true"
				className="size-6 overflow-visible fill-primary"
			>
				<g className="wd-tilt">
					{[0, 1, 2].map((i) => (
						<circle key={i} r="2" className={`wd-orbit wd-orbit-${i}`} />
					))}
				</g>
			</svg>
		</span>
	);
}
