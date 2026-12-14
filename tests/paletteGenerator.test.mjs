import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fillPaletteColors,
  generateRamp,
  getRampBaseIndex,
  normalizeHex,
  suggestColors,
} from "../src/utils/paletteGenerator.ts";

const settings = {
  steps: 5,
  contrast: 0.75,
  hueShift: 0.3,
  shadow: "Cool",
  highlight: "Warm",
};

test("shade ramps preserve the base and stay distinct at black and white", () => {
  for (const base of ["#000000", "#FFFFFF", "#808080", "#FF0000", "#0000FF"]) {
    const ramp = generateRamp(base, settings);
    assert.equal(ramp[getRampBaseIndex(base, settings.steps)], base);
    assert.equal(new Set(ramp).size, settings.steps);
    for (const color of ramp) assert.match(color, /^#[0-9A-F]{6}$/);
  }
});

test("secondary suggestions respond to the primary and accept grayscale anchors", () => {
  const first = suggestColors(1, ["#FF0000"]);
  assert.deepEqual(first, suggestColors(1, ["#FF0000"]));
  assert.notDeepEqual(first, suggestColors(1, ["#0000FF"]));
  for (const { hex } of suggestColors(1, ["#808080"])) {
    assert.equal(normalizeHex(hex), hex);
  }
});

test("HEX normalization accepts shorthand and rejects invalid colors", () => {
  assert.equal(normalizeHex(" abc "), "#AABBCC");
  assert.equal(normalizeHex("#12"), null);
  assert.equal(normalizeHex("#11223344"), null);
});

test("auto-fill preserves selections and randomization preserves locked colors", () => {
  const colors = ["#FF0000", "", "#123456", "", ""];
  const locks = [true, false, false, false, false];
  const filled = fillPaletteColors(colors, locks, false);
  assert.equal(filled[0], colors[0]);
  assert.equal(filled[2], colors[2]);
  assert.ok(filled.every((hex) => normalizeHex(hex) === hex));
  assert.equal(fillPaletteColors(filled, locks, true)[0], colors[0]);
});

function luminance(hex) {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)
    .map((pair) => {
      const value = parseInt(pair, 16) / 255;
      return value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test("temperature and hue shift affect both sides of saturated ramps", () => {
  for (const base of ["#FF0000", "#0000FF"]) {
    const options = { ...settings, hueShift: 1 };
    const ramp = generateRamp(base, options);
    const plain = generateRamp(base, { ...options, hueShift: 0 });
    const warm = generateRamp(base, { ...options, shadow: "Warm" });
    const cool = generateRamp(base, { ...options, highlight: "Cool" });
    assert.notEqual(ramp[0], warm[0]);
    assert.notEqual(ramp.at(-1), cool.at(-1));
    assert.notEqual(ramp[0], plain[0]);
    assert.notEqual(ramp.at(-1), plain.at(-1));
  }
});

test("maximum contrast and tint keep shades ordered by luminance", () => {
  for (const base of ["#464647", "#FF0000", "#0000FF", "#FFFF00", "#EFEFEE"]) {
    for (const temperature of ["Warm", "Cool", "Neutral"]) {
      const ramp = generateRamp(base, {
        steps: 9,
        contrast: 1,
        hueShift: 1,
        shadow: temperature,
        highlight: temperature,
      });
      for (let i = 1; i < ramp.length; i++) {
        assert.ok(luminance(ramp[i - 1]) < luminance(ramp[i]), ramp.join(" "));
      }
    }
  }
});
