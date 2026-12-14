import { registerCanvasInteractionFinisher } from "../../store/workspace";
import { useCanvasViewStore } from "../../store/canvasView";
import { CanvasRulers } from "./CanvasRulers";
import {
  runAction,
  useInputSettings,
  usePressureSettings,
  pressureFactor,
  penButton,
} from "../../input/settings";
import React, {
  useRef,
  useEffect,
  useState,
  useCallback,
  useMemo,
} from "react";
import { Application, extend } from "@pixi/react";
import {
  Container,
  Sprite,
  Graphics as PixiGraphics,
  Texture,
  BufferImageSource,
} from "pixi.js";
import { useAppStore } from "../../store";
import { useReferenceViewStore } from "../../store/referenceView";
import type { Command, Tool } from "../../types";
import {
  computeScaledBounds,
  getScaleHandlePositions,
  getSelectionBounds,
  scaleSelectionRegion,
  type ScaleHandle,
  type SelectionBounds,
} from "../../utils/transforms";
import {
  pickLockedDirection,
  projectOntoLockedDirection,
  type LockedDirection,
  type Point,
} from "../../utils/brushLock";

extend({ Container, Sprite, Graphics: PixiGraphics });

const CanvasLayer = ({
  data,
  opacity,
  visible,
  dimensions,
  zIndex,
  version,
}: {
  data: Uint8ClampedArray;
  opacity: number;
  visible: boolean;
  dimensions: { width: number; height: number };
  zIndex?: number;
  version?: number;
}) => {
  const textureRef = useRef<Texture | null>(null);
  const [, forceRender] = useState(0);

  useEffect(() => {
    const source = new BufferImageSource({
      resource: data,
      width: dimensions.width,
      height: dimensions.height,
      format: "rgba8unorm",
      scaleMode: "nearest",
    });
    textureRef.current = new Texture({ source });
    forceRender((v) => v + 1);

    return () => {
      if (textureRef.current) textureRef.current.destroy(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dimensions]); // intentionally avoiding recreating texture just because 'data' instance might swap

  useEffect(() => {
    if (textureRef.current) {
      const source = textureRef.current.source as BufferImageSource;
      source.resource = data;
      source.update();
      forceRender((v) => v + 1);
    }
  }, [data, version]);

  if (!textureRef.current) return null;

  return (
    <pixiSprite
      texture={textureRef.current}
      alpha={opacity}
      visible={visible}
      zIndex={zIndex}
    />
  );
};

const SelectionOverlay = ({
  dimensions,
  selection,
  zoom,
  currentTool,
  rotatePivot,
  scaleBounds,
}: {
  dimensions: { width: number; height: number };
  selection: Uint8Array | null;
  zoom: number;
  currentTool: Tool;
  rotatePivot: { x: number; y: number } | null;
  scaleBounds: SelectionBounds | null;
}) => {
  const draw = useCallback(
    (g: PixiGraphics) => {
      g.clear();
      if (!selection) return;

      let hasSel = false;
      for (let i = 0; i < selection.length; i++) {
        if (selection[i]) {
          hasSel = true;
          break;
        }
      }

      if (!hasSel) {
        g.beginFill(0x000000, 0.6);
        g.drawRect(0, 0, dimensions.width, dimensions.height);
        g.endFill();
        return;
      }

      // Draw dimming for unselected pixels using horizontal spans to optimize
      g.beginFill(0x000000, 0.6);
      for (let y = 0; y < dimensions.height; y++) {
        let spanStartX = -1;
        for (let x = 0; x < dimensions.width; x++) {
          const isSelected = selection[y * dimensions.width + x];
          if (!isSelected) {
            if (spanStartX === -1) {
              spanStartX = x;
            }
          } else {
            if (spanStartX !== -1) {
              g.drawRect(spanStartX, y, x - spanStartX, 1);
              spanStartX = -1;
            }
          }
        }
        if (spanStartX !== -1) {
          g.drawRect(spanStartX, y, dimensions.width - spanStartX, 1);
        }
      }
      g.endFill();

      // Draw borders around selected pixels (1 screen pixel thick)
      g.lineStyle(1 / zoom, 0xffffff, 0.8);

      const isSel = (x: number, y: number) => {
        if (x < 0 || x >= dimensions.width || y < 0 || y >= dimensions.height)
          return false;
        return selection[y * dimensions.width + x] === 1;
      };

      for (let y = 0; y < dimensions.height; y++) {
        for (let x = 0; x < dimensions.width; x++) {
          if (selection[y * dimensions.width + x]) {
            // Check top
            if (!isSel(x, y - 1)) {
              g.moveTo(x, y);
              g.lineTo(x + 1, y);
            }
            // Check bottom
            if (!isSel(x, y + 1)) {
              g.moveTo(x, y + 1);
              g.lineTo(x + 1, y + 1);
            }
            // Check left
            if (!isSel(x - 1, y)) {
              g.moveTo(x, y);
              g.lineTo(x, y + 1);
            }
            // Check right
            if (!isSel(x + 1, y)) {
              g.moveTo(x + 1, y);
              g.lineTo(x + 1, y + 1);
            }
          }
        }
      }

      if (currentTool === "rotate") {
        let minX = dimensions.width,
          minY = dimensions.height,
          maxX = -1,
          maxY = -1;
        for (let py = 0; py < dimensions.height; py++) {
          for (let px = 0; px < dimensions.width; px++) {
            if (selection[py * dimensions.width + px]) {
              if (px < minX) minX = px;
              if (py < minY) minY = py;
              if (px > maxX) maxX = px;
              if (py > maxY) maxY = py;
            }
          }
        }

        if (minX <= maxX && minY <= maxY) {
          // Draw bounding box
          g.beginFill(0x000000, 0); // Transparent fill so it doesn't pick up the next fill
          g.lineStyle(1 / zoom, 0x00ff00, 0.8);
          g.drawRect(minX, minY, maxX - minX + 1, maxY - minY + 1);
          g.endFill();

          // Draw rotation handle
          const handleX = maxX + 0.5; // Offset to edge
          const handleY = minY - 0.5;
          g.beginFill(0xffffff);
          g.lineStyle(1 / zoom, 0x00ff00, 1);
          g.drawCircle(handleX, handleY, 3 / zoom);
          g.endFill();

          // Draw pivot
          const pivot = rotatePivot || {
            x: (minX + maxX) / 2,
            y: (minY + maxY) / 2,
          };
          g.lineStyle(1.5 / zoom, 0xff0000, 1);
          g.moveTo(pivot.x - 3 / zoom, pivot.y);
          g.lineTo(pivot.x + 3 / zoom, pivot.y);
          g.moveTo(pivot.x, pivot.y - 3 / zoom);
          g.lineTo(pivot.x, pivot.y + 3 / zoom);
        }
      }

      if (currentTool === "scale") {
        const bounds =
          scaleBounds ||
          getSelectionBounds(selection, dimensions.width, dimensions.height);
        if (bounds) {
          g.beginFill(0x000000, 0);
          g.lineStyle(1 / zoom, 0x00ff00, 0.8);
          g.drawRect(
            bounds.minX,
            bounds.minY,
            bounds.maxX - bounds.minX + 1,
            bounds.maxY - bounds.minY + 1,
          );
          g.endFill();

          const handles = getScaleHandlePositions(bounds);
          const halfSize = 2.5 / zoom;
          for (const pos of Object.values(handles)) {
            g.beginFill(0xffffff);
            g.lineStyle(1 / zoom, 0x00ff00, 1);
            g.drawRect(
              pos.x - halfSize,
              pos.y - halfSize,
              halfSize * 2,
              halfSize * 2,
            );
            g.endFill();
          }
        }
      }
    },
    [dimensions, selection, zoom, currentTool, rotatePivot, scaleBounds],
  );

  return <pixiGraphics draw={draw} zIndex={1000} />;
};

export const PixelCanvas: React.FC = () => {
  const {
    dimensions,
    layers,
    zoom,
    pan,
    currentTool: selectedTool,
    setPan,
    activeLayerId,
    foregroundColor,
    brushSize: baseBrushSize,
    brushOpacity: baseBrushOpacity,
    pixelPerfect,
    executeCommand,
    updateLayerData,
    selection,
    setSelection,
    setForegroundColor,
    setZoom,
    isPlaying,
    isOnionSkin,
    keyframes,
    activeKeyframeId,
  } = useAppStore();

  // Onion skin: resolve the previous keyframe once and index its layers by id
  // so each trail can be stacked directly behind its matching current layer.
  const activeKeyframeIndex = keyframes.findIndex(
    (frame) => frame.id === activeKeyframeId,
  );
  const prevKeyframe =
    activeKeyframeIndex > 0 ? keyframes[activeKeyframeIndex - 1] : undefined;
  const prevLayersById = new Map(
    (prevKeyframe?.layers || []).map((layer) => [layer.id, layer]),
  );
  const showOnionSkin = isOnionSkin && !isPlaying && !!prevKeyframe;

  const pressureConfig = usePressureSettings((state) => state.settings);
  const pressure = useRef(1);
  const owner = useRef<number | null>(null);
  const buttonState = useRef(-1);
  const previousPressure = useRef(1);
  const transitioning = useRef(false);
  let brushSize = baseBrushSize;
  let brushOpacity = baseBrushOpacity;
  const applyPressure = (e: React.PointerEvent<HTMLDivElement>) => {
    previousPressure.current = pressure.current;
    pressure.current =
      e.pointerType === "pen" ? pressureFactor(e.pressure, pressureConfig) : 1;
    const supportsPressure =
      currentTool === "pencil" || currentTool === "eraser";
    brushSize =
      supportsPressure && pressureConfig.size
        ? Math.max(1, Math.round(baseBrushSize * pressure.current))
        : baseBrushSize;
    brushOpacity =
      supportsPressure && pressureConfig.opacity
        ? baseBrushOpacity * pressure.current
        : baseBrushOpacity;
  };
  const penTool = useRef<Tool | null>(null);
  let currentTool = penTool.current || selectedTool;
  const containerRef = useRef<HTMLDivElement>(null);
  const panningRef = useRef(false);
  const [, renderPanning] = useState(false);
  let isPanning = panningRef.current;
  const setIsPanning = (value: boolean) => {
    isPanning = value;
    panningRef.current = value;
    renderPanning(value);
  };
  const [pointerPosition, setPointerPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);

  const trackPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") {
      setPointerPosition(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    setPointerPosition({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  };
  const drawingRef = useRef(false);
  let isDrawing = drawingRef.current;
  const setIsDrawing = (value: boolean) => {
    isDrawing = value;
    drawingRef.current = value;
  };
  const [activeSelection, setActiveSelection] = useState<Uint8Array | null>(
    null,
  );

  const lastPanPosition = useRef<{ x: number; y: number } | null>(null);
  const startDrawPos = useRef<{ x: number; y: number } | null>(null);
  const lastDrawPos = useRef<{ x: number; y: number } | null>(null);
  const pixelPerfectPoints = useRef<{ x: number; y: number }[]>([]);
  const brushLockAnchor = useRef<Point | null>(null);
  const brushLockScreenAnchor = useRef<Point | null>(null);
  const brushLockedDir = useRef<LockedDirection | null>(null);

  const previewDataRef = useRef<Uint8ClampedArray>(
    new Uint8ClampedArray(dimensions.width * dimensions.height * 4),
  );
  const [previewDataVersion, setPreviewDataVersion] = useState(0);

  // Update previewData array size when dimensions change
  const expectedLength = dimensions.width * dimensions.height * 4;
  if (previewDataRef.current.length !== expectedLength) {
    previewDataRef.current = new Uint8ClampedArray(expectedLength);
  }

  // We will directly mutate layer.data in pencil/eraser to be fast, but we will keep track of diffs
  const strokeDiff = useRef<
    Map<
      number,
      {
        oldColor: { r: number; g: number; b: number; a: number };
        newColor: { r: number; g: number; b: number; a: number };
      }
    >
  >(new Map());

  const canvasRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Reset pivot when selection clears or tool changes
    if (!selection) {
      rotatePivot.current = null;
    }
    if (!selection || currentTool !== "scale") {
      scaleHandle.current = null;
      scaleSrcBounds.current = null;
      scaleDstBounds.current = null;
    }
  }, [selection, currentTool]);

  // Keep a resized, rotated, or imported canvas visible and centred. The
  // previous one-time fit left an altered canvas using stale viewport offsets.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const { activeTabId } = useAppStore.getState();
    const size = `${dimensions.width}x${dimensions.height}`;
    const updateViewportSize = () => {
      const { width, height } = container.getBoundingClientRect();
      const state = useAppStore.getState();
      if (state.activeTabId !== activeTabId) return;
      useReferenceViewStore.getState().setCanvasViewportSize({ width, height });
      const tab = state.tabs.find((item) => item.id === activeTabId);
      const previous = tab?.fittedViewport;
      if (!tab || (previous?.width === width && previous.height === height))
        return;
      const pan =
        previous && tab.fittedSize === size
          ? {
              x: state.pan.x + (width - previous.width) / 2,
              y: state.pan.y + (height - previous.height) / 2,
            }
          : state.pan;
      useAppStore.setState({
        pan,
        tabs: state.tabs.map((item) =>
          item.id === activeTabId
            ? { ...item, fittedViewport: { width, height } }
            : item,
        ),
      });
    };
    const resizeObserver = new ResizeObserver(updateViewportSize);
    resizeObserver.observe(container);
    const fit = () => {
      const containerRect = container.getBoundingClientRect();
      const padding = 60; // Leave some space around the canvas
      const availableWidth = containerRect.width - padding;
      const availableHeight = containerRect.height - padding;

      const zoomX = availableWidth / dimensions.width;
      const zoomY = availableHeight / dimensions.height;
      const initialZoom = Math.max(0.1, Math.floor(Math.min(zoomX, zoomY))); // Integer zoom is usually nicer for pixel art

      setZoom(initialZoom);

      // Position the unscaled canvas center at the workspace center. With the
      // transform origin below set to the canvas center, this keeps the canvas
      // centered at every zoom level and makes that center the zoom pivot.
      const panX = (containerRect.width - dimensions.width) / 2;
      const panY = (containerRect.height - dimensions.height) / 2;
      setPan({ x: panX, y: panY });
    };
    const { tabs } = useAppStore.getState();
    if (tabs.find((tab) => tab.id === activeTabId)?.fittedSize !== size) {
      fit();
      useAppStore.setState((state) => ({
        tabs: state.tabs.map((tab) =>
          tab.id === activeTabId
            ? { ...tab, fittedSize: size, fittedViewport: undefined }
            : tab,
        ),
      }));
    }
    updateViewportSize();
    return () => {
      resizeObserver.disconnect();
    };
  }, [dimensions.width, dimensions.height, setZoom, setPan]);

  const hexToRgb = (hex: string) => {
    const result =
      /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})?$/i.exec(hex);
    return result
      ? {
          r: parseInt(result[1], 16),
          g: parseInt(result[2], 16),
          b: parseInt(result[3], 16),
          a: result[4] ? parseInt(result[4], 16) : 255,
        }
      : { r: 0, g: 0, b: 0, a: 255 };
  };

  const getPixel = (data: Uint8ClampedArray, x: number, y: number) => {
    if (x < 0 || x >= dimensions.width || y < 0 || y >= dimensions.height)
      return { r: 0, g: 0, b: 0, a: 0 };
    const i = (y * dimensions.width + x) * 4;
    return { r: data[i], g: data[i + 1], b: data[i + 2], a: data[i + 3] };
  };

  // Selection masks are tied to canvas dimensions. Treat a stale mask as no
  // selection, rather than silently rejecting every newly added pixel.
  const hasValidSelection =
    selection?.length === dimensions.width * dimensions.height;

  const drawSelectionPixel = (mask: Uint8Array, x: number, y: number) => {
    if (x < 0 || x >= dimensions.width || y < 0 || y >= dimensions.height)
      return;
    mask[y * dimensions.width + x] = 1;
  };

  const drawSelectionBrush = (mask: Uint8Array, x: number, y: number) => {
    const start = -Math.floor((brushSize - 1) / 2);
    const end = start + brushSize - 1;
    for (let offsetY = start; offsetY <= end; offsetY++) {
      for (let offsetX = start; offsetX <= end; offsetX++) {
        drawSelectionPixel(mask, x + offsetX, y + offsetY);
      }
    }
  };

  const drawSelectionBrushLine = (
    mask: Uint8Array,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ) => {
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;

    while (true) {
      drawSelectionBrush(mask, x0, y0);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        y0 += sy;
      }
    }
  };

  const drawPixel = (
    data: Uint8ClampedArray,
    x: number,
    y: number,
    color: { r: number; g: number; b: number; a: number },
    trackDiff: boolean = true,
    ignoreSelection: boolean = false,
  ) => {
    if (x < 0 || x >= dimensions.width || y < 0 || y >= dimensions.height)
      return;
    if (
      !ignoreSelection &&
      hasValidSelection &&
      !selection[y * dimensions.width + x]
    )
      return;

    const i = (y * dimensions.width + x) * 4;
    const oldR = data[i],
      oldG = data[i + 1],
      oldB = data[i + 2],
      oldA = data[i + 3];

    let targetR = color.r;
    let targetG = color.g;
    let targetB = color.b;
    let targetA = color.a;

    // Handle eraser alpha correctly
    if (currentTool === "eraser") {
      targetR = oldR;
      targetG = oldG;
      targetB = oldB;
      targetA = Math.max(0, oldA - Math.round(255 * (brushOpacity / 100)));
      if (targetA === 0) {
        targetR = 0;
        targetG = 0;
        targetB = 0;
      }
    } else if (brushOpacity < 100) {
      // Alpha blending
      const alpha = brushOpacity / 100;
      // We assume color.a is 255 for drawing tools since hexToRgb sets a: 255
      const newAlpha = alpha + (oldA / 255) * (1 - alpha);
      if (newAlpha > 0) {
        targetR = Math.round(
          (color.r * alpha + oldR * (oldA / 255) * (1 - alpha)) / newAlpha,
        );
        targetG = Math.round(
          (color.g * alpha + oldG * (oldA / 255) * (1 - alpha)) / newAlpha,
        );
        targetB = Math.round(
          (color.b * alpha + oldB * (oldA / 255) * (1 - alpha)) / newAlpha,
        );
        targetA = Math.round(newAlpha * 255);
      } else {
        targetA = 0;
      }
    }

    if (
      oldR === targetR &&
      oldG === targetG &&
      oldB === targetB &&
      oldA === targetA
    )
      return;

    const finalColor = { r: targetR, g: targetG, b: targetB, a: targetA };

    if (trackDiff) {
      if (!strokeDiff.current.has(i)) {
        strokeDiff.current.set(i, {
          oldColor: { r: oldR, g: oldG, b: oldB, a: oldA },
          newColor: finalColor,
        });
      } else {
        strokeDiff.current.get(i)!.newColor = finalColor;
      }
    }

    data[i] = targetR;
    data[i + 1] = targetG;
    data[i + 2] = targetB;
    data[i + 3] = targetA;
  };

  const drawLine = (
    data: Uint8ClampedArray,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    color: { r: number; g: number; b: number; a: number },
    trackDiff: boolean = true,
    ignoreSelection: boolean = false,
  ) => {
    const dx = Math.abs(x1 - x0),
      dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1,
      sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    while (true) {
      drawPixel(data, x0, y0, color, trackDiff, ignoreSelection);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        y0 += sy;
      }
    }
  };

  /** Draw a square pixel-art brush centered on a canvas pixel. */
  const drawBrush = (
    data: Uint8ClampedArray,
    x: number,
    y: number,
    color: { r: number; g: number; b: number; a: number },
  ) => {
    const start = -Math.floor((brushSize - 1) / 2);
    const end = start + brushSize - 1;
    for (let offsetY = start; offsetY <= end; offsetY++) {
      for (let offsetX = start; offsetX <= end; offsetX++) {
        drawPixel(data, x + offsetX, y + offsetY, color, true);
      }
    }
  };

  const applyFilterBrush = (
    data: Uint8ClampedArray,
    x: number,
    y: number,
    isSharpen: boolean,
  ) => {
    const start = -Math.floor((brushSize - 1) / 2);
    const end = start + brushSize - 1;

    // We need to operate on a snapshot of the data for convolution to avoid cascading effects within the same brush stroke
    // But since creating a full snapshot per brush is expensive, we only snapshot the kernel area per pixel
    // Actually, simple in-place is usually fine for these tools and faster, let's stick to in-place for simplicity
    // unless it causes bad artifacts.

    // Wait, to do it correctly and not use partially updated pixels, we should read from a copy of the layer data,
    // or just accept the slight cascading effect for a brush tool which is often acceptable.
    // Let's create a temporary array for just the brush area to read from.
    const brushAreaWidth = brushSize + 2; // +2 for 3x3 kernel boundary
    const brushAreaHeight = brushSize + 2;
    const brushStartX = x + start - 1;
    const brushStartY = y + start - 1;

    const originalPixels = new Uint8ClampedArray(
      brushAreaWidth * brushAreaHeight * 4,
    );
    for (let by = 0; by < brushAreaHeight; by++) {
      for (let bx = 0; bx < brushAreaWidth; bx++) {
        const cx = brushStartX + bx;
        const cy = brushStartY + by;
        if (
          cx >= 0 &&
          cx < dimensions.width &&
          cy >= 0 &&
          cy < dimensions.height
        ) {
          const ci = (cy * dimensions.width + cx) * 4;
          const bi = (by * brushAreaWidth + bx) * 4;
          originalPixels[bi] = data[ci];
          originalPixels[bi + 1] = data[ci + 1];
          originalPixels[bi + 2] = data[ci + 2];
          originalPixels[bi + 3] = data[ci + 3];
        }
      }
    }

    for (let offsetY = start; offsetY <= end; offsetY++) {
      for (let offsetX = start; offsetX <= end; offsetX++) {
        const cx = x + offsetX;
        const cy = y + offsetY;

        if (
          cx < 0 ||
          cx >= dimensions.width ||
          cy < 0 ||
          cy >= dimensions.height
        )
          continue;
        if (hasValidSelection && !selection![cy * dimensions.width + cx])
          continue;

        // Skip transparent pixels
        const centerBi =
          ((offsetY - start + 1) * brushAreaWidth + (offsetX - start + 1)) * 4;
        if (originalPixels[centerBi + 3] === 0) continue;

        let r = 0,
          g = 0,
          b = 0,
          a = originalPixels[centerBi + 3];
        let count = 0;

        if (isSharpen) {
          const kernel = [0, -1, 0, -1, 5, -1, 0, -1, 0];
          let idx = 0;
          for (let ky = -1; ky <= 1; ky++) {
            for (let kx = -1; kx <= 1; kx++) {
              const kWeight = kernel[idx++];
              if (kWeight === 0) continue;

              const bi =
                ((offsetY - start + 1 + ky) * brushAreaWidth +
                  (offsetX - start + 1 + kx)) *
                4;

              // If the neighbor is out of bounds or transparent, we fallback to the center pixel's color
              // to avoid edge artifacts and darkening
              let pr, pg, pb;
              if (originalPixels[bi + 3] > 0) {
                pr = originalPixels[bi];
                pg = originalPixels[bi + 1];
                pb = originalPixels[bi + 2];
              } else {
                pr = originalPixels[centerBi];
                pg = originalPixels[centerBi + 1];
                pb = originalPixels[centerBi + 2];
              }

              r += pr * kWeight;
              g += pg * kWeight;
              b += pb * kWeight;
            }
          }
        } else {
          // Blur (3x3 average)
          for (let ky = -1; ky <= 1; ky++) {
            for (let kx = -1; kx <= 1; kx++) {
              const bi =
                ((offsetY - start + 1 + ky) * brushAreaWidth +
                  (offsetX - start + 1 + kx)) *
                4;
              if (originalPixels[bi + 3] > 0) {
                r += originalPixels[bi];
                g += originalPixels[bi + 1];
                b += originalPixels[bi + 2];
                count++;
              }
            }
          }
          if (count > 0) {
            r /= count;
            g /= count;
            b /= count;
          } else {
            continue; // should not happen since center is opaque
          }
        }

        r = Math.min(255, Math.max(0, r));
        g = Math.min(255, Math.max(0, g));
        b = Math.min(255, Math.max(0, b));

        const targetColor = { r, g, b, a };
        drawPixel(data, cx, cy, targetColor, true);
      }
    }
  };

  const applyFilterBrushLine = (
    data: Uint8ClampedArray,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    isSharpen: boolean,
  ) => {
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;

    while (true) {
      applyFilterBrush(data, x0, y0, isSharpen);

      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        y0 += sy;
      }
    }
  };

  /** Interpolate brush stamps so rapid pointer movements never leave gaps. */
  const drawBrushLine = (
    data: Uint8ClampedArray,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    color: { r: number; g: number; b: number; a: number },
  ) => {
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;

    const totalSteps = Math.max(dx, dy);
    let step = 0;
    const endPressure = pressure.current;
    const isPixelPerfect =
      pixelPerfect &&
      baseBrushSize === 1 &&
      (currentTool === "pencil" || currentTool === "eraser");

    while (true) {
      const t = totalSteps ? step / totalSteps : 1;
      const strength =
        previousPressure.current + (endPressure - previousPressure.current) * t;
      if (pressureConfig.size)
        brushSize = Math.max(1, Math.round(baseBrushSize * strength));
      if (pressureConfig.opacity) brushOpacity = baseBrushOpacity * strength;
      step++;
      if (isPixelPerfect) {
        const pts = pixelPerfectPoints.current;
        if (
          pts.length === 0 ||
          pts[pts.length - 1].x !== x0 ||
          pts[pts.length - 1].y !== y0
        ) {
          pts.push({ x: x0, y: y0 });
          drawBrush(data, x0, y0, color);

          if (pts.length >= 3) {
            const p1 = pts[pts.length - 3];
            const p2 = pts[pts.length - 2];
            const p3 = pts[pts.length - 1];

            // Check if they form an L-shape
            if (Math.abs(p1.x - p3.x) === 1 && Math.abs(p1.y - p3.y) === 1) {
              if (
                (p2.x === p1.x && p2.y === p3.y) ||
                (p2.x === p3.x && p2.y === p1.y)
              ) {
                // Remove the corner pixel from tracked path
                pts.splice(pts.length - 2, 1);

                // Restore pixel in data and remove from strokeDiff
                const pxIdx = (p2.y * dimensions.width + p2.x) * 4;
                const diff = strokeDiff.current.get(pxIdx);
                if (diff) {
                  data[pxIdx] = diff.oldColor.r;
                  data[pxIdx + 1] = diff.oldColor.g;
                  data[pxIdx + 2] = diff.oldColor.b;
                  data[pxIdx + 3] = diff.oldColor.a;
                  strokeDiff.current.delete(pxIdx);
                }
              }
            }
          }
        }
      } else {
        drawBrush(data, x0, y0, color);
      }

      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        y0 += sy;
      }
    }
  };

  const drawRect = (
    data: Uint8ClampedArray,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    color: { r: number; g: number; b: number; a: number },
    trackDiff: boolean = true,
  ) => {
    const minX = Math.min(x0, x1),
      maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1),
      maxY = Math.max(y0, y1);
    for (let x = minX; x <= maxX; x++) {
      drawPixel(data, x, minY, color, trackDiff);
      drawPixel(data, x, maxY, color, trackDiff);
    }
    for (let y = minY; y <= maxY; y++) {
      drawPixel(data, minX, y, color, trackDiff);
      drawPixel(data, maxX, y, color, trackDiff);
    }
  };

  const drawEllipse = (
    data: Uint8ClampedArray,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    color: { r: number; g: number; b: number; a: number },
    trackDiff: boolean = true,
  ) => {
    let a = Math.abs(x1 - x0),
      b = Math.abs(y1 - y0),
      b1 = b & 1;
    let dx = 4 * (1 - a) * b * b,
      dy = 4 * (b1 + 1) * a * a;
    let err = dx + dy + b1 * a * a,
      e2;
    if (x0 > x1) {
      x0 = x1;
      x1 += a;
    }
    if (y0 > y1) y0 = y1;
    y0 += (b + 1) >> 1;
    y1 = y0 - b1;
    a *= 8 * a;
    b1 = 8 * b * b;
    do {
      drawPixel(data, x1, y0, color, trackDiff);
      drawPixel(data, x0, y0, color, trackDiff);
      drawPixel(data, x0, y1, color, trackDiff);
      drawPixel(data, x1, y1, color, trackDiff);
      e2 = 2 * err;
      if (e2 <= dy) {
        y0++;
        y1--;
        err += dy += a;
      }
      if (e2 >= dx || 2 * err > dy) {
        x0++;
        x1--;
        err += dx += b1;
      }
    } while (x0 <= x1);
    while (y0 - y1 < b) {
      drawPixel(data, x0 - 1, y0, color, trackDiff);
      drawPixel(data, x1 + 1, y0++, color, trackDiff);
      drawPixel(data, x0 - 1, y1, color, trackDiff);
      drawPixel(data, x1 + 1, y1--, color, trackDiff);
    }
  };

  const selectionFloodFill = (
    data: Uint8ClampedArray,
    startX: number,
    startY: number,
    mask: Uint8Array,
  ) => {
    const targetColor = getPixel(data, startX, startY);

    const match = (x: number, y: number) => {
      if (mask[y * dimensions.width + x]) return false;
      const p = getPixel(data, x, y);
      return (
        p.r === targetColor.r &&
        p.g === targetColor.g &&
        p.b === targetColor.b &&
        p.a === targetColor.a
      );
    };

    const stack = [[startX, startY]];
    while (stack.length) {
      const [x, y] = stack.pop()!;
      if (
        x >= 0 &&
        x < dimensions.width &&
        y >= 0 &&
        y < dimensions.height &&
        match(x, y)
      ) {
        mask[y * dimensions.width + x] = 1;
        stack.push([x + 1, y]);
        stack.push([x - 1, y]);
        stack.push([x, y + 1]);
        stack.push([x, y - 1]);
      }
    }
  };

  const floodFill = (
    data: Uint8ClampedArray,
    startX: number,
    startY: number,
    color: { r: number; g: number; b: number; a: number },
    trackDiff: boolean = true,
  ) => {
    const targetColor = getPixel(data, startX, startY);
    if (
      brushOpacity === 100 &&
      targetColor.r === color.r &&
      targetColor.g === color.g &&
      targetColor.b === color.b &&
      targetColor.a === color.a
    )
      return;

    const visited = new Uint8Array(dimensions.width * dimensions.height);

    const match = (x: number, y: number) => {
      if (hasValidSelection && !selection[y * dimensions.width + x])
        return false;
      if (visited[y * dimensions.width + x]) return false;
      const p = getPixel(data, x, y);
      return (
        p.r === targetColor.r &&
        p.g === targetColor.g &&
        p.b === targetColor.b &&
        p.a === targetColor.a
      );
    };

    const stack = [[startX, startY]];
    while (stack.length) {
      const [x, y] = stack.pop()!;
      if (
        x >= 0 &&
        x < dimensions.width &&
        y >= 0 &&
        y < dimensions.height &&
        match(x, y)
      ) {
        visited[y * dimensions.width + x] = 1;
        drawPixel(data, x, y, color, trackDiff);
        stack.push([x + 1, y]);
        stack.push([x - 1, y]);
        stack.push([x, y + 1]);
        stack.push([x, y - 1]);
      }
    }
  };

  const rgbToHex = (r: number, g: number, b: number) => {
    return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  };

  const getCanvasCoords = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canvasRef.current) return { x: 0, y: 0 };
    const rect = canvasRef.current.getBoundingClientRect();
    const xScreen = e.clientX - rect.left;
    const yScreen = e.clientY - rect.top;
    const x = Math.floor(xScreen / zoom);
    const y = Math.floor(yScreen / zoom);
    return { x, y };
  };

  const commitDrawing = (
    layerId: string,
    diffEntries: [number, { oldColor: any; newColor: any }][],
  ) => {
    if (diffEntries.length === 0) return;

    const command: Command = {
      name: `Tool: ${currentTool}`,
      undo: () => {
        const state = useAppStore.getState();
        const layer = state.layers.find((l) => l.id === layerId);
        if (!layer) return;
        const newData = new Uint8ClampedArray(layer.data);
        for (const [i, diff] of diffEntries) {
          newData[i] = diff.oldColor.r;
          newData[i + 1] = diff.oldColor.g;
          newData[i + 2] = diff.oldColor.b;
          newData[i + 3] = diff.oldColor.a;
        }
        state.updateLayerData(layerId, newData);
      },
      redo: () => {
        const state = useAppStore.getState();
        const layer = state.layers.find((l) => l.id === layerId);
        if (!layer) return;
        const newData = new Uint8ClampedArray(layer.data);
        for (const [i, diff] of diffEntries) {
          newData[i] = diff.newColor.r;
          newData[i + 1] = diff.newColor.g;
          newData[i + 2] = diff.newColor.b;
          newData[i + 3] = diff.newColor.a;
        }
        state.updateLayerData(layerId, newData);
      },
    };
    executeCommand(command);
  };

  const applyPreviewToLayer = (layerId: string) => {
    const layer = layers.find((l) => l.id === layerId);
    if (!layer) return;

    // We didn't mutate the actual layer yet for these tools, so we do it now, track diffs, and commit
    const color = hexToRgb(foregroundColor);
    if (startDrawPos.current && lastDrawPos.current) {
      if (currentTool === "line") {
        drawLine(
          layer.data,
          startDrawPos.current.x,
          startDrawPos.current.y,
          lastDrawPos.current.x,
          lastDrawPos.current.y,
          color,
          true,
        );
      } else if (currentTool === "rectangle") {
        drawRect(
          layer.data,
          startDrawPos.current.x,
          startDrawPos.current.y,
          lastDrawPos.current.x,
          lastDrawPos.current.y,
          color,
          true,
        );
      } else if (currentTool === "ellipse") {
        drawEllipse(
          layer.data,
          startDrawPos.current.x,
          startDrawPos.current.y,
          lastDrawPos.current.x,
          lastDrawPos.current.y,
          color,
          true,
        );
      }
    }

    const diffEntries = Array.from(strokeDiff.current.entries());

    // Re-create the array to trigger state update
    const newData = new Uint8ClampedArray(layer.data);
    updateLayerData(layerId, newData);

    commitDrawing(layerId, diffEntries);
    strokeDiff.current.clear();
    previewDataRef.current.fill(0);
    setPreviewDataVersion((v) => v + 1);
  };

  // Move / Rotate Tool state
  const movedSelectionData = useRef<Uint8Array | null>(null); // Store original selected pixels before move/rotate
  const originalLayerData = useRef<Uint8ClampedArray | null>(null);

  // Rotate Tool state
  const rotatePivot = useRef<{ x: number; y: number } | null>(null);
  const rotateAngle = useRef<number>(0); // in radians
  const isDraggingRotateHandle = useRef<boolean>(false);
  const isDraggingPivot = useRef<boolean>(false);
  // Scale Tool state
  const scaleHandle = useRef<ScaleHandle | null>(null);
  const scaleSrcBounds = useRef<SelectionBounds | null>(null);
  const scaleDstBounds = useRef<SelectionBounds | null>(null);
  // Lasso Tool State
  const lassoPoints = useRef<{ x: number; y: number }[]>([]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (useInputSettings.getState().open || isPlaying) return;
    if (owner.current !== null && owner.current !== e.pointerId) return;
    owner.current = e.pointerId;
    buttonState.current = penButton(e.buttons);
    trackPointer(e);
    if (e.pointerType === "pen") {
      e.currentTarget.setPointerCapture(e.pointerId);
      const action =
        useInputSettings.getState().bindings[`pen:${penButton(e.buttons)}`];
      if (action === "none") return;
      if (action === "pan" || action === "eraser" || action === "eyedropper") {
        penTool.current = action;
        currentTool = action;
      } else if (action) {
        runAction(action);
        return;
      }
    }
    applyPressure(e);
    previousPressure.current = pressure.current;
    if ((e.pointerType !== "pen" && e.button === 1) || currentTool === "pan") {
      setIsPanning(true);
      lastPanPosition.current = { x: e.clientX, y: e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (
      e.pointerType === "pen"
        ? !(e.buttons & 1) && !penTool.current
        : e.button !== 0
    )
      return;

    if (currentTool === "zoom") {
      if (e.altKey) {
        setZoom(Math.max(0.1, zoom - 0.5));
      } else {
        setZoom(Math.min(20, zoom + 0.5));
      }
      return;
    }

    const { x, y } = getCanvasCoords(e);

    if (currentTool === "eyedropper") {
      const topVisibleLayer = [...layers].find(
        (l) => l.visible && getPixel(l.data, x, y).a > 0,
      );
      if (topVisibleLayer) {
        const p = getPixel(topVisibleLayer.data, x, y);
        setForegroundColor(rgbToHex(p.r, p.g, p.b));
      }
      return;
    }

    if (
      currentTool === "select" ||
      currentTool === "select_brush" ||
      currentTool === "select_magic_wand" ||
      currentTool === "select_lasso"
    ) {
      setIsDrawing(true);
      startDrawPos.current = { x, y };
      lastDrawPos.current = { x, y };
      e.currentTarget.setPointerCapture(e.pointerId);

      if (currentTool === "select_lasso") {
        lassoPoints.current = [{ x, y }];
      } else if (currentTool === "select_brush") {
        const newSelection = new Uint8Array(
          dimensions.width * dimensions.height,
        );
        drawSelectionBrush(newSelection, x, y);
        setActiveSelection(newSelection);
      } else if (currentTool === "select_magic_wand") {
        if (!activeLayerId) return;
        const layer = layers.find((l) => l.id === activeLayerId);
        if (!layer || !layer.visible) return;

        const newSelection = new Uint8Array(
          dimensions.width * dimensions.height,
        );
        selectionFloodFill(layer.data, x, y, newSelection);
        setActiveSelection(newSelection);
      }
      return;
    }

    if (!activeLayerId) return;
    const layer = layers.find((l) => l.id === activeLayerId);
    if (!layer || !layer.visible) return;

    // A pointer interaction owns exactly one history diff. This also prevents a
    // cancelled interaction from leaking pixels into the following command.
    strokeDiff.current.clear();

    if (
      (currentTool === "move" ||
        currentTool === "rotate" ||
        currentTool === "scale") &&
      selection
    ) {
      setIsDrawing(true);
      startDrawPos.current = { x, y };
      lastDrawPos.current = { x, y };
      e.currentTarget.setPointerCapture(e.pointerId);

      if (currentTool === "scale") {
        scaleHandle.current = null;
        scaleSrcBounds.current = null;
        scaleDstBounds.current = null;
        const bounds = getSelectionBounds(
          selection,
          dimensions.width,
          dimensions.height,
        );
        if (bounds) {
          const handles = getScaleHandlePositions(bounds);
          const hitRadius = Math.max(1.5, 6 / zoom);
          let bestHandle: ScaleHandle | null = null;
          let bestDist = Infinity;
          for (const [key, pos] of Object.entries(handles) as [
            ScaleHandle,
            { x: number; y: number },
          ][]) {
            const dist = Math.hypot(x + 0.5 - pos.x, y + 0.5 - pos.y);
            if (dist <= hitRadius && dist < bestDist) {
              bestDist = dist;
              bestHandle = key;
            }
          }
          if (bestHandle) {
            scaleHandle.current = bestHandle;
            scaleSrcBounds.current = bounds;
            scaleDstBounds.current = { ...bounds };
          }
        }
      }

      if (currentTool === "rotate") {
        // Calculate bounding box for rotation pivot if not set
        if (!rotatePivot.current) {
          let minX = dimensions.width,
            minY = dimensions.height,
            maxX = -1,
            maxY = -1;
          for (let py = 0; py < dimensions.height; py++) {
            for (let px = 0; px < dimensions.width; px++) {
              if (selection[py * dimensions.width + px]) {
                if (px < minX) minX = px;
                if (py < minY) minY = py;
                if (px > maxX) maxX = px;
                if (py > maxY) maxY = py;
              }
            }
          }
          if (minX <= maxX && minY <= maxY) {
            rotatePivot.current = {
              x: Math.floor((minX + maxX) / 2),
              y: Math.floor((minY + maxY) / 2),
            };
          } else {
            rotatePivot.current = { x: 0, y: 0 };
          }
        }

        rotateAngle.current = 0;
        isDraggingRotateHandle.current = false;
        isDraggingPivot.current = false;

        // Determine if clicking on the pivot handle or the rotate handle
        // These coords should correspond to how they are drawn in SelectionOverlay
        // Pivot handle is at rotatePivot.current
        const pivotDx = x - rotatePivot.current.x;
        const pivotDy = y - rotatePivot.current.y;
        if (Math.sqrt(pivotDx * pivotDx + pivotDy * pivotDy) <= 2) {
          // Allow some slack
          isDraggingPivot.current = true;
        } else {
          // Find bounding box for rotation handle
          let minX = dimensions.width,
            minY = dimensions.height,
            maxX = -1,
            maxY = -1;
          for (let py = 0; py < dimensions.height; py++) {
            for (let px = 0; px < dimensions.width; px++) {
              if (selection[py * dimensions.width + px]) {
                if (px < minX) minX = px;
                if (py < minY) minY = py;
                if (px > maxX) maxX = px;
                if (py > maxY) maxY = py;
              }
            }
          }
          const handleX = maxX;
          const handleY = minY;
          const handleDx = x - handleX;
          const handleDy = y - handleY;
          if (Math.sqrt(handleDx * handleDx + handleDy * handleDy) <= 3) {
            isDraggingRotateHandle.current = true;
          } else {
            // Also allow dragging anywhere else to just move it
            originalLayerData.current = new Uint8ClampedArray(layer.data);
            movedSelectionData.current = new Uint8Array(
              dimensions.width * dimensions.height,
            );
            movedSelectionData.current.set(selection);

            // Revert back to move tool logic if not interacting with handles directly
            isDraggingRotateHandle.current = false;
            // Hacky but works to allow moving while rotate tool is active but not clicking handle
          }
        }
      }

      if (
        currentTool === "move" ||
        currentTool === "scale" ||
        isDraggingRotateHandle.current ||
        (currentTool === "rotate" && !isDraggingPivot.current)
      ) {
        // Save original layer state and extract the selection (if not already done above)
        if (!originalLayerData.current) {
          originalLayerData.current = new Uint8ClampedArray(layer.data);
        }
        if (!movedSelectionData.current) {
          movedSelectionData.current = new Uint8Array(
            dimensions.width * dimensions.height,
          );
          movedSelectionData.current.set(selection);
        }

        // Erase selected pixels from the active layer's current state temporarily
        for (let i = 0; i < selection.length; i++) {
          if (selection[i]) {
            const pxIdx = i * 4;
            // record diff for clearing
            if (!strokeDiff.current.has(pxIdx)) {
              strokeDiff.current.set(pxIdx, {
                oldColor: {
                  r: layer.data[pxIdx],
                  g: layer.data[pxIdx + 1],
                  b: layer.data[pxIdx + 2],
                  a: layer.data[pxIdx + 3],
                },
                newColor: { r: 0, g: 0, b: 0, a: 0 },
              });
            }
            layer.data[pxIdx] = 0;
            layer.data[pxIdx + 1] = 0;
            layer.data[pxIdx + 2] = 0;
            layer.data[pxIdx + 3] = 0;
          }
        }
        updateLayerData(activeLayerId, new Uint8ClampedArray(layer.data));
      }
      return;
    }

    setIsDrawing(true);
    e.currentTarget.setPointerCapture(e.pointerId);

    startDrawPos.current = { x, y };
    lastDrawPos.current = { x, y };
    pixelPerfectPoints.current = [];
    const isBrush = ["pencil", "eraser", "blur", "sharpen"].includes(
      currentTool,
    );
    brushLockAnchor.current = isBrush && e.shiftKey ? { x, y } : null;
    brushLockScreenAnchor.current =
      isBrush && e.shiftKey ? { x: e.clientX, y: e.clientY } : null;
    brushLockedDir.current = null;

    const color =
      currentTool === "eraser"
        ? { r: 0, g: 0, b: 0, a: 0 }
        : hexToRgb(foregroundColor);

    if (["pencil", "eraser", "blur", "sharpen"].includes(currentTool)) {
      if (currentTool === "blur" || currentTool === "sharpen") {
        applyFilterBrush(layer.data, x, y, currentTool === "sharpen");
      } else {
        drawBrush(layer.data, x, y, color);
      }
      updateLayerData(activeLayerId, new Uint8ClampedArray(layer.data));
    } else if (currentTool === "fill") {
      floodFill(layer.data, x, y, color, true);
      updateLayerData(activeLayerId, new Uint8ClampedArray(layer.data));
      const diffEntries = Array.from(strokeDiff.current.entries());
      commitDrawing(activeLayerId, diffEntries);
      strokeDiff.current.clear();
      setIsDrawing(false);
    } else if (["line", "rectangle", "ellipse"].includes(currentTool)) {
      // preview uses a separate transparent overlay to not corrupt history
      previewDataRef.current.fill(0);
      setPreviewDataVersion((v) => v + 1);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (owner.current !== null && owner.current !== e.pointerId) return;
    if (
      e.pointerType === "pen" &&
      owner.current === e.pointerId &&
      penButton(e.buttons) !== buttonState.current
    ) {
      transitioning.current = true;
      handlePointerUp(e);
      transitioning.current = false;
      penTool.current = null;
      currentTool = selectedTool;
      if (e.buttons) handlePointerDown(e);
      else if (e.currentTarget.hasPointerCapture(e.pointerId))
        e.currentTarget.releasePointerCapture(e.pointerId);
      return;
    }
    applyPressure(e);
    trackPointer(e);
    if (isPlaying && isPanning) return;
    if (isPanning && lastPanPosition.current) {
      const dx = e.clientX - lastPanPosition.current.x;
      const dy = e.clientY - lastPanPosition.current.y;
      setPan({ x: pan.x + dx, y: pan.y + dy });
      lastPanPosition.current = { x: e.clientX, y: e.clientY };
      return;
    }

    if (!isDrawing || !lastDrawPos.current) return;
    let { x, y } = getCanvasCoords(e);
    const prev = lastDrawPos.current;

    if (["pencil", "eraser", "blur", "sharpen"].includes(currentTool)) {
      if (e.shiftKey) {
        if (!brushLockAnchor.current) {
          brushLockAnchor.current = { x: prev.x, y: prev.y };
          brushLockScreenAnchor.current = { x: e.clientX, y: e.clientY };
        }
        if (!brushLockedDir.current && brushLockScreenAnchor.current) {
          brushLockedDir.current = pickLockedDirection(
            brushLockScreenAnchor.current,
            { x: e.clientX, y: e.clientY },
            6,
          );
        }
        if (brushLockedDir.current) {
          const projected = projectOntoLockedDirection(
            brushLockAnchor.current,
            brushLockedDir.current,
            { x, y },
          );
          x = projected.x;
          y = projected.y;
        } else {
          return;
        }
      } else {
        brushLockAnchor.current = null;
        brushLockScreenAnchor.current = null;
        brushLockedDir.current = null;
      }
    }

    if (x === prev.x && y === prev.y) return;

    if (
      currentTool === "select" ||
      currentTool === "select_brush" ||
      currentTool === "select_magic_wand" ||
      currentTool === "select_lasso"
    ) {
      if (currentTool === "select") {
        lastDrawPos.current = { x, y };

        if (startDrawPos.current) {
          const startX = Math.min(
            startDrawPos.current.x,
            lastDrawPos.current.x,
          );
          const startY = Math.min(
            startDrawPos.current.y,
            lastDrawPos.current.y,
          );
          const endX = Math.max(startDrawPos.current.x, lastDrawPos.current.x);
          const endY = Math.max(startDrawPos.current.y, lastDrawPos.current.y);

          const newSelection = new Uint8Array(
            dimensions.width * dimensions.height,
          );
          for (
            let j = Math.max(0, startY);
            j <= Math.min(dimensions.height - 1, endY);
            j++
          ) {
            for (
              let i = Math.max(0, startX);
              i <= Math.min(dimensions.width - 1, endX);
              i++
            ) {
              newSelection[j * dimensions.width + i] = 1;
            }
          }

          if (e.shiftKey && selection) {
            for (let i = 0; i < newSelection.length; i++)
              newSelection[i] = newSelection[i] || selection[i];
          } else if (e.altKey && selection) {
            for (let i = 0; i < newSelection.length; i++)
              newSelection[i] = selection[i] && !newSelection[i] ? 1 : 0;
          }

          setActiveSelection(newSelection);
        }
      } else if (currentTool === "select_brush") {
        if (activeSelection) {
          const newSelection = new Uint8Array(activeSelection);
          drawSelectionBrushLine(newSelection, prev.x, prev.y, x, y);
          lastDrawPos.current = { x, y };
          setActiveSelection(newSelection);
        } else {
          const newSelection = new Uint8Array(
            dimensions.width * dimensions.height,
          );
          drawSelectionBrushLine(newSelection, prev.x, prev.y, x, y);
          lastDrawPos.current = { x, y };
          setActiveSelection(newSelection);
        }
      } else if (currentTool === "select_lasso") {
        lassoPoints.current.push({ x, y });
        lastDrawPos.current = { x, y };

        // Draw lasso preview line
        previewDataRef.current.fill(0);
        for (let i = 1; i < lassoPoints.current.length; i++) {
          const p1 = lassoPoints.current[i - 1];
          const p2 = lassoPoints.current[i];
          drawLine(
            previewDataRef.current,
            p1.x,
            p1.y,
            p2.x,
            p2.y,
            { r: 128, g: 128, b: 255, a: 255 },
            false,
            true, // ignore selection when drawing the preview
          );
        }
        setPreviewDataVersion((v) => v + 1);
      }
      return;
    }

    if (!activeLayerId) return;
    const layer = layers.find((l) => l.id === activeLayerId);
    if (!layer || !layer.visible) return;

    if (
      (currentTool === "move" ||
        currentTool === "rotate" ||
        currentTool === "scale") &&
      selection &&
      originalLayerData.current &&
      startDrawPos.current
    ) {
      if (
        currentTool === "scale" &&
        scaleHandle.current &&
        scaleSrcBounds.current
      ) {
        lastDrawPos.current = { x, y };
        const dstBounds = computeScaledBounds(
          scaleHandle.current,
          scaleSrcBounds.current,
          x,
          y,
          e.shiftKey,
        );
        scaleDstBounds.current = dstBounds;
        previewDataRef.current.fill(0);
        if (movedSelectionData.current && originalLayerData.current) {
          scaleSelectionRegion(
            originalLayerData.current,
            movedSelectionData.current,
            dimensions.width,
            dimensions.height,
            scaleSrcBounds.current,
            dstBounds,
            previewDataRef.current,
          );
        }
        setPreviewDataVersion((v) => v + 1);
        return;
      }

      if (currentTool === "rotate") {
        if (isDraggingPivot.current) {
          rotatePivot.current = { x, y };
          // Force a re-render to update the overlay
          setPreviewDataVersion((v) => v + 1);
          return;
        }

        if (isDraggingRotateHandle.current && rotatePivot.current) {
          lastDrawPos.current = { x, y };
          const pivot = rotatePivot.current;
          const startAngle = Math.atan2(
            startDrawPos.current.y - pivot.y,
            startDrawPos.current.x - pivot.x,
          );
          const currentAngle = Math.atan2(y - pivot.y, x - pivot.x);
          rotateAngle.current = currentAngle - startAngle;

          const cosA = Math.cos(rotateAngle.current);
          const sinA = Math.sin(rotateAngle.current);

          previewDataRef.current.fill(0);

          // Use reverse mapping to avoid holes in rotated image
          if (movedSelectionData.current && originalLayerData.current) {
            for (let py = 0; py < dimensions.height; py++) {
              for (let px = 0; px < dimensions.width; px++) {
                const destRelX = px - pivot.x;
                const destRelY = py - pivot.y;

                const srcRelX = destRelX * cosA + destRelY * sinA;
                const srcRelY = -destRelX * sinA + destRelY * cosA;

                const srcX = Math.round(srcRelX + pivot.x);
                const srcY = Math.round(srcRelY + pivot.y);

                if (
                  srcX >= 0 &&
                  srcX < dimensions.width &&
                  srcY >= 0 &&
                  srcY < dimensions.height
                ) {
                  if (
                    movedSelectionData.current[srcY * dimensions.width + srcX]
                  ) {
                    const srcIdx = (srcY * dimensions.width + srcX) * 4;
                    const destIdx = (py * dimensions.width + px) * 4;
                    previewDataRef.current[destIdx] =
                      originalLayerData.current[srcIdx];
                    previewDataRef.current[destIdx + 1] =
                      originalLayerData.current[srcIdx + 1];
                    previewDataRef.current[destIdx + 2] =
                      originalLayerData.current[srcIdx + 2];
                    previewDataRef.current[destIdx + 3] =
                      originalLayerData.current[srcIdx + 3];
                  }
                }
              }
            }
          }
          setPreviewDataVersion((v) => v + 1);
        }
        return;
      }

      if (
        currentTool === "move" ||
        (currentTool === "scale" && !scaleHandle.current)
      ) {
        lastDrawPos.current = { x, y };
        const dx = x - startDrawPos.current.x;
        const dy = y - startDrawPos.current.y;

        // Draw the moved selection to previewData
        previewDataRef.current.fill(0);
        for (let py = 0; py < dimensions.height; py++) {
          for (let px = 0; px < dimensions.width; px++) {
            if (
              movedSelectionData.current &&
              movedSelectionData.current[py * dimensions.width + px]
            ) {
              const srcIdx = (py * dimensions.width + px) * 4;
              const destX = px + dx;
              const destY = py + dy;
              if (
                destX >= 0 &&
                destX < dimensions.width &&
                destY >= 0 &&
                destY < dimensions.height
              ) {
                const destIdx = (destY * dimensions.width + destX) * 4;
                previewDataRef.current[destIdx] =
                  originalLayerData.current[srcIdx];
                previewDataRef.current[destIdx + 1] =
                  originalLayerData.current[srcIdx + 1];
                previewDataRef.current[destIdx + 2] =
                  originalLayerData.current[srcIdx + 2];
                previewDataRef.current[destIdx + 3] =
                  originalLayerData.current[srcIdx + 3];
              }
            }
          }
        }
        setPreviewDataVersion((v) => v + 1);
        return;
      }
    }

    const color =
      currentTool === "eraser"
        ? { r: 0, g: 0, b: 0, a: 0 }
        : hexToRgb(foregroundColor);

    if (["pencil", "eraser", "blur", "sharpen"].includes(currentTool)) {
      if (currentTool === "blur" || currentTool === "sharpen") {
        applyFilterBrushLine(
          layer.data,
          prev.x,
          prev.y,
          x,
          y,
          currentTool === "sharpen",
        );
      } else {
        drawBrushLine(layer.data, prev.x, prev.y, x, y, color);
      }
      updateLayerData(activeLayerId, new Uint8ClampedArray(layer.data));
      lastDrawPos.current = { x, y };
    } else if (
      ["line", "rectangle", "ellipse"].includes(currentTool) &&
      startDrawPos.current
    ) {
      previewDataRef.current.fill(0);
      if (currentTool === "line")
        drawLine(
          previewDataRef.current,
          startDrawPos.current.x,
          startDrawPos.current.y,
          x,
          y,
          color,
          false,
        );
      if (currentTool === "rectangle")
        drawRect(
          previewDataRef.current,
          startDrawPos.current.x,
          startDrawPos.current.y,
          x,
          y,
          color,
          false,
        );
      if (currentTool === "ellipse")
        drawEllipse(
          previewDataRef.current,
          startDrawPos.current.x,
          startDrawPos.current.y,
          x,
          y,
          color,
          false,
        );
      lastDrawPos.current = { x, y };
      setPreviewDataVersion((v) => v + 1);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (owner.current !== e.pointerId) return;
    owner.current = null;
    buttonState.current = -1;

    if (isPanning) {
      setIsPanning(false);
      lastPanPosition.current = null;
      if (
        !transitioning.current &&
        e.currentTarget.hasPointerCapture(e.pointerId)
      )
        e.currentTarget.releasePointerCapture(e.pointerId);
      return;
    }

    if (isDrawing) {
      setIsDrawing(false);
      brushLockAnchor.current = null;
      brushLockScreenAnchor.current = null;
      brushLockedDir.current = null;
      if (
        !transitioning.current &&
        e.currentTarget.hasPointerCapture(e.pointerId)
      )
        e.currentTarget.releasePointerCapture(e.pointerId);

      if (
        (currentTool === "select" ||
          currentTool === "select_brush" ||
          currentTool === "select_magic_wand" ||
          currentTool === "select_lasso") &&
        startDrawPos.current &&
        lastDrawPos.current
      ) {
        if (currentTool === "select") {
          const startX = Math.min(
            startDrawPos.current.x,
            lastDrawPos.current.x,
          );
          const startY = Math.min(
            startDrawPos.current.y,
            lastDrawPos.current.y,
          );
          const endX = Math.max(startDrawPos.current.x, lastDrawPos.current.x);
          const endY = Math.max(startDrawPos.current.y, lastDrawPos.current.y);

          const newSelection = new Uint8Array(
            dimensions.width * dimensions.height,
          );
          for (
            let j = Math.max(0, startY);
            j <= Math.min(dimensions.height - 1, endY);
            j++
          ) {
            for (
              let i = Math.max(0, startX);
              i <= Math.min(dimensions.width - 1, endX);
              i++
            ) {
              newSelection[j * dimensions.width + i] = 1;
            }
          }

          if (e.shiftKey && selection) {
            for (let i = 0; i < newSelection.length; i++)
              newSelection[i] = newSelection[i] || selection[i];
          } else if (e.altKey && selection) {
            for (let i = 0; i < newSelection.length; i++)
              newSelection[i] = selection[i] && !newSelection[i] ? 1 : 0;
          }

          setSelection(newSelection);
        } else if (
          currentTool === "select_brush" ||
          currentTool === "select_magic_wand" ||
          currentTool === "select_lasso"
        ) {
          let selectionToApply = activeSelection;

          if (
            currentTool === "select_lasso" &&
            lassoPoints.current.length > 2
          ) {
            const newSelection = new Uint8Array(
              dimensions.width * dimensions.height,
            );

            // Bounding box optimization
            let minX = dimensions.width,
              minY = dimensions.height,
              maxX = 0,
              maxY = 0;
            for (const p of lassoPoints.current) {
              if (p.x < minX) minX = p.x;
              if (p.y < minY) minY = p.y;
              if (p.x > maxX) maxX = p.x;
              if (p.y > maxY) maxY = p.y;
            }
            minX = Math.max(0, minX);
            minY = Math.max(0, minY);
            maxX = Math.min(dimensions.width - 1, maxX);
            maxY = Math.min(dimensions.height - 1, maxY);

            // Point-in-polygon algorithm
            for (let y = minY; y <= maxY; y++) {
              for (let x = minX; x <= maxX; x++) {
                let inside = false;
                for (
                  let i = 0, j = lassoPoints.current.length - 1;
                  i < lassoPoints.current.length;
                  j = i++
                ) {
                  const xi = lassoPoints.current[i].x,
                    yi = lassoPoints.current[i].y;
                  const xj = lassoPoints.current[j].x,
                    yj = lassoPoints.current[j].y;

                  const intersect =
                    yi > y !== yj > y &&
                    x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
                  if (intersect) inside = !inside;
                }
                if (inside) {
                  newSelection[y * dimensions.width + x] = 1;
                }
              }
            }
            selectionToApply = newSelection;
            previewDataRef.current.fill(0);
            setPreviewDataVersion((v) => v + 1);
            lassoPoints.current = [];
          } else if (currentTool === "select_lasso") {
            previewDataRef.current.fill(0);
            setPreviewDataVersion((v) => v + 1);
            lassoPoints.current = [];
            selectionToApply = null;
          }

          if (selectionToApply) {
            let finalSelection = new Uint8Array(selectionToApply);
            if (e.shiftKey && selection) {
              for (let i = 0; i < finalSelection.length; i++)
                finalSelection[i] = finalSelection[i] || selection[i];
            } else if (e.altKey && selection) {
              for (let i = 0; i < finalSelection.length; i++)
                finalSelection[i] = selection[i] && !finalSelection[i] ? 1 : 0;
            }
            setSelection(finalSelection);
          }
        }

        setActiveSelection(null);
        return;
      }

      if (!activeLayerId) return;

      if (
        (currentTool === "move" ||
          currentTool === "rotate" ||
          currentTool === "scale") &&
        selection &&
        startDrawPos.current &&
        lastDrawPos.current &&
        originalLayerData.current
      ) {
        const layer = layers.find((l) => l.id === activeLayerId);

        if (currentTool === "scale" && scaleHandle.current) {
          const srcBounds = scaleSrcBounds.current;
          const dstBounds = scaleDstBounds.current;
          scaleHandle.current = null;
          scaleSrcBounds.current = null;
          scaleDstBounds.current = null;

          if (layer && srcBounds && dstBounds) {
            const unchanged =
              srcBounds.minX === dstBounds.minX &&
              srcBounds.minY === dstBounds.minY &&
              srcBounds.maxX === dstBounds.maxX &&
              srcBounds.maxY === dstBounds.maxY;

            if (unchanged) {
              updateLayerData(
                activeLayerId,
                new Uint8ClampedArray(originalLayerData.current),
              );
              strokeDiff.current.clear();
              originalLayerData.current = null;
              movedSelectionData.current = null;
              previewDataRef.current.fill(0);
              setPreviewDataVersion((v) => v + 1);
              return;
            }

            for (let i = 0; i < previewDataRef.current.length; i += 4) {
              if (previewDataRef.current[i + 3] > 0) {
                const pxIdx = i;
                if (!strokeDiff.current.has(pxIdx)) {
                  strokeDiff.current.set(pxIdx, {
                    oldColor: {
                      r: layer.data[pxIdx],
                      g: layer.data[pxIdx + 1],
                      b: layer.data[pxIdx + 2],
                      a: layer.data[pxIdx + 3],
                    },
                    newColor: {
                      r: previewDataRef.current[pxIdx],
                      g: previewDataRef.current[pxIdx + 1],
                      b: previewDataRef.current[pxIdx + 2],
                      a: previewDataRef.current[pxIdx + 3],
                    },
                  });
                } else {
                  strokeDiff.current.get(pxIdx)!.newColor = {
                    r: previewDataRef.current[pxIdx],
                    g: previewDataRef.current[pxIdx + 1],
                    b: previewDataRef.current[pxIdx + 2],
                    a: previewDataRef.current[pxIdx + 3],
                  };
                }
                layer.data[pxIdx] = previewDataRef.current[pxIdx];
                layer.data[pxIdx + 1] = previewDataRef.current[pxIdx + 1];
                layer.data[pxIdx + 2] = previewDataRef.current[pxIdx + 2];
                layer.data[pxIdx + 3] = previewDataRef.current[pxIdx + 3];
              }
            }

            if (movedSelectionData.current) {
              const newSelection = new Uint8Array(
                dimensions.width * dimensions.height,
              );
              const tempScaled = new Uint8ClampedArray(
                dimensions.width * dimensions.height * 4,
              );
              scaleSelectionRegion(
                originalLayerData.current,
                movedSelectionData.current,
                dimensions.width,
                dimensions.height,
                srcBounds,
                dstBounds,
                tempScaled,
                newSelection,
              );
              setSelection(newSelection);
            }

            updateLayerData(activeLayerId, new Uint8ClampedArray(layer.data));
            const diffEntries = Array.from(strokeDiff.current.entries());
            commitDrawing(activeLayerId, diffEntries);
            strokeDiff.current.clear();
            originalLayerData.current = null;
            movedSelectionData.current = null;

            previewDataRef.current.fill(0);
            setPreviewDataVersion((v) => v + 1);
          }
          return;
        }

        if (currentTool === "rotate") {
          isDraggingPivot.current = false;
          // Note: if user dragged but not via rotate handle or pivot, it will behave as a move
          // and fall through to the move tool block below, except we need to let it.
          // Let's add a check if they were dragging the handle.
          if (isDraggingRotateHandle.current) {
            isDraggingRotateHandle.current = false;
            if (layer) {
              if (rotateAngle.current === 0) {
                updateLayerData(
                  activeLayerId,
                  new Uint8ClampedArray(originalLayerData.current),
                );
                strokeDiff.current.clear();
                originalLayerData.current = null;
                movedSelectionData.current = null;
                return;
              }

              // Apply preview data to layer
              for (let i = 0; i < previewDataRef.current.length; i += 4) {
                if (previewDataRef.current[i + 3] > 0) {
                  // If preview has pixel
                  const pxIdx = i;
                  // Track new pixel
                  if (!strokeDiff.current.has(pxIdx)) {
                    strokeDiff.current.set(pxIdx, {
                      oldColor: {
                        r: layer.data[pxIdx],
                        g: layer.data[pxIdx + 1],
                        b: layer.data[pxIdx + 2],
                        a: layer.data[pxIdx + 3],
                      },
                      newColor: {
                        r: previewDataRef.current[pxIdx],
                        g: previewDataRef.current[pxIdx + 1],
                        b: previewDataRef.current[pxIdx + 2],
                        a: previewDataRef.current[pxIdx + 3],
                      },
                    });
                  } else {
                    strokeDiff.current.get(pxIdx)!.newColor = {
                      r: previewDataRef.current[pxIdx],
                      g: previewDataRef.current[pxIdx + 1],
                      b: previewDataRef.current[pxIdx + 2],
                      a: previewDataRef.current[pxIdx + 3],
                    };
                  }
                  layer.data[pxIdx] = previewDataRef.current[pxIdx];
                  layer.data[pxIdx + 1] = previewDataRef.current[pxIdx + 1];
                  layer.data[pxIdx + 2] = previewDataRef.current[pxIdx + 2];
                  layer.data[pxIdx + 3] = previewDataRef.current[pxIdx + 3];
                }
              }

              // Rotate the selection bits
              const newSelection = new Uint8Array(
                dimensions.width * dimensions.height,
              );
              const cosA = Math.cos(rotateAngle.current);
              const sinA = Math.sin(rotateAngle.current);
              const pivot = rotatePivot.current;

              if (pivot) {
                for (let py = 0; py < dimensions.height; py++) {
                  for (let px = 0; px < dimensions.width; px++) {
                    // dest is (px, py)
                    const destRelX = px - pivot.x;
                    const destRelY = py - pivot.y;

                    const srcRelX = destRelX * cosA + destRelY * sinA;
                    const srcRelY = -destRelX * sinA + destRelY * cosA;

                    const srcX = Math.round(srcRelX + pivot.x);
                    const srcY = Math.round(srcRelY + pivot.y);

                    if (
                      srcX >= 0 &&
                      srcX < dimensions.width &&
                      srcY >= 0 &&
                      srcY < dimensions.height
                    ) {
                      if (
                        movedSelectionData.current &&
                        movedSelectionData.current[
                          srcY * dimensions.width + srcX
                        ]
                      ) {
                        newSelection[py * dimensions.width + px] = 1;
                      }
                    }
                  }
                }
                setSelection(newSelection);
              }

              updateLayerData(activeLayerId, new Uint8ClampedArray(layer.data));
              const diffEntries = Array.from(strokeDiff.current.entries());
              commitDrawing(activeLayerId, diffEntries);
              strokeDiff.current.clear();
              originalLayerData.current = null;
              movedSelectionData.current = null;

              previewDataRef.current.fill(0);
              setPreviewDataVersion((v) => v + 1);
            }
            return;
          }
        }

        const dx = lastDrawPos.current.x - startDrawPos.current.x;
        const dy = lastDrawPos.current.y - startDrawPos.current.y;

        if (layer) {
          // Clicking a selection without dragging must not clear its pixels.
          if (dx === 0 && dy === 0) {
            updateLayerData(
              activeLayerId,
              new Uint8ClampedArray(originalLayerData.current),
            );
            strokeDiff.current.clear();
            originalLayerData.current = null;
            movedSelectionData.current = null;
            return;
          }

          // Apply preview data to layer
          for (let i = 0; i < previewDataRef.current.length; i += 4) {
            if (previewDataRef.current[i + 3] > 0) {
              // If preview has pixel
              const pxIdx = i;
              // Track new pixel
              if (!strokeDiff.current.has(pxIdx)) {
                strokeDiff.current.set(pxIdx, {
                  oldColor: {
                    r: layer.data[pxIdx],
                    g: layer.data[pxIdx + 1],
                    b: layer.data[pxIdx + 2],
                    a: layer.data[pxIdx + 3],
                  },
                  newColor: {
                    r: previewDataRef.current[pxIdx],
                    g: previewDataRef.current[pxIdx + 1],
                    b: previewDataRef.current[pxIdx + 2],
                    a: previewDataRef.current[pxIdx + 3],
                  },
                });
              } else {
                strokeDiff.current.get(pxIdx)!.newColor = {
                  r: previewDataRef.current[pxIdx],
                  g: previewDataRef.current[pxIdx + 1],
                  b: previewDataRef.current[pxIdx + 2],
                  a: previewDataRef.current[pxIdx + 3],
                };
              }
              layer.data[pxIdx] = previewDataRef.current[pxIdx];
              layer.data[pxIdx + 1] = previewDataRef.current[pxIdx + 1];
              layer.data[pxIdx + 2] = previewDataRef.current[pxIdx + 2];
              layer.data[pxIdx + 3] = previewDataRef.current[pxIdx + 3];
            }
          }

          // Shift the selection bits
          const newSelection = new Uint8Array(
            dimensions.width * dimensions.height,
          );
          for (let py = 0; py < dimensions.height; py++) {
            for (let px = 0; px < dimensions.width; px++) {
              if (
                movedSelectionData.current &&
                movedSelectionData.current[py * dimensions.width + px]
              ) {
                const destX = px + dx;
                const destY = py + dy;
                if (
                  destX >= 0 &&
                  destX < dimensions.width &&
                  destY >= 0 &&
                  destY < dimensions.height
                ) {
                  newSelection[destY * dimensions.width + destX] = 1;
                }
              }
            }
          }
          setSelection(newSelection);

          updateLayerData(activeLayerId, new Uint8ClampedArray(layer.data));
          commitDrawing(
            activeLayerId,
            Array.from(strokeDiff.current.entries()),
          );

          strokeDiff.current.clear();
          previewDataRef.current.fill(0);
          setPreviewDataVersion((v) => v + 1);

          originalLayerData.current = null;
          movedSelectionData.current = null;
        }
        return;
      }

      if (["pencil", "eraser", "blur", "sharpen"].includes(currentTool)) {
        const diffEntries = Array.from(strokeDiff.current.entries());
        commitDrawing(activeLayerId, diffEntries);
        strokeDiff.current.clear();
      } else if (["line", "rectangle", "ellipse"].includes(currentTool)) {
        applyPreviewToLayer(activeLayerId);
      }
    }
  };

  const previewLayer = useMemo(() => {
    return (
      <CanvasLayer
        data={previewDataRef.current}
        opacity={1}
        visible={true}
        dimensions={dimensions}
        zIndex={layers.length}
        version={previewDataVersion}
      />
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dimensions, layers.length, previewDataVersion]);

  // Use the same pixel snapping and even-size offset as drawBrush. Keep the
  // overlay in screen space so its two-tone outline stays visible at any zoom.
  const canvasLeft = pan.x + (dimensions.width * (1 - zoom)) / 2;
  const canvasTop = pan.y + (dimensions.height * (1 - zoom)) / 2;
  const rawHoverX = pointerPosition
    ? Math.floor((pointerPosition.x - canvasLeft) / zoom)
    : -1;
  const rawHoverY = pointerPosition
    ? Math.floor((pointerPosition.y - canvasTop) / zoom)
    : -1;
  const isBrushLocked =
    isDrawing &&
    brushLockedDir.current !== null &&
    lastDrawPos.current !== null;
  const hoverX = isBrushLocked ? lastDrawPos.current!.x : rawHoverX;
  const hoverY = isBrushLocked ? lastDrawPos.current!.y : rawHoverY;
  const showBrushCursor =
    pointerPosition !== null &&
    !isPanning &&
    !isPlaying &&
    ["pencil", "eraser", "blur", "sharpen", "select_brush"].includes(
      currentTool,
    ) &&
    hoverX >= 0 &&
    hoverX < dimensions.width &&
    hoverY >= 0 &&
    hoverY < dimensions.height;
  const finishInteraction = useRef<() => void>(() => {});
  finishInteraction.current = () => {
    if (owner.current !== null && containerRef.current) {
      handlePointerUp({
        pointerId: owner.current,
        currentTarget: containerRef.current,
      } as React.PointerEvent<HTMLDivElement>);
    }
    penTool.current = null;
    brushLockAnchor.current = null;
    brushLockScreenAnchor.current = null;
    brushLockedDir.current = null;
    setIsDrawing(false);
    setIsPanning(false);
  };
  useEffect(() => {
    const finish = () => finishInteraction.current();
    const visibility = () => {
      if (document.hidden) finish();
    };
    const unregister = registerCanvasInteractionFinisher(finish);
    window.addEventListener("blur", finish);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      unregister();
      window.removeEventListener("blur", finish);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  const { showPixelGrid, showTileGrid, showRulers, tileWidth, tileHeight } =
    useCanvasViewStore();
  const brushOffset = -Math.floor((brushSize - 1) / 2);
  const cursorLeft = canvasLeft + (hoverX + brushOffset) * zoom;
  const cursorTop = canvasTop + (hoverY + brushOffset) * zoom;
  const cursorSize = brushSize * zoom;
  const cursorCenterX = canvasLeft + (hoverX + 0.5) * zoom;
  const cursorCenterY = canvasTop + (hoverY + 0.5) * zoom;

  return (
    <div
      ref={containerRef}
      className="flex items-center justify-center w-full h-full bg-neutral-900 rounded-md overflow-hidden p-1 sm:p-4 relative select-none touch-none"
      onPointerEnter={trackPointer}
      onPointerLeave={() => setPointerPosition(null)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => {
        if (owner.current !== e.pointerId) return;
        handlePointerUp(e);
        penTool.current = null;
      }}
      onLostPointerCapture={(e) => {
        if (owner.current !== e.pointerId) return;
        handlePointerUp(e);
        penTool.current = null;
        setIsDrawing(false);
        setIsPanning(false);
      }}
      onPointerCancel={(e) => {
        if (owner.current !== e.pointerId) return;
        setPointerPosition(null);
        handlePointerUp(e);
        penTool.current = null;
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        aria-label="Pixel canvas"
        className="absolute left-0 top-0 rounded-sm shadow-[0_12px_36px_rgba(0,0,0,0.35)]"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: "center",
          width: dimensions.width,
          height: dimensions.height,
          imageRendering: "pixelated",
          // This pattern is intentionally rendered behind the transparent Pixi
          // canvas so empty pixels remain visually distinct from white pixels.
          backgroundColor: "#cbd3df",
          backgroundSize: "8px 8px",
          backgroundImage:
            "conic-gradient(#eef2f7 25%, #cbd3df 0 50%, #eef2f7 0 75%, #cbd3df 0)",
          cursor:
            currentTool === "pan"
              ? isPanning
                ? "grabbing"
                : "grab"
              : currentTool === "eyedropper"
                ? "crosshair"
                : "crosshair",
        }}
      >
        <div ref={canvasRef} className="w-full h-full pointer-events-none">
          {/* Pixi initializes its renderer and GPU textures at a specific size.
              Remount on dimension changes so resized pixel buffers never reach
              a renderer created for the old dimensions. */}
          <Application
            key={`${dimensions.width}x${dimensions.height}`}
            backgroundAlpha={0}
            width={dimensions.width}
            height={dimensions.height}
            antialias={false}
            resolution={1}
          >
            <pixiContainer>
              {/* Onion skin: draw the previous keyframe as a dimmed trail.
                  Each previous-frame layer is matched by id and painted
                  directly behind its corresponding current layer, so a layer
                  below the sprite (e.g. a background) no longer covers the
                  trail of the layers above it.

                  Pixi sorts children by zIndex (setting any zIndex opts the
                  container into sorting), so the onion layer sits just below
                  its matching layer (index vs index + 0.5). All stay below
                  the preview layer (zIndex = layers.length). */}
              {[...layers].reverse().map((layer, index) => (
                <React.Fragment key={layer.id}>
                  {showOnionSkin && prevLayersById.has(layer.id) && (
                    <CanvasLayer
                      key={`onion-${layer.id}`}
                      data={prevLayersById.get(layer.id)!.data}
                      opacity={prevLayersById.get(layer.id)!.opacity * 0.3}
                      visible={prevLayersById.get(layer.id)!.visible}
                      dimensions={dimensions}
                      zIndex={index}
                    />
                  )}
                  <CanvasLayer
                    key={layer.id}
                    data={layer.data}
                    opacity={layer.opacity}
                    visible={layer.visible}
                    dimensions={dimensions}
                    zIndex={index + 0.5}
                  />
                </React.Fragment>
              ))}

              {/* Preview layer for drawing shapes / moving */}
              {previewLayer}

              <SelectionOverlay
                dimensions={dimensions}
                zoom={zoom}
                selection={activeSelection || selection}
                currentTool={currentTool}
                rotatePivot={rotatePivot.current}
                scaleBounds={scaleDstBounds.current}
              />
            </pixiContainer>
          </Application>
        </div>
        {showPixelGrid && zoom >= 4 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundSize: "1px 1px",
              backgroundImage: `linear-gradient(to right, rgba(0,0,0,.35) ${1 / zoom}px, transparent ${1 / zoom}px), linear-gradient(to bottom, rgba(0,0,0,.35) ${1 / zoom}px, transparent ${1 / zoom}px)`,
            }}
          />
        )}
        {showTileGrid && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
          >
            {tileWidth * zoom >= 4 && (
              <div
                className="absolute inset-y-0 right-0"
                style={{
                  left: tileWidth,
                  backgroundImage: `repeating-linear-gradient(to right, #000b 0 ${1 / zoom}px, #fffc ${1 / zoom}px ${2 / zoom}px, transparent ${2 / zoom}px ${tileWidth}px)`,
                }}
              />
            )}
            {tileHeight * zoom >= 4 && (
              <div
                className="absolute inset-x-0 bottom-0"
                style={{
                  top: tileHeight,
                  backgroundImage: `repeating-linear-gradient(to bottom, #000b 0 ${1 / zoom}px, #fffc ${1 / zoom}px ${2 / zoom}px, transparent ${2 / zoom}px ${tileHeight}px)`,
                }}
              />
            )}
          </div>
        )}
      </div>

      {showBrushCursor && (
        <svg
          aria-hidden="true"
          data-brush-cursor
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          {["#000", "#fff"].map((stroke, index) => (
            <g
              key={stroke}
              fill="none"
              stroke={stroke}
              strokeWidth={index === 0 ? 3 : 1}
            >
              <rect
                x={cursorLeft}
                y={cursorTop}
                width={cursorSize}
                height={cursorSize}
              />
              {cursorSize >= 16 && (
                <path
                  d={`M ${cursorCenterX - 4} ${cursorCenterY} h 8 M ${cursorCenterX} ${cursorCenterY - 4} v 8`}
                />
              )}
            </g>
          ))}
        </svg>
      )}

      {showRulers && (
        <CanvasRulers left={canvasLeft} top={canvasTop} zoom={zoom} />
      )}

      {isPlaying && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-4 py-2 text-sm font-medium text-white shadow-lg backdrop-blur pointer-events-none">
          Playing Animation...
        </div>
      )}
    </div>
  );
};
