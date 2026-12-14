import { create } from "zustand";
import { persist } from "zustand/middleware";

interface CanvasViewPreferences {
  showPixelGrid: boolean;
  showTileGrid: boolean;
  showRulers: boolean;
  tileWidth: number;
  tileHeight: number;
  setPreferences: (
    preferences: Partial<Omit<CanvasViewPreferences, "setPreferences">>,
  ) => void;
}

export const useCanvasViewStore = create<CanvasViewPreferences>()(
  persist(
    (set) => ({
      showPixelGrid: false,
      showTileGrid: false,
      showRulers: false,
      tileWidth: 16,
      tileHeight: 16,
      setPreferences: (preferences) => set(preferences),
    }),
    { name: "pixaletos-canvas-view" },
  ),
);
