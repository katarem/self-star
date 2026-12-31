import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ServerConfig } from "../api/client";
import { Choice } from "../components/Choice";
import { Header } from "../components/Header";
import { MicrophoneSelect } from "../components/MicrophoneSelect";
import { Slider } from "../components/Slider";
import { finishCalibration, startCalibration, stopCapture, syncClock } from "../engine/engine";
import { useMicrophones } from "../engine/useMicrophones";
import { LANGUAGES, type Language } from "../i18n";
import { BEEPS_MS, beepsWav } from "../playback/beeps";
import { loadPreferences, savePreferences } from "../preferences";

const MAX_LATENCY_MS = 600;
const SYNC_INTERVAL_MS = 100;

interface Props {
  server: ServerConfig;
  onBack: () => void;
  onChangeServer: () => void;
}

export function SettingsScreen({ server, onBack, onChangeServer }: Props) {
  const { t, i18n } = useTranslation();
  const [latency, setLatency] = useState(() => loadPreferences().latencyMs);

  const changeLatency = (latencyMs: number) => {
    setLatency(latencyMs);
    savePreferences({ latencyMs });
  };
  const changeLanguage = (language: Language) => {
    savePreferences({ language });
    i18n.changeLanguage(language);
  };

  return (
    <main className="screen narrow">
      <Header title={t("settings.title")} onBack={onBack} />
      <Choice
        legend={t("settings.language")}
        name="language"
        value={i18n.language as Language}
        options={(Object.keys(LANGUAGES) as Language[]).map((value) => ({
          value,
          label: LANGUAGES[value],
        }))}
        onChange={changeLanguage}
      />
      <section className="stack">
        <h2>{t("settings.latency")}</h2>
        <p className="muted">{t("settings.latencyHint")}</p>
        <Slider
          label={t("settings.latency")}
          value={latency}
          max={MAX_LATENCY_MS}
          step={5}
          display={t("settings.milliseconds", { value: latency })}
          onChange={changeLatency}
        />
        <Calibration onMeasured={changeLatency} />
      </section>
      <section className="stack">
        <h2>{t("settings.server")}</h2>
        <p className="muted">{server.url}</p>
        <div className="row">
          <button type="button" onClick={onChangeServer}>
            {t("settings.changeServer")}
          </button>
        </div>
      </section>
    </main>
  );
}

type CalibrationState =
  | { step: "idle" | "listening" | "notHeard" }
  | { step: "measured"; latency: number }
  | { step: "failed"; message: string };

/** Plays beeps through the same path as the songs and measures when the microphone hears them. */
function Calibration({ onMeasured }: { onMeasured: (latencyMs: number) => void }) {
  const { t } = useTranslation();
  const [opened, setOpened] = useState(false);
  const { options, denied, error } = useMicrophones(opened);
  const [chosen, setChosen] = useState("");
  const [level, setLevel] = useState(0);
  const [state, setState] = useState<CalibrationState>({ step: "idle" });
  const cleanUp = useRef(() => {});
  useEffect(() => () => cleanUp.current(), []);

  const microphone = options?.find((option) => option.key === chosen) ?? options?.[0];

  const measure = async () => {
    if (!microphone) return;
    setState({ step: "listening" });
    const url = URL.createObjectURL(beepsWav());
    const audio = new Audio(url);
    const sync = () => {
      syncClock(audio.currentTime * 1000, !audio.paused).catch(() => {});
    };
    const timer = window.setInterval(sync, SYNC_INTERVAL_MS);
    let cancelled = false;
    const release = () => {
      window.clearInterval(timer);
      audio.pause();
      URL.revokeObjectURL(url);
      cleanUp.current = () => {};
    };
    cleanUp.current = () => {
      cancelled = true;
      release();
      stopCapture();
    };
    try {
      await startCalibration(microphone, (update) => setLevel(update.microphones[0]?.level ?? 0));
      if (cancelled) return;
      const ended = new Promise((resolve, reject) => {
        audio.onended = resolve;
        audio.onerror = reject;
      });
      await audio.play();
      sync();
      await ended;
      const measured = await finishCalibration(BEEPS_MS);
      if (measured === null) setState({ step: "notHeard" });
      else {
        const latency = Math.min(MAX_LATENCY_MS, Math.max(0, Math.round(measured)));
        setState({ step: "measured", latency });
        onMeasured(latency);
      }
      release();
    } catch (cause) {
      cleanUp.current();
      setState({ step: "failed", message: String(cause) });
    }
  };

  if (!opened) {
    return (
      <div className="row">
        <button type="button" onClick={() => setOpened(true)}>
          {t("settings.calibrate")}
        </button>
      </div>
    );
  }
  const failure = error ?? (state.step === "failed" ? state.message : null);
  return (
    <div className="stack">
      {denied && (
        <p className="error" role="alert">
          {t("errors.microphonePermission")}
        </p>
      )}
      {failure && (
        <p className="error" role="alert">
          {t("errors.microphone", { message: failure })}
        </p>
      )}
      {options?.length === 0 && <p className="error">{t("setup.noMicrophones")}</p>}
      {options && microphone && (
        <>
          <MicrophoneSelect
            label={t("setup.microphone")}
            options={options}
            value={microphone.key}
            level={level}
            onChange={setChosen}
          />
          <div className="row">
            <button type="button" onClick={measure} disabled={state.step === "listening"}>
              {t("settings.calibrate")}
            </button>
          </div>
        </>
      )}
      <p role="status">
        {state.step === "listening" && t("settings.calibrating")}
        {state.step === "notHeard" && t("settings.notHeard")}
        {state.step === "measured" && t("settings.calibrated", { value: state.latency })}
      </p>
    </div>
  );
}
