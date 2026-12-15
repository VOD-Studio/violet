/**
 * 纸面单页内放置的一个主栏片段（完整块，或超长条目按要点切分后的跨页片段）。
 */
export interface PlacedPaperSlice {
	/** 对应的 PaperBlock ID */
	id: string;
	/** 发生跨页切分时的起始要点下标（含） */
	bulletStart?: number;
	/** 发生跨页切分时的结束要点下标（不含） */
	bulletEnd?: number;
	/** 是否为首片；未切分时视为 true */
	isFirstSlice?: boolean;
	/** 是否为末片；未切分时视为 true */
	isLastSlice?: boolean;
}

/**
 * 单个主栏块的实测排版尺寸，供分页器决定整块落页或按要点跨页切分。
 */
export interface BlockMetrics {
	/** 整块高度（不可切分块直接使用） */
	totalHeight: number;
	/** 首片在要点列表之前的固定头部高度（含块顶距、区块标题、条目标题、元信息与 ul 上边距） */
	headHeight: number;
	/** 续片落在续页顶部时的头部高度（含「区块（续）」与「条目（续）」标题） */
	contHeadHeight: number;
	/** 末片在要点列表之后的尾部高度（技术标签、外链与容器底内边距） */
	tailHeight: number;
	/** 各条要点的实测高度（按文档顺序）；不可切分块为空数组 */
	bulletHeights: number[];
	/** `hard` 要点与其紧邻 `sol` 要点配对的起始下标集合，分页时优先保持同页 */
	pairedHardIndices?: ReadonlySet<number>;
}

interface BulletGroup {
	start: number;
	end: number;
	height: number;
}

function buildBulletGroups(
	bulletHeights: number[],
	pairedHardIndices: ReadonlySet<number> | undefined,
	maxSingleGroupHeight: number,
): BulletGroup[] {
	const groups: BulletGroup[] = [];
	let i = 0;
	while (i < bulletHeights.length) {
		const h0 = bulletHeights[i] ?? 0;
		const h1 = bulletHeights[i + 1] ?? 0;
		if (
			pairedHardIndices?.has(i) &&
			i + 1 < bulletHeights.length &&
			h0 + h1 <= maxSingleGroupHeight
		) {
			groups.push({ start: i, end: i + 2, height: h0 + h1 });
			i += 2;
		} else {
			groups.push({ start: i, end: i + 1, height: h0 });
			i += 1;
		}
	}
	return groups;
}

/**
 * 按实测高度将主栏块打包进各页；当含要点的长条目无法整块放入当前页时，
 * 在不产生孤立标题、孤立尾部且尽量不拆散「难点/方案」对的前提下按要点跨页切分。
 *
 * @param ids - 文档顺序的主栏块 ID 列表
 * @param metricsMap - 各块实测尺寸映射
 * @param capFirst - 首页主栏可用高度（像素）
 * @param capRest - 续页主栏可用高度（像素）
 * @returns 每页放置的片段序列及末页填充率（0–1）
 */
export function packMainSlices(
	ids: string[],
	metricsMap: Record<string, BlockMetrics>,
	capFirst: number,
	capRest: number,
): { pages: PlacedPaperSlice[][]; fill: number } {
	const pages: PlacedPaperSlice[][] = [[]];
	let used = 0;
	let cap = capFirst;

	const startNewPage = () => {
		pages.push([]);
		used = 0;
		cap = capRest;
	};

	const pushSlice = (slice: PlacedPaperSlice, height: number) => {
		pages[pages.length - 1]?.push(slice);
		used += height;
	};

	for (const id of ids) {
		const m = metricsMap[id];
		if (!m || m.bulletHeights.length === 0) {
			const h = m?.totalHeight ?? 0;
			const current = pages[pages.length - 1];
			if (current && current.length > 0 && used + h > cap) {
				startNewPage();
			}
			pushSlice({ id }, h);
			continue;
		}

		const n = m.bulletHeights.length;
		let totalBulletsH = 0;
		for (const bh of m.bulletHeights) totalBulletsH += bh;
		const fullH = m.headHeight + totalBulletsH + m.tailHeight;

		if (used + fullH <= cap) {
			pushSlice({ id }, fullH);
			continue;
		}

		const maxGroupH = Math.max(0, capRest - m.contHeadHeight);
		const groups = buildBulletGroups(m.bulletHeights, m.pairedHardIndices, maxGroupH);

		// 单组要点不可切分，整块移至下一页
		if (groups.length <= 1) {
			const current = pages[pages.length - 1];
			if (current && current.length > 0) {
				startNewPage();
			}
			pushSlice({ id }, fullH);
			continue;
		}

		const current = pages[pages.length - 1];
		let gIdx = 0;

		if (current && current.length > 0) {
			// 尝试在当前页放下首片（至少 1 组要点，且保证后续页至少留 1 组要点避免孤立尾部）
			const avail = cap - used - m.headHeight;
			let acc = 0;
			let lastFit = -1;
			for (let gi = 0; gi < groups.length - 1; gi++) {
				const g = groups[gi];
				if (!g) break;
				if (acc + g.height <= avail) {
					acc += g.height;
					lastFit = gi;
				} else {
					break;
				}
			}

			if (lastFit >= 0) {
				const endBullet = groups[lastFit]?.end ?? 0;
				pushSlice(
					{
						id,
						bulletStart: 0,
						bulletEnd: endBullet,
						isFirstSlice: true,
						isLastSlice: false,
					},
					m.headHeight + acc,
				);
				gIdx = lastFit + 1;
				startNewPage();
			} else {
				startNewPage();
			}
		}

		// 若尚未切分（已切到新空页），先检查整块是否能直接落满本页
		if (gIdx === 0) {
			if (fullH <= cap) {
				pushSlice({ id }, fullH);
				continue;
			}

			// 单条目超过一整页，从本页起拆出首片
			const avail = cap - m.headHeight;
			let acc = 0;
			let lastFit = -1;
			for (let gi = 0; gi < groups.length; gi++) {
				const g = groups[gi];
				if (!g) break;
				if (acc + g.height <= avail || lastFit < 0) {
					acc += g.height;
					lastFit = gi;
				} else {
					break;
				}
			}
			// 防止全部要点落本页而仅剩尾部被孤立到下一页
			if (lastFit === groups.length - 1 && lastFit > 0) {
				acc -= groups[lastFit]?.height ?? 0;
				lastFit -= 1;
			}
			const isLast = lastFit === groups.length - 1;
			pushSlice(
				{
					id,
					bulletStart: 0,
					bulletEnd: groups[lastFit]?.end ?? n,
					isFirstSlice: true,
					isLastSlice: isLast,
				},
				m.headHeight + acc + (isLast ? m.tailHeight : 0),
			);
			gIdx = lastFit + 1;
			if (!isLast) {
				startNewPage();
			}
		}

		// 续片循环
		while (gIdx < groups.length) {
			let remBulletsH = 0;
			for (let gi = gIdx; gi < groups.length; gi++) {
				remBulletsH += groups[gi]?.height ?? 0;
			}

			if (m.contHeadHeight + remBulletsH + m.tailHeight <= cap) {
				pushSlice(
					{
						id,
						bulletStart: groups[gIdx]?.start ?? 0,
						bulletEnd: n,
						isFirstSlice: false,
						isLastSlice: true,
					},
					m.contHeadHeight + remBulletsH + m.tailHeight,
				);
				break;
			}

			const avail = cap - m.contHeadHeight;
			let acc = 0;
			let lastFit = gIdx - 1;
			for (let gi = gIdx; gi < groups.length; gi++) {
				const g = groups[gi];
				if (!g) break;
				if (acc + g.height <= avail || lastFit < gIdx) {
					acc += g.height;
					lastFit = gi;
				} else {
					break;
				}
			}
			// 避免仅剩尾部孤立到下一页
			if (lastFit === groups.length - 1 && lastFit > gIdx) {
				acc -= groups[lastFit]?.height ?? 0;
				lastFit -= 1;
			}
			const isLast = lastFit === groups.length - 1;
			pushSlice(
				{
					id,
					bulletStart: groups[gIdx]?.start ?? 0,
					bulletEnd: groups[lastFit]?.end ?? n,
					isFirstSlice: false,
					isLastSlice: isLast,
				},
				m.contHeadHeight + acc + (isLast ? m.tailHeight : 0),
			);
			gIdx = lastFit + 1;
			if (!isLast) {
				startNewPage();
			}
		}
	}

	return { pages, fill: cap > 0 ? Math.min(1, used / cap) : 1 };
}

/**
 * 将实测分页计划与当前最新块列表对齐：过滤失效块、校验切片要点区间完整性，
 * 并把新增块补到末页，避免文档编辑后尚未重测的瞬间出现漏项或越界。
 *
 * @param ids - 当前文档顺序的块 ID 列表
 * @param planned - 上一次实测得到的分页计划
 * @param bulletCounts - 各块当前的可见要点数量映射
 */
export function placeSlices(
	ids: string[],
	planned: PlacedPaperSlice[][] | undefined,
	bulletCounts: Record<string, number>,
): PlacedPaperSlice[][] {
	const validIds = new Set(ids);
	const rawPages = (planned && planned.length > 0 ? planned : [[]]).map((pg) =>
		pg.filter((s) => validIds.has(s.id)),
	);

	// 校验每个被切分块的要点区间是否完整覆盖 [0, bulletCount)
	const slicesById = new Map<string, PlacedPaperSlice[]>();
	for (const pg of rawPages) {
		for (const s of pg) {
			const list = slicesById.get(s.id);
			if (list) list.push(s);
			else slicesById.set(s.id, [s]);
		}
	}
	const invalidSplitIds = new Set<string>();
	for (const [id, slices] of slicesById) {
		const isSplit =
			slices.length > 1 ||
			slices.some((s) => s.bulletStart !== undefined || s.bulletEnd !== undefined);
		if (!isSplit) continue;
		const total = bulletCounts[id] ?? 0;
		let expectedStart = 0;
		let ok = total > 0;
		for (const s of slices) {
			const start = s.bulletStart;
			const end = s.bulletEnd;
			if (start !== expectedStart || end === undefined || end <= start || end > total) {
				ok = false;
				break;
			}
			expectedStart = end;
		}
		if (!ok || expectedStart !== total) {
			invalidSplitIds.add(id);
		}
	}

	const collapsedSeen = new Set<string>();
	const reconciledPages = rawPages.map((pg) => {
		const next: PlacedPaperSlice[] = [];
		for (const s of pg) {
			if (invalidSplitIds.has(s.id)) {
				if (!collapsedSeen.has(s.id)) {
					collapsedSeen.add(s.id);
					next.push({ id: s.id });
				}
				continue;
			}
			next.push(s);
		}
		return next;
	});

	const seen = new Set<string>();
	for (const pg of reconciledPages) {
		for (const s of pg) seen.add(s.id);
	}
	const lastPage = reconciledPages[reconciledPages.length - 1];
	if (lastPage) {
		for (const id of ids) {
			if (!seen.has(id)) lastPage.push({ id });
		}
	}

	const orderMap = new Map<string, number>();
	ids.forEach((id, i) => {
		orderMap.set(id, i);
	});
	const flat: [PlacedPaperSlice, number, number][] = [];
	reconciledPages.forEach((pg, pi) => {
		pg.forEach((s, si) => {
			flat.push([s, pi, si]);
		});
	});
	flat.sort((a, b) => {
		const oa = orderMap.get(a[0].id) ?? 0;
		const ob = orderMap.get(b[0].id) ?? 0;
		if (oa !== ob) return oa - ob;
		const sa = a[0].bulletStart ?? 0;
		const sb = b[0].bulletStart ?? 0;
		if (sa !== sb) return sa - sb;
		if (a[1] !== b[1]) return a[1] - b[1];
		return a[2] - b[2];
	});

	const out: PlacedPaperSlice[][] = reconciledPages.map(() => []);
	let lastIdx = 0;
	for (const [slice, pi] of flat) {
		const target = Math.max(pi, lastIdx);
		out[target]?.push(slice);
		lastIdx = target;
	}
	return out.filter((pg, idx) => pg.length > 0 || idx === 0);
}
