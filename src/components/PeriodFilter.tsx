import { PERIOD_LABELS, type DateRange, type PeriodPreset } from '../lib/dates'
import { cx } from './ui'

export function PeriodFilter({ preset, onPreset, custom, onCustom, withAll }: { preset: PeriodPreset; onPreset(p: PeriodPreset): void; custom: DateRange; onCustom(r: DateRange): void; withAll?: boolean }) {
  const presets: PeriodPreset[] = ['today', 'week', 'month', 'prev_month', 'year', ...(withAll ? (['all'] as const) : []), 'custom']
  return (
    <div className="grid gap-2">
      <div className="scroll-x -mx-1 px-1">
        <div role="radiogroup" aria-label="Період" className="flex gap-1.5 w-max">
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={preset === p}
              onClick={() => onPreset(p)}
              className={cx('min-h-9 px-3.5 rounded-full text-[13.5px] font-semibold border transition-colors whitespace-nowrap', preset === p ? 'bg-rose text-white dark:text-[#2a1018] border-rose' : 'bg-surface border-line text-muted hover:text-rose')}
            >
              {PERIOD_LABELS[p]}
            </button>
          ))}
        </div>
      </div>
      {preset === 'custom' && (
        <div className="flex flex-wrap gap-2 items-center anim-rise">
          <input type="date" aria-label="Від" className="field !w-auto" value={custom.from} onChange={(e) => onCustom({ ...custom, from: e.target.value })} />
          <span className="text-muted">до</span>
          <input type="date" aria-label="До" className="field !w-auto" value={custom.to} onChange={(e) => onCustom({ ...custom, to: e.target.value })} />
        </div>
      )}
    </div>
  )
}
