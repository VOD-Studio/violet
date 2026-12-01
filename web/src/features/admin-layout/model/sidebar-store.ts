import { create } from "zustand";
import { persist } from "zustand/middleware";

/** 只持久化普通桌面页面板宽度；编辑器和窄屏不写入这项偏好。 */
interface AdminSidebarState {
	collapsed: boolean;
	toggle: () => void;
}

export const useAdminSidebarStore = create<AdminSidebarState>()(
	persist(
		(set) => ({
			collapsed: false,
			toggle: () => set((s) => ({ collapsed: !s.collapsed })),
		}),
		{ name: "admin-sidebar", partialize: ({ collapsed }) => ({ collapsed }) },
	),
);
