interface Props {
  label: string;
  value: number;
  max: number;
  step: number;
  display?: string;
  onChange: (value: number) => void;
}

export function Slider({ label, value, max, step, display, onChange }: Props) {
  return (
    <label className="slider">
      <span>{label}</span>
      <input
        type="range"
        min={0}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
      {display && <output>{display}</output>}
    </label>
  );
}
