import { useReferenceViewStore } from "../../store/referenceView";

const rulerSize = 24;

function Ruler({
  origin,
  length,
  zoom,
  vertical = false,
}: {
  origin: number;
  length: number;
  zoom: number;
  vertical?: boolean;
}) {
  const step = 2 ** Math.max(0, Math.ceil(Math.log2(64 / zoom)));
  const minorStep = Math.max(1, step / 4);
  const first = Math.ceil((rulerSize - origin) / (minorStep * zoom));
  const last = Math.floor((length - origin) / (minorStep * zoom));

  return (
    <svg
      className={`absolute left-0 top-0 bg-neutral-800 ${vertical ? "h-full border-r" : "w-full border-b"} border-neutral-600`}
      width={vertical ? rulerSize : undefined}
      height={vertical ? undefined : rulerSize}
    >
      <g transform={vertical ? "translate(24 0) rotate(90)" : undefined}>
        {Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => {
          const value = (first + index) * minorStep;
          const position = origin + value * zoom;
          const major = value % step === 0;
          const tickLength = major ? 11 : 6;
          return (
            <g key={value} transform={`translate(${position} 0)`}>
              <path
                d={
                  vertical ? `M 0 0 V ${tickLength}` : `M 0 24 v -${tickLength}`
                }
                className={major ? "stroke-neutral-300" : "stroke-neutral-500"}
              />
              {major && (
                <text
                  x="3"
                  y={vertical ? 21 : 11}
                  className="fill-neutral-100 font-mono text-[10px]"
                >
                  {value}
                </text>
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

export function CanvasRulers({
  left,
  top,
  zoom,
}: {
  left: number;
  top: number;
  zoom: number;
}) {
  const { width, height } = useReferenceViewStore(
    (state) => state.canvasViewportSize,
  );

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      <Ruler origin={left} length={width} zoom={zoom} />
      <Ruler origin={top} length={height} zoom={zoom} vertical />
      <div className="absolute left-0 top-0 size-6 border-b border-r border-neutral-600 bg-neutral-800" />
    </div>
  );
}
