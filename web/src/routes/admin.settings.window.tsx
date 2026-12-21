import { AvatarPicker } from "@entities/media/ui/AvatarPicker";
import {
	useUpdateWindowSettings,
	useWindowCitySearch,
	useWindowSettings,
} from "@features/admin-settings/api/queries";
import type {
	WindowCityDTO,
	WindowPhotoSlot,
	WindowSettingsDTO,
} from "@features/admin-settings/model/types";
import { SettingsSubPage } from "@features/admin-settings/ui/SettingsSubPage";
import { Field, SettingsSection } from "@features/admin-settings/ui/settings-fields";
import { useSettingsForm } from "@features/admin-settings/ui/use-settings-form";
import { createFileRoute } from "@tanstack/react-router";
import { Button, Combobox, type FieldControlProps } from "@violet/ui";
import { useState } from "react";

const SLOTS: { slot: WindowPhotoSlot; label: string }[] = [
	{ slot: "clear", label: "晴天" },
	{ slot: "cloudy", label: "阴天与雾天" },
	{ slot: "rain", label: "雨天" },
	{ slot: "snow", label: "雪天" },
	{ slot: "night", label: "夜里" },
];

const describeCity = (c: WindowCityDTO) =>
	[c.name, c.region, c.country].filter(Boolean).join(" · ");

/** 城市搜索：Combobox 停手 300ms 后查询，选中一项就交给 onPick。 */
function CitySearch({
	onPick,
	...wired
}: { onPick: (city: WindowCityDTO) => void } & Partial<FieldControlProps>) {
	const [q, setQ] = useState("");
	const { data, isFetching, isError } = useWindowCitySearch(q);
	const cities = data ?? [];
	const keyOf = (c: WindowCityDTO) => `${c.latitude},${c.longitude}`;
	return (
		<Combobox
			{...wired}
			placeholder="输入城市名，如 杭州"
			maxLength={40}
			options={cities.map((c) => ({
				value: keyOf(c),
				label: describeCity(c),
				meta: c.timezone,
			}))}
			loading={isFetching}
			onSearch={(query) => setQ(query.trim())}
			emptyText={(query) =>
				isError ? "城市搜索暂时不可用，稍后再试" : `没有找到「${query}」`
			}
			value=""
			onValueChange={(value) => {
				const city = cities.find((c) => keyOf(c) === value);
				if (city) onPick(city);
			}}
		/>
	);
}

/** 已选城市：名称、时区与坐标，加一个「清除」。 */
function CityValue({ city, onClear }: { city: WindowCityDTO; onClear: () => void }) {
	return (
		<div className="flex items-center justify-between gap-4 rounded-xl bg-muted px-3 py-2">
			<div className="min-w-0">
				<p className="truncate text-sm font-medium">{describeCity(city)}</p>
				<p className="text-xs text-muted-foreground">
					{city.timezone} · {city.latitude.toFixed(2)}, {city.longitude.toFixed(2)}
				</p>
			</div>
			<Button type="button" variant="ghost" size="sm" onClick={onClear}>
				清除
			</Button>
		</div>
	);
}

function WindowSettingsPage() {
	const { watch, setValue, isLoading, isPending, onSubmit, dirtyCount, discard } =
		useSettingsForm<WindowSettingsDTO, WindowSettingsDTO>(
			useWindowSettings(),
			useUpdateWindowSettings(),
			(data) => ({
				city: data.city,
				photos: { ...data.photos },
			}),
		);
	const city = watch("city");

	return (
		<SettingsSubPage
			title="窗"
			description="全站背景里那扇窗：按你所在城市的天气换窗外照片；季节装饰由读者在自己设备上选。"
			isLoading={isLoading}
			isPending={isPending}
			onSubmit={onSubmit}
			dirtyCount={dirtyCount}
			onDiscard={discard}
		>
			<SettingsSection title="城市">
				<Field
					label="天气取自"
					description="天气每 15 分钟从 Open-Meteo 更新一次；不填城市时窗只画默认的景"
				>
					{city ? (
						<CityValue
							city={city}
							onClear={() => setValue("city", null, { shouldDirty: true })}
						/>
					) : (
						<CitySearch onPick={(c) => setValue("city", c, { shouldDirty: true })} />
					)}
				</Field>
				{city ? (
					<Field label="换一座城市">
						<CitySearch onPick={(c) => setValue("city", c, { shouldDirty: true })} />
					</Field>
				) : null}
			</SettingsSection>

			<SettingsSection title="窗外照片" note="读者开了减弱动态时不播放切换动画">
				<Field
					label="五种天气"
					description="每种天气一张，夜里不分天气用同一张；没设置的用内置的默认景"
				>
					<div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
						{SLOTS.map(({ slot, label }) => (
							<div key={slot} className="flex flex-col items-start gap-1.5">
								<AvatarPicker
									shape="square"
									sizeClassName="aspect-3/4 w-full"
									alt={`${label}的窗外`}
									pickerTitle={`选择${label}的窗外照片`}
									value={watch(`photos.${slot}`) ?? ""}
									onChange={(file) =>
										setValue(`photos.${slot}`, file?.url ?? "", {
											shouldDirty: true,
										})
									}
								/>
								<span className="text-sm">{label}</span>
							</div>
						))}
					</div>
				</Field>
			</SettingsSection>
		</SettingsSubPage>
	);
}

export const Route = createFileRoute("/admin/settings/window")({
	component: WindowSettingsPage,
});
