import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ServerConfig } from "../api/client";
import { Choice } from "../components/Choice";
import { Header } from "../components/Header";
import { MicrophoneSelect } from "../components/MicrophoneSelect";
import { PhoneHostPanel } from "../components/PhoneHostPanel";
import { Slider } from "../components/Slider";
import { UpdatePanel } from "../components/UpdatePanel";
import {
  finishCalibration,
  finishPitchCalibration,
  startCalibration,
  startPitchCalibration,
  stopCapture,
  syncClock,
} from "../engine/engine";
import { useMicrophones } from "../engine/useMicrophones";
import { LANGUAGES, type Language } from "../i18n";
import { BEEPS_MS, beepsWav } from "../playback/beeps";
import { playReferenceTone, REFERENCE_MIDI, REFERENCE_SECONDS } from "../playback/referenceTone";
import { loadPreferences, savePreferences } from "../preferences";

const MAX_LATENCY_MS = 600;
/** Beyond this the singer is in another key, which a calibration should not correct. */
const MAX_OFFSET_SEMITONES = 6;
const SYNC_INTERVAL_MS = 100;

interface Props {
  server: ServerConfig;
  onBack: () => void;
  onChangeServer: () => void;
  onPhoneMic: () => void;
}

export function SettingsScreen({ server, onBack, onChangeServer, onPhoneMic }: Props) {
  const { t, i18n } = useTranslation();
  const [latency, setLatency] = useState(() => loadPreferences().latencyMs);
  const [pitchOffsets, setPitchOffsets] = useState(() => loadPreferences().pitchOffsets);
  const [playerNames] = useState(() => loadPreferences().playerNames);

  const changeLatency = (latencyMs: number) => {
    setLatency(latencyMs);
    savePreferences({ latencyMs });
  };
  const changePitchOffset = (singer: string, semitones: number) => {
    const next = { ...pitchOffsets, [singer]: semitones };
    setPitchOffsets(next);
    savePreferences({ pitchOffsets: next });
  };
  const changeLanguage = (language: Language) => {
    savePreferences({ language });
    i18n.changeLanguage(language);
  };

  return (
    <main className="screen narrow">
      <Header title={t("settings.title")} onBack={onBack} />
      <UpdatePanel />
      <PhoneHostPanel />
      <div className="row">
        <button type="button" onClick={onPhoneMic}>
          {t("remote.openPhoneMic")}
        </button>
      </div>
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
        <h2>{t("settings.pitch")}</h2>
        <p className="muted">{t("settings.pitchHint")}</p>
        <PitchCalibration
          offsets={pitchOffsets}
          names={playerNames}
          onMeasured={changePitchOffset}
        />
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

type PitchState =
  | { step: "idle" | "listening" | "notHeard" }
  | { step: "measured"; semitones: number }
  | { step: "failed"; message: string };

/** Plays a reference note and measures how far from it a singer is, to correct their songs. */
function PitchCalibration({
  offsets,
  names,
  onMeasured,
}: {
  offsets: Record<string, number>;
  names: string[];
  onMeasured: (singer: string, semitones: number) => void;
}) {
  const { t } = useTranslation();
  const [opened, setOpened] = useState(false);
  const { options, denied, error } = useMicrophones(opened);
  const [chosen, setChosen] = useState("");
  const [singer, setSinger] = useState(names[0] ?? "");
  const [level, setLevel] = useState(0);
  const [state, setState] = useState<PitchState>({ step: "idle" });

  const singerName = singer.trim();
  const microphone = options?.find((option) => option.key === chosen) ?? options?.[0];
  const offset = offsets[singerName] ?? 0;

  const measure = async () => {
    if (!microphone || !singerName) return;
    setState({ step: "listening" });
    try {
      await startPitchCalibration(microphone, (update) =>
        setLevel(update.microphones[0]?.level ?? 0),
      );
      await playReferenceTone(REFERENCE_MIDI, REFERENCE_SECONDS);
      const measured = await finishPitchCalibration(REFERENCE_MIDI);
      if (measured === null) {
        setState({ step: "notHeard" });
        return;
      }
      const semitones = Math.max(
        -MAX_OFFSET_SEMITONES,
        Math.min(MAX_OFFSET_SEMITONES, Math.round(measured * 10) / 10),
      );
      setState({ step: "measured", semitones });
      onMeasured(singerName, semitones);
    } catch (cause) {
      await stopCapture().catch(() => {});
      setState({ step: "failed", message: String(cause) });
    }
  };

  if (!opened) {
    return (
      <div className="row">
        <button type="button" onClick={() => setOpened(true)}>
          {t("settings.pitchCalibrate")}
        </button>
      </div>
    );
  }
  const failure = error ?? (state.step === "failed" ? state.message : null);
  return (
    <div className="stack">
      <label className="stack">
        {t("settings.pitchSinger")}
        <input
          type="text"
          list="pitch-singers"
          value={singer}
          onChange={(event) => setSinger(event.target.value)}
        />
        <datalist id="pitch-singers">
          {names.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </label>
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
          {singerName ? (
            <p role="status">{t("settings.pitchCurrent", { value: formatOffset(offset) })}</p>
          ) : (
            <p className="muted">{t("settings.pitchNeedName")}</p>
          )}
          <div className="row">
            <button
              type="button"
              onClick={measure}
              disabled={!singerName || state.step === "listening"}
            >
              {t("settings.pitchCalibrate")}
            </button>
            {singerName && offset !== 0 && (
              <button type="button" onClick={() => onMeasured(singerName, 0)}>
                {t("settings.pitchReset")}
              </button>
            )}
          </div>
        </>
      )}
      <p role="status">
        {state.step === "listening" && t("settings.pitchCalibrating")}
        {state.step === "notHeard" && t("settings.pitchNotHeard")}
        {state.step === "measured" &&
          t("settings.pitchMeasured", { value: formatOffset(state.semitones) })}
      </p>
    </div>
  );
}

/** Signed semitones with one decimal, as shown to the player. */
function formatOffset(semitones: number): string {
  const sign = semitones > 0 ? "+" : "";
  return `${sign}${semitones.toFixed(1)}`;
}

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
      syncClock(audio.currentTime * 1000, null, !audio.paused).catch(() => {});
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
