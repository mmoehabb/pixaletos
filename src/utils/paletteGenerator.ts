export const PALETTE_ROLES = [
  "Primary",
  "Secondary",
  "Accent",
  "Neutral",
  "Outline",
];

export function normalizeHex(value: string) {
  const hex = value.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    return (
      "#" + [...hex.toUpperCase()].map((digit) => digit.repeat(2)).join("")
    );
  }
  return /^[0-9a-f]{6}$/i.test(hex) ? "#" + hex.toUpperCase() : null;
}

function channels(hex: string) {
  return [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
}

function toHex(rgb: number[]) {
  return (
    "#" +
    rgb
      .map((channel) => Math.round(channel).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

function hueOf(hex: string, fallback: number) {
  const [r, g, b] = channels(hex);
  if (Math.max(r, g, b) - Math.min(r, g, b) < 8) return fallback;
  return (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI;
}

function fromHsl(hue: number, saturation: number, lightness: number) {
  const amplitude = saturation * Math.min(lightness, 1 - lightness);
  return toHex(
    [0, 8, 4].map((offset) => {
      const k = (((offset + hue / 30) % 12) + 12) % 12;
      return (
        255 * (lightness - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
      );
    }),
  );
}

export function suggestColors(role: number, colors: string[], variation = 0) {
  const hue = hueOf(colors[0] || "#5478CB", 220) + variation;
  const secondary = hueOf(colors[1] || "#5478CB", hue);
  switch (role) {
    case 0:
      return [
        { label: "Ocean", hex: fromHsl(221 + variation, 0.63, 0.52) },
        { label: "Forest", hex: fromHsl(151 + variation, 0.46, 0.42) },
        { label: "Ember", hex: fromHsl(14 + variation, 0.67, 0.52) },
      ];
    case 1:
      return [
        { label: "Complementary", hex: fromHsl(hue + 180, 0.58, 0.52) },
        { label: "Analogous", hex: fromHsl(hue + 32, 0.55, 0.52) },
        { label: "Split complementary", hex: fromHsl(hue + 147, 0.57, 0.52) },
      ];
    case 2: {
      const candidates = [60, 120, 180, 240, 300].map((offset) => hue + offset);
      const distance = (a: number, b: number) =>
        180 - Math.abs(((((a - b) % 360) + 360) % 360) - 180);
      const separation = (candidate: number) =>
        Math.min(distance(candidate, hue), distance(candidate, secondary));
      return candidates
        .sort((a, b) => separation(b) - separation(a))
        .slice(0, 3)
        .map((candidate, index) => ({
          label: ["High contrast", "Bright contrast", "Soft contrast"][index],
          hex: fromHsl(candidate, 0.76 - index * 0.08, 0.6 + index * 0.04),
        }));
    }
    case 3:
      return [
        { label: "Primary tint", hex: fromHsl(hue, 0.14, 0.72) },
        { label: "Secondary tint", hex: fromHsl(secondary, 0.19, 0.6) },
        { label: "Warm gray", hex: fromHsl(42, 0.12, 0.79) },
      ];
    default:
      return [
        { label: "Primary ink", hex: fromHsl(hue, 0.27, 0.15) },
        { label: "Secondary ink", hex: fromHsl(secondary, 0.3, 0.17) },
        { label: "Neutral ink", hex: fromHsl(hue, 0.08, 0.12) },
      ];
  }
}

export function fillPaletteColors(
  colors: string[],
  locks: boolean[],
  randomize: boolean,
) {
  const next = [...colors];
  for (let index = 0; index < next.length; index++) {
    if (next[index] && (!randomize || locks[index])) continue;
    const variation = randomize ? Math.random() * 48 - 24 : 0;
    const options = suggestColors(index, next, variation);
    const choice = randomize ? Math.floor(Math.random() * options.length) : 0;
    next[index] = options[choice].hex;
  }
  return next;
}

const temperatures = { Cool: "#253A69", Neutral: "#393939", Warm: "#69402D" };
const highlights = { Cool: "#DCEAFF", Neutral: "#F4F4F4", Warm: "#FFF0CE" };

export type Temperature = keyof typeof temperatures;

export interface RampSettings {
  steps: number;
  contrast: number;
  hueShift: number;
  shadow: Temperature;
  highlight: Temperature;
}

export function getRampBaseIndex(hex: string, steps: number) {
  const rgb = channels(hex);
  if (Math.max(...rgb) < 16) return 0;
  if (Math.min(...rgb) > 239) return steps - 1;
  return (steps - 1) / 2;
}

function linearRgb(hex: string) {
  return channels(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
}

function toSrgb(value: number) {
  return (
    255 *
    (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055)
  );
}

function luminance([red, green, blue]: number[]) {
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function generateRamp(hex: string, settings: RampSettings) {
  const base = linearRgb(hex);
  const middle = getRampBaseIndex(hex, settings.steps);
  const grayscale = Math.max(...base) === Math.min(...base);
  const brightness = luminance(base);

  function tintedEndpoint(endpoint: 0 | 1, color: string) {
    const tint = linearRgb(color);
    // Reserve at least half the luminance range for shading, even at full tint.
    const available = Math.abs(brightness - endpoint);
    const cost = Math.abs(luminance(tint) - endpoint);
    const weight = grayscale
      ? 0
      : settings.hueShift * Math.min(1, available / (2 * cost));
    return tint.map((channel) => endpoint + (channel - endpoint) * weight);
  }

  const shadow = tintedEndpoint(0, temperatures[settings.shadow]);
  const highlight = tintedEndpoint(1, highlights[settings.highlight]);
  return Array.from({ length: settings.steps }, (_, index) => {
    if (index === middle) return hex;
    const isShadow = index < middle;
    const sideSteps = isShadow ? middle : settings.steps - 1 - middle;
    const amount = (Math.abs(index - middle) / sideSteps) * settings.contrast;
    const target = isShadow ? shadow : highlight;
    return toHex(
      base.map((channel, i) =>
        toSrgb(channel + (target[i] - channel) * amount),
      ),
    );
  });
}
