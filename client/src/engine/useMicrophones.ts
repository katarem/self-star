import { useCallback, useEffect, useState } from "react";
import { type InputDevice, listInputs, requestMicrophonePermission } from "./engine";

export interface MicrophoneOption {
  /** Identifies a channel of a device in form controls. */
  key: string;
  deviceId: string;
  channel: number;
  device: InputDevice;
}

/** Every channel is an option: karaoke receivers expose one microphone per channel. */
export function microphoneOptions(inputs: InputDevice[]): MicrophoneOption[] {
  return inputs.flatMap((device) =>
    Array.from({ length: device.channels }, (_, channel) => ({
      key: microphoneKey(device.id, channel),
      deviceId: device.id,
      channel,
      device,
    })),
  );
}

export const microphoneKey = (deviceId: string, channel: number) => `${channel}:${deviceId}`;

export function useMicrophones(enabled: boolean) {
  const [options, setOptions] = useState<MicrophoneOption[] | null>(null);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    const allowed = await requestMicrophonePermission();
    setDenied(!allowed);
    if (!allowed) return;
    try {
      setOptions(microphoneOptions(await listInputs()));
    } catch (cause) {
      setError(String(cause));
    }
  }, []);
  useEffect(() => {
    if (enabled) refresh();
  }, [enabled, refresh]);

  return { options, denied, error, refresh };
}
