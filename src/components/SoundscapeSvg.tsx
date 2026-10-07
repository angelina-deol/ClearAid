import type { Paint, Scene, Shape } from '../postcard/scene.ts'
import { POSTCARD_COLORS } from '../postcard/palette.ts'

export interface SoundscapeSvgProps {
  scene: Scene
  /** Unique prefix for pattern ids, so two soundscapes on one page do not share them. */
  idPrefix: string
  /** Highlighted column, or null. */
  selected?: number | null
  className?: string
}

const paint = (p: Paint, prefix: string) => (typeof p === 'string' ? p : `url(#${prefix}-${p.pattern})`)

function renderShape(shape: Shape, key: number, prefix: string) {
  const common = { key, 'data-tag': shape.tag, 'data-column': shape.column }
  switch (shape.kind) {
    case 'rect':
      return (
        <rect
          {...common}
          x={shape.x}
          y={shape.y}
          width={shape.w}
          height={shape.h}
          fill={paint(shape.fill, prefix)}
          stroke={shape.stroke}
          strokeWidth={shape.strokeWidth}
          strokeDasharray={shape.dashed ? '4 3' : undefined}
        />
      )
    case 'circle':
      return <circle {...common} cx={shape.cx} cy={shape.cy} r={shape.r} fill={shape.fill} stroke={shape.stroke} strokeWidth={shape.strokeWidth} />
    case 'line':
      return (
        <line
          {...common}
          x1={shape.x1}
          y1={shape.y1}
          x2={shape.x2}
          y2={shape.y2}
          stroke={shape.stroke}
          strokeWidth={shape.strokeWidth}
          strokeDasharray={shape.dashed ? '3 3' : undefined}
        />
      )
    case 'path':
      return (
        <path
          {...common}
          data-stretch={shape.stretch}
          data-band={shape.band}
          d={shape.d}
          fill={shape.fill}
          stroke={shape.stroke}
          strokeWidth={shape.strokeWidth}
          strokeLinejoin="round"
        />
      )
    case 'polygon':
      return <polygon {...common} points={shape.points.map((p) => p.join(',')).join(' ')} fill={shape.fill} />
    case 'text':
      return (
        <text {...common} x={shape.x} y={shape.y} textAnchor={shape.anchor} fontSize={shape.size} fill={shape.fill} fontWeight={shape.weight}>
          {shape.text}
        </text>
      )
  }
}

/**
 * Draws a scene as SVG (PRD §6.1). No decisions are made here: every position, colour and mark
 * comes from the scene, so determinism tested on the scene holds for the drawing. System fonts and
 * no foreignObject, so the same SVG can be rasterized for PNG export (M6).
 */
export function SoundscapeSvg({ scene, idPrefix, selected = null, className }: SoundscapeSvgProps) {
  const sel = selected === null ? undefined : scene.columns[selected]
  return (
    <svg
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <pattern id={`${idPrefix}-lost`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" fill={POSTCARD_COLORS.background} />
          <line x1="0" y1="0" x2="0" y2="6" stroke={POSTCARD_COLORS.hatch} strokeWidth="1.5" />
        </pattern>
        <pattern id={`${idPrefix}-unmeasured`} width="5" height="5" patternUnits="userSpaceOnUse">
          <rect width="5" height="5" fill="#e7e5e4" />
          <circle cx="2.5" cy="2.5" r="0.9" fill={POSTCARD_COLORS.hatch} />
        </pattern>
      </defs>
      <rect width={scene.width} height={scene.height} fill={POSTCARD_COLORS.background} />
      {scene.shapes.map((shape, i) => renderShape(shape, i, idPrefix))}
      {sel && (
        <rect
          data-tag="selection"
          x={sel.x}
          y={scene.plot.y - 22}
          width={Math.max(sel.w, 2)}
          height={scene.plot.h + 80}
          rx={3}
          fill={POSTCARD_COLORS.selection}
          fillOpacity={0.12}
          stroke={POSTCARD_COLORS.selection}
          strokeWidth={2}
        />
      )}
    </svg>
  )
}
