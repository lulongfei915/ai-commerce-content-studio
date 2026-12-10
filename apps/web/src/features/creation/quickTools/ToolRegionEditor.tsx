import { useRef, useState, type PointerEvent } from 'react';
import type { ReadyMaterial, ToolRegion } from './api';

type Point = ToolRegion['points'][number];

function relativePoint(event: PointerEvent<SVGSVGElement>): Point {
  const box = event.currentTarget.getBoundingClientRect();
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)];
}

export function ToolRegionEditor({ source, regions, disabled, onChange }: {
  source: ReadyMaterial; regions: ToolRegion[]; disabled: boolean; onChange: (marks: ToolRegion[]) => void;
}) {
  const [kind, setKind] = useState<ToolRegion['kind']>('box');
  const [drawing, setDrawing] = useState<ToolRegion>();
  const active = useRef<ToolRegion>();
  const pointer = useRef<number>();
  const max = 8;
  function cancel() {
    pointer.current = undefined;
    active.current = undefined;
    setDrawing(undefined);
  }
  function move(point: Point) {
    const mark = active.current;
    if (!mark) return;
    const points = mark.kind === 'box' ? [mark.points[0], point]
      : mark.points.length < 160 ? [...mark.points, point] : [...mark.points.slice(0, -1), point];
    active.current = { ...mark, points };
    setDrawing(active.current);
  }
  function complete(event: PointerEvent<SVGSVGElement>) {
    if (pointer.current !== event.pointerId || !active.current) return;
    move(relativePoint(event));
    const mark = active.current;
    const [first, last] = mark.points;
    if (mark.kind === 'brush' || (Math.abs(last[0] - first[0]) >= 0.005
      && Math.abs(last[1] - first[1]) >= 0.005)) onChange([...regions, mark]);
    cancel();
  }
  return <div className="tool-region-editor">
    <div className="tool-region-toolbar" role="group" aria-label="标记工具">
      <button type="button" aria-pressed={kind === 'box'} disabled={disabled}
        onClick={() => setKind('box')}>框选</button>
      <button type="button" aria-pressed={kind === 'brush'} disabled={disabled}
        onClick={() => setKind('brush')}>涂抹</button>
      <button type="button" disabled={disabled || !regions.length}
        onClick={() => onChange(regions.slice(0, -1))}>撤回上一步</button>
      <button type="button" disabled={disabled || !regions.length} onClick={() => onChange([])}>清空标记</button>
      <small aria-live="polite">{regions.length}/{max} 区域</small>
    </div>
    <div className="tool-region-frame">
      <div className="tool-region-picture" style={{ maxWidth: `min(${270 * source.width / source.height}px, ${42 * source.width / source.height}dvh)` }}>
        <img src={source.src} alt="待标记的原图" draggable={false} />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="图片标记区域"
          data-disabled={disabled || regions.length >= max} onPointerDown={(event) => {
            if (disabled || regions.length >= max || pointer.current !== undefined || event.button !== 0) return;
            event.preventDefault();
            const start = relativePoint(event);
            pointer.current = event.pointerId;
            active.current = { kind, points: kind === 'box' ? [start, start] : [start] };
            setDrawing(active.current);
            event.currentTarget.setPointerCapture?.(event.pointerId);
          }} onPointerMove={(event) => {
            if (pointer.current === event.pointerId) move(relativePoint(event));
          }} onPointerUp={complete} onPointerCancel={cancel} onLostPointerCapture={cancel}>
          {(drawing ? [...regions, drawing] : regions).map(({ kind: mode, points }, index) => {
            const [x, y] = points[0].map((n) => n * 100);
            const [x2, y2] = (points[1] ?? points[0]).map((n) => n * 100);
            const left = mode === 'box' ? Math.min(x, x2) : x;
            const top = mode === 'box' ? Math.min(y, y2) : y;
            return <g key={index}>
              {mode === 'box' ? <rect x={left} y={top} width={Math.abs(x - x2)} height={Math.abs(y - y2)}
                fill="currentColor" fillOpacity=".17" strokeWidth="2" vectorEffect="non-scaling-stroke" />
                : <polyline points={points.map(([px, py]) => `${px * 100},${py * 100}`).join(' ')}
                  fill="none" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke" />}
              <text x={Math.min(left + 1, 94)} y={Math.max(6, top + 5)}
                stroke="#171717" strokeWidth="3" vectorEffect="non-scaling-stroke" paintOrder="stroke" fontSize="5">{index + 1}</text>
            </g>;
          })}
        </svg>
      </div>
    </div>
  </div>;
}
