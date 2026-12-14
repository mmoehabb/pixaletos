import { useEffect, useRef, useState } from "react";
import { Lock, Unlock, X } from "lucide-react";
import {
  fillPaletteColors,
  generateRamp,
  getRampBaseIndex,
  normalizeHex,
  PALETTE_ROLES,
  suggestColors,
} from "../../utils/paletteGenerator";
import type { RampSettings, Temperature } from "../../utils/paletteGenerator";

const field =
  "rounded border border-neutral-700 bg-neutral-950 px-2 py-1.5 text-sm";
const button =
  "rounded border border-neutral-700 px-3 py-1.5 text-sm hover:bg-neutral-700 disabled:opacity-40";
const temperatures: Temperature[] = ["Cool", "Neutral", "Warm"];

interface Props {
  foregroundColor: string;
  onCancel: () => void;
  onSave: (name: string, colors: string[]) => void;
}

export function PaletteGeneratorDialog({
  foregroundColor,
  onCancel,
  onSave,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const foreground = normalizeHex(
    foregroundColor.replace(/^(#[0-9a-f]{6})[0-9a-f]{2}$/i, "$1"),
  );
  const [values, setValues] = useState(() => [
    foreground ?? "",
    "",
    "",
    "",
    "",
  ]);
  const [locks, setLocks] = useState(() => PALETTE_ROLES.map(() => false));
  const [active, setActive] = useState(foreground ? 1 : 0);
  const [name, setName] = useState("Generated Palette");
  const [settings, setSettings] = useState<RampSettings>({
    steps: 5,
    contrast: 0.75,
    hueShift: 0.3,
    shadow: "Cool",
    highlight: "Warm",
  });

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const colors = values.map((value) => normalizeHex(value) ?? "");
  const ramps = colors.map((color) =>
    color ? generateRamp(color, settings) : [],
  );
  const swatches = [...new Set(ramps.flat())];
  const canSave = colors.every(Boolean) && Boolean(name.trim());
  const role = PALETTE_ROLES[active];

  function pick(color: string) {
    setValues((previous) =>
      previous.map((value, index) => (index === active ? color : value)),
    );
  }

  return (
    <dialog
      ref={dialog}
      aria-modal="true"
      aria-labelledby="palette-generator-title"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onKeyDown={(event) => event.stopPropagation()}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(38rem,calc(100vw-2rem))] overflow-auto rounded-lg border border-neutral-700 bg-neutral-900 p-4 text-neutral-100 shadow-xl backdrop:bg-black/60 sm:p-6"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (canSave) onSave(name.trim(), swatches);
        }}
        className="flex flex-col gap-4"
      >
        <header className="flex items-center justify-between gap-2">
          <h2 id="palette-generator-title" className="text-lg font-semibold">
            Generate Palette
          </h2>
          <button
            type="button"
            aria-label="Close palette generator"
            onClick={onCancel}
            className="rounded p-2 hover:bg-neutral-700"
          >
            <X size={18} />
          </button>
        </header>

        <div
          role="group"
          aria-label="Base colors"
          className="grid grid-cols-5 gap-1 sm:gap-2"
        >
          {PALETTE_ROLES.map((label, index) => (
            <button
              key={label}
              type="button"
              aria-pressed={index === active}
              onClick={() => setActive(index)}
              className="min-w-0 rounded p-1 text-[10px] hover:bg-neutral-800 aria-pressed:bg-neutral-700 sm:text-xs"
            >
              <span
                className="mb-1 block h-8 rounded-sm border border-neutral-600"
                style={{
                  background:
                    colors[index] ||
                    "repeating-linear-gradient(135deg,#262626 0 4px,#333 4px 8px)",
                }}
              />
              {label}
              {locks[index] && (
                <Lock aria-label="Locked" size={10} className="ml-0.5 inline" />
              )}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-3 border-y border-neutral-800 py-3">
          <div className="flex flex-wrap items-end gap-2">
            <input
              type="color"
              aria-label={`Pick ${role.toLowerCase()} color`}
              value={colors[active] || "#808080"}
              onChange={(event) => pick(event.target.value)}
              className="h-9 w-12 cursor-pointer rounded border border-neutral-700"
            />
            <label className="flex flex-col gap-1 text-xs">
              {role} HEX
              <input
                value={values[active]}
                placeholder="#RRGGBB"
                aria-invalid={Boolean(values[active] && !colors[active])}
                onChange={(event) => pick(event.target.value)}
                className={`${field} w-28 font-mono`}
              />
            </label>
            <button
              type="button"
              aria-label={`Lock ${role.toLowerCase()} for randomization`}
              aria-pressed={locks[active]}
              title="Lock for randomization"
              disabled={!colors[active]}
              onClick={() =>
                setLocks((previous) =>
                  previous.map((locked, index) =>
                    index === active ? !locked : locked,
                  ),
                )
              }
              className={button}
            >
              {locks[active] ? <Lock size={16} /> : <Unlock size={16} />}
            </button>
            <div className="flex flex-wrap gap-2 sm:ml-auto">
              <button
                type="button"
                className={button}
                onClick={() =>
                  setValues(fillPaletteColors(colors, locks, false))
                }
              >
                Auto-fill
              </button>
              <button
                type="button"
                className={button}
                onClick={() =>
                  setValues(fillPaletteColors(colors, locks, true))
                }
              >
                Randomize
              </button>
            </div>
          </div>
          {values[active] && !colors[active] && (
            <p className="text-xs text-red-300">
              Enter a 3- or 6-digit HEX color.
            </p>
          )}
          <div
            role="group"
            aria-label={`Suggested ${role.toLowerCase()} colors`}
            className="flex flex-wrap gap-2"
          >
            {active > 0 && !colors[0] ? (
              <p className="text-xs text-neutral-400">
                Choose a primary color for tailored suggestions.
              </p>
            ) : (
              suggestColors(active, colors).map(({ label, hex }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => pick(hex)}
                  title={hex}
                  className="flex items-center gap-1.5 rounded border border-neutral-700 py-1 pl-1 pr-2 text-xs hover:bg-neutral-700"
                >
                  <span
                    className="h-4 w-4 rounded-sm"
                    style={{ backgroundColor: hex }}
                  />
                  {label}
                </button>
              ))
            )}
          </div>
        </div>

        <section aria-label="Palette preview" className="flex flex-col gap-1.5">
          <div className="grid grid-cols-[4rem_1fr] items-center text-xs text-neutral-400">
            <span>{swatches.length} colors</span>
            <div className="flex justify-between">
              <span>Shadows</span>
              <span>Base swatches outlined</span>
              <span>Highlights</span>
            </div>
          </div>
          {ramps.map((ramp, index) => (
            <div
              key={PALETTE_ROLES[index]}
              className="grid grid-cols-[4rem_1fr] items-center text-xs"
            >
              <span>{PALETTE_ROLES[index]}</span>
              <div className="flex h-7 overflow-hidden rounded-sm border border-neutral-700">
                {ramp.map((hex, step) => (
                  <span
                    key={step}
                    title={hex}
                    className={`flex-1 ${step === getRampBaseIndex(colors[index], settings.steps) ? "ring-1 ring-inset ring-white/70" : ""}`}
                    style={{ backgroundColor: hex }}
                  >
                    <span className="sr-only">{hex}</span>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </section>

        <details className="text-sm text-neutral-300">
          <summary className="cursor-pointer">Advanced settings</summary>
          <div className="mt-2 flex flex-wrap gap-3">
            <label className="flex items-center gap-2">
              Shades
              <select
                className={field}
                value={settings.steps}
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    steps: Number(event.target.value),
                  })
                }
              >
                {[3, 5, 7, 9].map((steps) => (
                  <option key={steps}>{steps}</option>
                ))}
              </select>
            </label>
            {(["contrast", "hueShift"] as const).map((key) => (
              <label key={key} className="flex flex-col gap-1">
                {key === "contrast" ? "Contrast" : "Hue shift"}
                <input
                  type="range"
                  min={key === "contrast" ? 0.25 : 0}
                  max={1}
                  step={0.05}
                  value={settings[key]}
                  onChange={(event) =>
                    setSettings({
                      ...settings,
                      [key]: Number(event.target.value),
                    })
                  }
                />
              </label>
            ))}
            {(["shadow", "highlight"] as const).map((key) => (
              <label key={key} className="flex items-center gap-2">
                {key === "shadow"
                  ? "Shadow temperature"
                  : "Highlight temperature"}
                <select
                  className={field}
                  value={settings[key]}
                  onChange={(event) =>
                    setSettings({
                      ...settings,
                      [key]: event.target.value as Temperature,
                    })
                  }
                >
                  {temperatures.map((temperature) => (
                    <option key={temperature}>{temperature}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </details>

        <footer className="flex flex-wrap items-end gap-2 border-t border-neutral-800 pt-3">
          <label className="flex min-w-32 flex-1 flex-col gap-1 text-xs">
            Palette name
            <input
              className={field}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <button type="button" className={button} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSave}
            className="rounded bg-indigo-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-40"
          >
            Save &amp; Use
          </button>
        </footer>
      </form>
    </dialog>
  );
}
