import { useMemo, useState } from "react";
import { ApiClient } from "./api/client";
import { useNavigation } from "./navigation";
import { loadPreferences, savePreferences } from "./preferences";
import { ConnectScreen } from "./screens/ConnectScreen";
import { CreateScreen } from "./screens/CreateScreen";
import { LibraryScreen } from "./screens/LibraryScreen";
import { PhoneMicScreen } from "./screens/PhoneMicScreen";
import { ReplaysScreen, ReplayViewer } from "./screens/ReplayScreen";
import { ResultsScreen } from "./screens/ResultsScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { SetupScreen } from "./screens/SetupScreen";
import { SingScreen } from "./screens/SingScreen";

export function App() {
  const [server, setServer] = useState(() => loadPreferences().server);
  const [changingServer, setChangingServer] = useState(false);
  // Changing the key mounts the song again from the start.
  const [attempt, setAttempt] = useState(0);
  const { screen, open, replace, back, home } = useNavigation();
  const api = useMemo(() => server && new ApiClient(server), [server]);

  if (!api || !server || changingServer) {
    return (
      <ConnectScreen
        initial={server}
        onConnected={(connected) => {
          savePreferences({ server: connected });
          setServer(connected);
          setChangingServer(false);
          home();
        }}
      />
    );
  }

  switch (screen.name) {
    case "library":
      return (
        <LibraryScreen
          api={api}
          onSing={(song) => open({ name: "setup", song })}
          onCreate={() => open({ name: "create" })}
          onSettings={() => open({ name: "settings" })}
          onReplays={() => open({ name: "replays" })}
        />
      );
    case "phone-mic":
      return <PhoneMicScreen onBack={back} />;
    case "replays":
      return <ReplaysScreen onBack={back} onOpen={(id) => open({ name: "replay", id })} />;
    case "replay":
      return <ReplayViewer key={screen.id} id={screen.id} onBack={back} />;
    case "create":
      return <CreateScreen api={api} onBack={back} />;
    case "settings":
      return (
        <SettingsScreen
          server={server}
          onBack={back}
          onChangeServer={() => setChangingServer(true)}
          onPhoneMic={() => open({ name: "phone-mic" })}
        />
      );
    case "setup":
      return (
        <SetupScreen
          song={screen.song}
          onBack={back}
          onStart={(game) => open({ name: "sing", song: screen.song, game })}
        />
      );
    case "sing":
      return (
        <SingScreen
          key={attempt}
          api={api}
          song={screen.song}
          game={screen.game}
          onExit={back}
          onRestart={() => setAttempt((count) => count + 1)}
          onResults={(results, lines) =>
            screen.game &&
            replace({ name: "results", song: screen.song, game: screen.game, results, lines })
          }
        />
      );
    case "results":
      return (
        <ResultsScreen
          song={screen.song}
          game={screen.game}
          results={screen.results}
          lines={screen.lines}
          onAgain={() => replace({ name: "sing", song: screen.song, game: screen.game })}
          onLibrary={home}
        />
      );
  }
}
