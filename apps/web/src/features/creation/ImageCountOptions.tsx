import { useId } from 'react';
import { imageCountPresets, maxImageTotal } from './imageOptions';
import './quick-parameters.css';

export function ImageCountOptions({
  value, onChange, label, maxOutputs = 6, referenceCount = 0, disabled,
}: {
  value: number;
  onChange: (count: number) => void;
  label?: string;
  maxOutputs?: number;
  referenceCount?: number;
  disabled?: boolean;
}) {
  const limitId = useId();
  const options = imageCountPresets.filter((count) => count <= maxOutputs);
  const exceedsReferenceLimit = (count: number) => referenceCount + count > maxImageTotal;
  return (
    <div className="quick-parameter-section" role={label ? 'group' : undefined} aria-label={label}>
      {label && <span className="quick-parameter-label">{label}</span>}
      {!options.includes(value) && <span className="quick-parameter-label">当前 {value} 张</span>}
      <div className="quick-value-options image-count-options">
        {options.map((count) => (
          <button key={count} type="button" aria-pressed={count === value}
            disabled={disabled || exceedsReferenceLimit(count)}
            aria-describedby={exceedsReferenceLimit(count) ? limitId : undefined}
            onClick={() => onChange(count)}>
            {count} 张
          </button>
        ))}
      </div>
      {options.some(exceedsReferenceLimit) && (
        <span className="quick-parameter-label" id={limitId}>
          参考图与生成图合计最多 {maxImageTotal} 张。
        </span>
      )}
    </div>
  );
}
