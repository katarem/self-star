import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Song } from "../api/types";
import { Choice } from "../components/Choice";
import { Header } from "../components/Header";
import { Icon } from "../components/Icon";
import { MicrophoneSelect } from "../components/MicrophoneSelect";
import { type Difficulty, type Microphone, startMonitor, stopCapture } from "../engine/engine";
import { type MicrophoneOption, microphoneKey, useMicrophones } from "../engine/useMicrophones";
import type { Game } from "../navigation";
import { PLAYER_COLORS } from "../playback/NoteLanes";
import { loadPreferences, savePreferences } from "../preferences";

const MAX_PLAYERS = PLAYER_COLORS.length;

interface Props {
  song: Song;
  onBack: () => void;
  /** Receives null to sing without points. */
  onStart: (game: Game | null) => void;
}

export function SetupScreen({ song, onBack, onStart }: Props) {
  const { t } = useTranslation();
  const [saved] = useState(loadPreferences);
  const [scored, setScored] = useState(song.hasNotes);
  const [shared, setShared] = useState(false);
  const [linesPerTurn, setLinesPerTurn] = useState(4);
  const [names, setNames] = useState<string[]>(saved.playerNames.length ? saved.playerNames : [""]);
  const [chosenKeys, setChosenKeys] = useState<string[]>(
    saved.microphones.map((mic) => microphoneKey(mic.deviceId, mic.channel)),
  );
  const [difficulty, setDifficulty] = useState<Difficulty>(saved.difficulty);
  const [levels, setLevels] = useState<number[]>([]);
  const [monitorError, setMonitorError] = useState<string | null>(null);
  const { options, denied, error, refresh } = useMicrophones(scored);

  const players = shared ? Math.max(2, names.length) : names.length;
  const microphones = assignMicrophones(options ?? [], chosenKeys, shared ? 1 : players);
  const keys = microphones.map((mic) => mic.key);
  const duplicated = new Set(keys).size !== keys.length;
  const nameOf = (index: number) =>
    names[index]?.trim() || t("setup.playerDefault", { number: index + 1 });

  // The joined keys are stable between renders, unlike the array.
  const monitored = scored && !duplicated ? keys.join("\n") : "";
  useEffect(() => {
    if (!monitored) return;
    const selection = monitored.split("\n").map(parseKey);
    setMonitorError(null);
    startMonitor(selection, (update) => {
      setLevels(update.microphones.map((mic) => mic.level));
      if (update.error) setMonitorError(update.error);
    }).catch((cause) => setMonitorError(String(cause)));
    return () => {
      stopCapture();
    };
  }, [monitored]);

  const changeMicrophone = (index: number, key: string) =>
    setChosenKeys(keys.map((current, i) => (i === index ? key : current)));
  const changeName = (index: number, name: string) =>
    setNames(Array.from({ length: players }, (_, i) => (i === index ? name : (names[i] ?? ""))));

  const start = async () => {
    if (!scored) return onStart(null);
    const selection = keys.map(parseKey);
    savePreferences({ playerNames: names, microphones: selection, difficulty });
    // Some systems refuse to open a microphone that the level meters still hold.
    await stopCapture();
    onStart({
      names: Array.from({ length: players }, (_, index) => nameOf(index)),
      microphones: selection,
      difficulty,
      linesPerTurn: shared ? linesPerTurn : null,
    });
  };

  const microphoneError = error ?? monitorError;
  return (
    <main className="screen narrow">
      <Header title={song.title} onBack={onBack} />
      <Choice
        legend={t("setup.mode")}
        name="mode"
        value={scored ? "scored" : "free"}
        options={[
          { value: "scored", label: t("setup.scored"), disabled: !song.hasNotes },
          { value: "free", label: t("setup.free") },
        ]}
        onChange={(mode) => setScored(mode === "scored")}
      />
      {!song.hasNotes && <p className="muted">{t("setup.noNotes")}</p>}

      {scored && (
        <>
          <Choice
            legend={t("setup.microphones")}
            name="sharing"
            value={shared ? "shared" : "own"}
            options={[
              { value: "own", label: t("setup.perPlayer") },
              { value: "shared", label: t("setup.shared") },
            ]}
            onChange={(sharing) => setShared(sharing === "shared")}
          />
          {denied && (
            <p className="error" role="alert">
              {t("errors.microphonePermission")}
            </p>
          )}
          {microphoneError && (
            <p className="error" role="alert">
              {t("errors.microphone", { message: microphoneError })}
            </p>
          )}
          {options?.length === 0 && (
            <p className="error" role="alert">
              {t("setup.noMicrophones")}
            </p>
          )}

          {shared && options && microphones[0] && (
            <>
              <MicrophoneSelect
                label={t("setup.sharedMicrophone")}
                options={options}
                value={microphones[0].key}
                level={levels[0] ?? 0}
                onChange={(key) => changeMicrophone(0, key)}
              />
              <Choice
                legend={t("setup.linesPerTurn")}
                name="lines"
                value={linesPerTurn}
                options={[1, 2, 4].map((count) => ({
                  value: count,
                  label: t("setup.lines", { count }),
                }))}
                onChange={setLinesPerTurn}
              />
            </>
          )}

          <section className="stack">
            <h2>{t("setup.players")}</h2>
            {Array.from({ length: players }, (_, index) => {
              const microphone = shared ? undefined : microphones[index];
              return (
                <div className="player" key={index} style={{ borderColor: PLAYER_COLORS[index] }}>
                  <label className="field">
                    {t("setup.playerName")}
                    <input
                      value={names[index] ?? ""}
                      onChange={(event) => changeName(index, event.target.value)}
                      placeholder={t("setup.playerDefault", { number: index + 1 })}
                      maxLength={20}
                    />
                  </label>
                  {microphone && options && (
                    <MicrophoneSelect
                      label={t("setup.microphone")}
                      options={options}
                      value={microphone.key}
                      level={levels[index] ?? 0}
                      onChange={(key) => changeMicrophone(index, key)}
                    />
                  )}
                  {players > (shared ? 2 : 1) && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={t("setup.removePlayer", { name: nameOf(index) })}
                      onClick={() => {
                        setNames(names.filter((_, i) => i !== index));
                        if (!shared) setChosenKeys(keys.filter((_, i) => i !== index));
                      }}
                    >
                      <Icon name="close" />
                    </button>
                  )}
                </div>
              );
            })}
            {duplicated && (
              <p className="error" role="alert">
                {t("setup.duplicated")}
              </p>
            )}
            <div className="row">
              {players < MAX_PLAYERS && (
                <button
                  type="button"
                  onClick={() =>
                    setNames(Array.from({ length: players + 1 }, (_, i) => names[i] ?? ""))
                  }
                >
                  <Icon name="plus" />
                  {t("setup.addPlayer")}
                </button>
              )}
              <button type="button" onClick={refresh}>
                {t("setup.refresh")}
              </button>
            </div>
          </section>

          <Choice
            legend={t("setup.difficulty")}
            name="difficulty"
            value={difficulty}
            options={(["easy", "normal", "hard"] as const).map((value) => ({
              value,
              label: t(`setup.${value}`),
            }))}
            onChange={setDifficulty}
          />
        </>
      )}
      <button
        type="button"
        className="primary big"
        disabled={scored && (keys.length === 0 || duplicated)}
        onClick={start}
      >
        {t("setup.start")}
      </button>
    </main>
  );
}

/** Keeps the chosen microphones that still exist and gives free ones to the other players. */
export function assignMicrophones(
  options: MicrophoneOption[],
  chosenKeys: string[],
  count: number,
): MicrophoneOption[] {
  const chosen = Array.from({ length: count }, (_, index) =>
    options.find((option) => option.key === chosenKeys[index]),
  );
  const used = new Set(chosen.map((option) => option?.key));
  const free = options.filter((option) => !used.has(option.key));
  return chosen
    .map((option) => option ?? free.shift() ?? options[0])
    .filter((option) => option !== undefined);
}

function parseKey(key: string): Microphone {
  const separator = key.indexOf(":");
  return { channel: Number(key.slice(0, separator)), deviceId: key.slice(separator + 1) };
}
