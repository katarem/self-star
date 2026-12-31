import { useMemo, useState } from "react";
import { ApiClient } from "./api/client";
import { useNavigation } from "./navigation";
import { loadPreferences, savePreferences } from "./preferences";
import { ConnectScreen } from "./screens/ConnectScreen";
import { CreateScreen } from "./screens/CreateScreen";
import { LibraryScreen } from "./screens/LibraryScreen";
import { ResultsScreen } from "./screens/ResultsScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { SetupScreen } from "./screens/SetupScreen";
import { SingScreen } from "./screens/SingScreen";

export function App() {
  const [server, setServer] = useState(() => loadPreferences().server);
  const [changingServer, setChangingServer] = useState(false);
  // Changing the key mounts the song again from the start.
  const [attempt, setAttempt] = useState(0);
  const { screen, open, replace, back } = useNavigation();
  const api = useMemo(() => server && new ApiClient(server), [server]);

  if (!api || !server || changingServer) {
    return (
      <ConnectScreen
        initial={server}
        onConnected={(connected) => {
          savePreferences({ server: connected });
          setServer(connected);
          setChangingServer(false);
          replace({ name: "library" });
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
        />
      );
    case "create":
      return <CreateScreen api={api} onBack={back} />;
    case "settings":
      return (
        <SettingsScreen
          server={server}
          onBack={back}
          onChangeServer={() => setChangingServer(true)}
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
          onLibrary={() => replace({ name: "library" })}
        />
      );
  }
}
