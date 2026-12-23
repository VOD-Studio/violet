/** 聊天窗口和后台共用的贴纸图形，画在 64×64 的格子里 */
export const SEND =
	'<path d="M7 29L56 8L45 53L30 41Z" fill="#ffffff"/><path d="M56 8L30 41L27 55L21 35Z" fill="#cfe8ff"/><path d="M56 8L30 41" fill="none" stroke="#43355f" stroke-width="3"/>';
export const MORE =
	'<circle cx="13" cy="32" r="8" fill="#ff9dbb" stroke="#43355f" stroke-width="3"/><circle cx="32" cy="32" r="8" fill="#ffdf70" stroke="#43355f" stroke-width="3"/><circle cx="51" cy="32" r="8" fill="#8fcdff" stroke="#43355f" stroke-width="3"/>';
export const BACK = '<path d="M41 12Q44 9 47 12T47 19L34 32L47 45Q50 49 47 52T41 52L23 36Q19 32 23 28Z" fill="#ff9dbb"/>';
export const ADD =
	'<path d="M32 13V51M13 32H51" fill="none" stroke="#43355f" stroke-width="16"/><path d="M32 13V51M13 32H51" fill="none" stroke="#8fe3c6" stroke-width="9.5"/>';
export const CLOSE =
	'<path d="M17 17L47 47M47 17L17 47" fill="none" stroke="#43355f" stroke-width="15"/><path d="M17 17L47 47M47 17L17 47" fill="none" stroke="#ff9dbb" stroke-width="8.5"/>';
export const TRASH =
	'<path d="M14 21H50L46 51Q45.5 56 40 56H24Q18.5 56 18 51Z" fill="#c9b5ff"/><path d="M10 14H54Q57 14 57 18T54 22H10Q7 22 7 18T10 14ZM25 14V11Q25 7 29 7H35Q39 7 39 11V14Z" fill="#e4daff"/><path d="M27 31v14M37 31v14" fill="none" stroke="#43355f" stroke-width="3"/>';
export const DOC =
	'<path d="M16 6H38L52 20V52Q52 58 46 58H16Q10 58 10 52V12Q10 6 16 6Z" fill="#ffffff"/><path d="M38 6V14Q38 20 44 20H52Z" fill="#ffdf70"/><path d="M20 21h9" fill="none" stroke="#ff8fae" stroke-width="3"/><circle cx="23" cy="38" r="2.1" fill="#43355f" stroke="none"/><circle cx="39" cy="38" r="2.1" fill="#43355f" stroke="none"/><path d="M28 41.5q1.5 2 3 0q1.5 2 3 0" fill="none" stroke="#43355f" stroke-width="2"/><ellipse cx="18.5" cy="43" rx="2.6" ry="1.7" fill="#ff8fae" stroke="none"/><ellipse cx="43.5" cy="43" rx="2.6" ry="1.7" fill="#ff8fae" stroke="none"/>';
export const HEART =
	'<path d="M32 55C14 43 7 33 7 23A13 13 0 0 1 32 17A13 13 0 0 1 57 23C57 33 50 43 32 55Z" fill="#ff7fa2"/><path d="M14.5 23Q15 17 20 16" fill="none" stroke="#ffffff" stroke-width="3" opacity=".9"/>';
export const PICTURE =
	'<rect x="6" y="11" width="52" height="43" rx="9" fill="#ffffff"/><rect x="13" y="18" width="38" height="29" rx="4" fill="#cfe8ff" stroke="none"/><circle cx="41" cy="26.5" r="4.5" fill="#ffdf70" stroke-width="2.5"/><path d="M13.5 46.5L25 30Q27 27.5 29 30L36 39L38.5 36Q40.5 34 42.5 36L50.5 46.5Z" fill="#8fe3c6" stroke-width="2.5"/>';
export const CLOCK =
	'<path d="M16 53L11 59M48 53L53 59" fill="none" stroke="#43355f" stroke-width="5"/><circle cx="32" cy="33" r="24" fill="#ffdf70"/><circle cx="32" cy="33" r="17" fill="#ffffff"/><path d="M32 23V33L39 37" fill="none" stroke="#43355f" stroke-width="3"/><path d="M12 30Q14 20 21 16" fill="none" stroke="#ffffff" stroke-width="3" opacity=".9"/>';

/** 贴纸的白边：同样的图形全部改成白色，再把线加粗 */
const edge = (shape: string) =>
	shape
		.replace(/ opacity="[^"]*"/g, "")
		.replace(/(fill|stroke)="(?!none)[^"]*"/g, '$1="#fff"')
		.replace(/stroke-width="([\d.]+)"/g, (_, width) => `stroke-width="${Number(width) + 8}"`);

/** 贴纸图标的 SVG 内容，白边在下，图形在上 */
export const outlined = (shape: string) => `<g stroke="#fff" stroke-width="11">${edge(shape)}</g>${shape}`;
