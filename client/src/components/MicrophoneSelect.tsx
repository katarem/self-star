import { useTranslation } from "react-i18next";
import type { MicrophoneOption } from "../engine/useMicrophones";

interface Props {
  label: string;
  options: MicrophoneOption[];
  value: string;
  level: number;
  onChange: (key: string) => void;
}

/** Phones are listed with the id prefix that the desktop gives them. */
const isPhone = (deviceId: string) => deviceId.startsWith("remote:");

/** A full bar is a loud voice close to the microphone, around -10 dBFS. */
const FULL_LEVEL = 0.3;

export function MicrophoneSelect({ label, options, value, level, onChange }: Props) {
  const { t } = useTranslation();
  return (
    <label className="field">
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(({ key, device, channel }) => (
          <option key={key} value={key}>
            {isPhone(device.id)
              ? t("remote.phone", { name: device.name })
              : device.channels > 1
                ? t("setup.channel", { name: device.name, channel: channel + 1 })
                : device.name}
          </option>
        ))}
      </select>
      <span className="meter" aria-hidden="true">
        <span style={{ transform: `scaleX(${Math.min(1, Math.sqrt(level / FULL_LEVEL))})` }} />
      </span>
    </label>
  );
}
