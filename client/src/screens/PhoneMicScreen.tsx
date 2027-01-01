import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorMessage } from "../components/ErrorMessage";
import { Header } from "../components/Header";
import { MicrophoneSelect } from "../components/MicrophoneSelect";
import { startRelay, stopCapture } from "../engine/engine";
import { useMicrophones } from "../engine/useMicrophones";

interface Props {
  onBack: () => void;
}

/** Turns this phone into a microphone of a desktop on the same network. */
export function PhoneMicScreen({ onBack }: Props) {
  const { t } = useTranslation();
  const { options, denied, error: listError } = useMicrophones(true);
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState("");
  const [running, setRunning] = useState(false);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const runningRef = useRef(false);

  // Leaving the screen closes the microphone, whatever state it was in.
  useEffect(
    () => () => {
      if (runningRef.current) stopCapture().catch(() => {});
    },
    [],
  );

  const microphone = options?.find((option) => option.key === chosen) ?? options?.[0];
  const ready = address.trim() !== "" && code.trim() !== "" && name.trim() !== "" && !!microphone;

  const start = async () => {
    if (!microphone) return;
    setError(null);
    try {
      await startRelay(
        address.trim(),
        code.trim(),
        name.trim(),
        { deviceId: microphone.deviceId, channel: microphone.channel },
        (update) => setLevel(update.microphones[0]?.level ?? 0),
      );
      runningRef.current = true;
      setRunning(true);
    } catch (cause) {
      setError(cause);
    }
  };

  const stop = async () => {
    try {
      await stopCapture();
    } catch (cause) {
      setError(cause);
    }
    runningRef.current = false;
    setRunning(false);
    setLevel(0);
  };

  return (
    <main className="screen narrow">
      <Header title={t("remote.phoneTitle")} onBack={onBack} />
      <p className="muted">{t("remote.phoneHint")}</p>
      {denied && <p className="error">{t("errors.microphonePermission")}</p>}
      <ErrorMessage error={listError} />
      <ErrorMessage error={error} />
      <label className="field">
        {t("remote.address")}
        <input
          value={address}
          placeholder="192.168.1.20:47800"
          disabled={running}
          onChange={(event) => setAddress(event.target.value)}
        />
      </label>
      <label className="field">
        {t("remote.code")}
        <input
          inputMode="numeric"
          value={code}
          disabled={running}
          onChange={(event) => setCode(event.target.value)}
        />
      </label>
      <label className="field">
        {t("remote.name")}
        <input
          value={name}
          maxLength={32}
          disabled={running}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      {options && (
        <MicrophoneSelect
          label={t("remote.microphone")}
          options={options}
          value={microphone?.key ?? ""}
          level={level}
          onChange={setChosen}
        />
      )}
      <div className="row">
        {running ? (
          <button type="button" className="primary" onClick={() => void stop()}>
            {t("remote.stop")}
          </button>
        ) : (
          <button type="button" className="primary" disabled={!ready} onClick={() => void start()}>
            {t("remote.start")}
          </button>
        )}
      </div>
      {running && <p role="status">{t("remote.sending")}</p>}
    </main>
  );
}
