import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ApiClient } from "../api/client";
import type { Line, Song, SongPackage } from "../api/types";
import { ErrorMessage } from "../components/ErrorMessage";
import { Icon } from "../components/Icon";
import { Slider } from "../components/Slider";
import type { PlayerResult } from "../engine/engine";
import { toggleFullscreen } from "../fullscreen";
import type { Game } from "../navigation";
import { whenReadyToPlay } from "../playback/clock";
import { PLAYER_COLORS } from "../playback/NoteLanes";
import { type KaraokeElements, useKaraoke } from "../playback/useKaraoke";
import { loadPreferences, savePreferences } from "../preferences";

interface Props {
  api: ApiClient;
  song: Song;
  game: Game | null;
  onExit: () => void;
  onRestart: () => void;
  onResults: (results: PlayerResult[], lines: Line[]) => void;
}

export function SingScreen({ api, song, game, onExit, onRestart, onResults }: Props) {
  const { t } = useTranslation();
  const [songPackage, setSongPackage] = useState<SongPackage | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const [volumes, setVolumes] = useState(() => {
    const { guideVolume, musicVolume } = loadPreferences();
    return { guide: guideVolume, music: musicVolume };
  });
  const music = useRef<HTMLAudioElement>(null);
  const guide = useRef<HTMLAudioElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const lanes = useRef<HTMLCanvasElement>(null);
  const lyrics = useRef<HTMLElement>(null);
  const [elements] = useState<KaraokeElements>({ music, guide, video, lanes, lyrics });

  useEffect(() => {
    api.songPackage(song.id).then(setSongPackage, setLoadError);
  }, [api, song.id]);

  const lines = songPackage?.lines;
  const onFinished = useCallback(
    (results: PlayerResult[] | null) => {
      if (results && lines) onResults(results, lines);
      else onExit();
    },
    [lines, onExit, onResults],
  );
  const karaoke = useKaraoke({
    song: songPackage,
    game,
    elements,
    onFinished,
  });

  const play = useCallback(async () => {
    try {
      await whenReadyToPlay(guide.current);
      await music.current?.play();
    } catch (cause) {
      // Without a recent gesture the web view blocks playback and the start button stays.
      const blocked = cause instanceof DOMException && cause.name === "NotAllowedError";
      setPlaybackFailed(!blocked);
    }
  }, []);
  const toggle = useCallback(() => {
    if (music.current?.paused) play();
    else music.current?.pause();
  }, [play]);
  useEffect(() => {
    if (karaoke.ready) play();
  }, [karaoke.ready, play]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLButtonElement) {
        return;
      }
      if (event.key === " ") {
        event.preventDefault();
        if (karaoke.ready) toggle();
      } else if (event.key === "f") toggleFullscreen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, karaoke.ready]);

  useEffect(() => {
    if (music.current) music.current.volume = volumes.music;
    if (guide.current) guide.current.volume = volumes.guide;
    savePreferences({ guideVolume: volumes.guide, musicVolume: volumes.music });
  }, [volumes]);

  const { lineIndex, countdown, scores, singers } = karaoke;
  const line = lines?.[lineIndex];
  const nextLine = lines?.[lineIndex + 1];
  const singer = game?.linesPerTurn ? singers[lineIndex] : undefined;
  const nextSinger = game?.linesPerTurn
    ? singers.slice(lineIndex + 1).find((candidate) => candidate !== null)
    : undefined;
  const color = game?.linesPerTurn ? PLAYER_COLORS[singer ?? nextSinger ?? 0] : undefined;

  return (
    <main className="stage" style={color ? { ["--accent" as string]: color } : undefined}>
      <video
        ref={video}
        src={api.mediaUrl(song.id, "video.mp4")}
        muted
        playsInline
        preload="auto"
      />
      {/* biome-ignore lint/a11y/useMediaCaption: the lyrics on screen are the captions */}
      <audio
        ref={music}
        src={api.mediaUrl(song.id, "instrumental.m4a")}
        preload="auto"
        onPlay={() => {
          setPlaying(true);
          setStarted(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={karaoke.finish}
        onError={() => setPlaybackFailed(true)}
      />
      {/* biome-ignore lint/a11y/useMediaCaption: the lyrics on screen are the captions */}
      <audio ref={guide} src={api.mediaUrl(song.id, "vocals.m4a")} preload="auto" />

      <button
        type="button"
        className="stage-tap"
        onClick={toggle}
        disabled={!karaoke.ready}
        // A larger target for the pause button, which is the one exposed to assistive technology.
        tabIndex={-1}
        aria-hidden="true"
      />

      {game && (
        <ul className="scores">
          {game.names.map((name, index) => (
            <li
              key={index}
              style={{ color: PLAYER_COLORS[index] }}
              data-active={singer === index || undefined}
            >
              <span>{name}</span>
              <strong>{scores[index] ?? 0}</strong>
            </li>
          ))}
        </ul>
      )}
      <canvas ref={lanes} className="lanes" hidden={!game} />

      <section className="lyrics" ref={lyrics}>
        {game?.linesPerTurn && singer !== undefined && singer !== null && (
          <p className="turn">{t("sing.turn", { name: game.names[singer] })}</p>
        )}
        {countdown !== null && <p className="countdown">{countdown}</p>}
        {lines?.length === 0 && <p className="next-line">{t("sing.noLyrics")}</p>}
        {line && (
          <p className="line" data-line={lineIndex} key={lineIndex}>
            {line.words.map((word) => (
              <span key={word.startMs}>{word.text}</span>
            ))}
          </p>
        )}
        <p className="next-line">
          {game && nextSinger !== undefined && nextSinger !== null && nextSinger !== singer && (
            <strong style={{ color: PLAYER_COLORS[nextSinger] }}>
              {t("sing.nextTurn", { name: game.names[nextSinger] })}
            </strong>
          )}
          {nextLine?.text}
        </p>
      </section>

      {(loadError !== null || karaoke.error || playbackFailed) && (
        <div className="overlay">
          <div className="panel stack">
            <ErrorMessage error={loadError} />
            {karaoke.error && (
              <p className="error" role="alert">
                {t("errors.microphone", { message: karaoke.error })}
              </p>
            )}
            {playbackFailed && (
              <p className="error" role="alert">
                {t("errors.playback")}
              </p>
            )}
            <button type="button" onClick={onExit}>
              {t("sing.exit")}
            </button>
          </div>
        </div>
      )}

      {!playing && karaoke.ready && !karaoke.error && !playbackFailed && (
        <div className="overlay">
          <div className="panel stack">
            <h1>{song.title}</h1>
            <p className="muted">{song.artist}</p>
            <button type="button" className="primary big" onClick={play}>
              <Icon name="play" />
              {started ? t("sing.resume") : t("sing.tapToStart")}
            </button>
            <Slider
              label={t("sing.music")}
              value={volumes.music}
              max={1}
              step={0.05}
              onChange={(value) => setVolumes({ ...volumes, music: value })}
            />
            <Slider
              label={t("sing.guide")}
              value={volumes.guide}
              max={1}
              step={0.05}
              onChange={(value) => setVolumes({ ...volumes, guide: value })}
            />
            <div className="row">
              {started && (
                <button type="button" onClick={onRestart}>
                  {t("sing.restart")}
                </button>
              )}
              {started && game && (
                <button type="button" onClick={karaoke.finish}>
                  {t("sing.finish")}
                </button>
              )}
              <button type="button" onClick={onExit}>
                {t("sing.exit")}
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="stage-buttons">
        <button
          type="button"
          className="icon-button"
          onClick={toggle}
          disabled={!karaoke.ready}
          aria-label={playing ? t("sing.pause") : t("sing.resume")}
        >
          <Icon name={playing ? "pause" : "play"} />
        </button>
        <button
          type="button"
          className="icon-button fullscreen"
          onClick={toggleFullscreen}
          aria-label={t("sing.fullscreen")}
        >
          <Icon name="fullscreen" />
        </button>
      </div>
    </main>
  );
}
