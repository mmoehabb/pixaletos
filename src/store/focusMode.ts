import { create } from "zustand";
import { useAppStore } from "./index";

type Drawer = "left" | "right";

export const useFocusMode = create<{
  isFocusMode: boolean;
  openDrawer: Drawer | null;
  toggleFocusMode: () => void;
  toggleDrawer: (drawer: Drawer) => void;
  closeDrawer: () => void;
}>((set, get) => ({
  isFocusMode: false,
  openDrawer: null,
  toggleFocusMode: () => {
    const entering = !get().isFocusMode;
    if (entering) useAppStore.getState().setIsPlaying(false);
    set({ isFocusMode: entering, openDrawer: null });
  },
  toggleDrawer: (drawer) =>
    set(({ openDrawer }) => ({
      openDrawer: openDrawer === drawer ? null : drawer,
    })),
  closeDrawer: () => set({ openDrawer: null }),
}));
