import { useAppStore } from "../../store";
import type { AIEditorContext, Keyframe, Layer } from "../../types";
import { getActiveProvider } from "./registry";

const cloneLayers = (layers: Layer[]): Layer[] =>
  layers.map((layer) => ({
    ...layer,
    data: new Uint8ClampedArray(layer.data),
  }));

const cloneKeyframes = (keyframes: Keyframe[]): Keyframe[] =>
  keyframes.map((frame) => ({
    ...frame,
    layers: cloneLayers(frame.layers),
  }));

export const insertAIAnimation = (frames: Uint8ClampedArray[]) => {
  // Persist the current canvas into the active keyframe before capturing the
  // before/after snapshots so playback includes exactly what is on screen.
  useAppStore.getState().updateCurrentKeyframe();
  const state = useAppStore.getState();

  const baseLayers = cloneLayers(state.layers);
  const animationLayerId = crypto.randomUUID();
  const newKeyframes: Keyframe[] = frames.map((data, index) => ({
    id: crypto.randomUUID(),
    layers: [
      {
        id: animationLayerId,
        name: `AI Animation ${index + 1}`,
        visible: true,
        opacity: 1,
        data,
      },
      ...cloneLayers(baseLayers),
    ],
  }));

  const existingKeyframes = cloneKeyframes(state.keyframes);
  const activeIndex = existingKeyframes.findIndex(
    (frame) => frame.id === state.activeKeyframeId,
  );
  const insertAt =
    activeIndex === -1 ? existingKeyframes.length : activeIndex + 1;
  const afterKeyframes = [
    ...existingKeyframes.slice(0, insertAt),
    ...newKeyframes,
    ...existingKeyframes.slice(insertAt),
  ];

  const before = {
    keyframes: cloneKeyframes(state.keyframes),
    layers: cloneLayers(state.layers),
    activeKeyframeId: state.activeKeyframeId,
    activeLayerId: state.activeLayerId,
  };
  const after = {
    keyframes: cloneKeyframes(afterKeyframes),
    layers: cloneLayers(newKeyframes[0].layers),
    activeKeyframeId: newKeyframes[0].id,
    activeLayerId: animationLayerId,
  };

  const restore = (snapshot: typeof before) =>
    useAppStore.setState({
      keyframes: cloneKeyframes(snapshot.keyframes),
      layers: cloneLayers(snapshot.layers),
      activeKeyframeId: snapshot.activeKeyframeId,
      activeLayerId: snapshot.activeLayerId,
    });

  useAppStore.getState().executeCommand({
    name: "AI Animation",
    undo: () => restore(before),
    redo: () => restore(after),
  });

  useAppStore.setState({
    keyframes: cloneKeyframes(afterKeyframes),
    layers: cloneLayers(newKeyframes[0].layers),
    activeKeyframeId: newKeyframes[0].id,
    activeLayerId: animationLayerId,
    isTimelineVisible: true,
  });
};

export const generateAnimationFrames = async (
  frames: number,
  prompt: string,
  context: AIEditorContext,
): Promise<
  | { success: true; frames: Uint8ClampedArray[]; message: string }
  | { success: false; error: string }
> => {
  const provider = getActiveProvider();

  if (provider.generateAnimation) {
    const result = await provider.generateAnimation(frames, prompt, context);
    if (!result) {
      return { success: false, error: "No response from provider" };
    }
    if (result.success === false) {
      return { success: false, error: result.error || "Generation failed" };
    }
    if (
      !result.frames ||
      !Array.isArray(result.frames) ||
      result.frames.length === 0
    ) {
      return { success: false, error: "Provider returned no animation frames" };
    }
    return {
      success: true,
      frames: result.frames,
      message: result.message || `Generated ${frames} animation frames`,
    };
  }

  // Fallback for providers without a native animation endpoint: generate each
  // frame independently so animation works across OpenAI, custom APIs, etc.
  const generated: Uint8ClampedArray[] = [];
  for (let i = 0; i < frames; i++) {
    const framePrompt =
      frames === 1 ? prompt : `${prompt} (frame ${i + 1} of ${frames})`;
    const result = await provider.generate(framePrompt, context);
    if (!result || result.success === false) {
      return {
        success: false,
        error: result?.error || `Failed to generate frame ${i + 1}`,
      };
    }
    if (!result.data) {
      return {
        success: false,
        error: `Frame ${i + 1} returned no image data`,
      };
    }
    generated.push(result.data);
  }

  return {
    success: true,
    frames: generated,
    message: `Generated ${frames} animation frames`,
  };
};
