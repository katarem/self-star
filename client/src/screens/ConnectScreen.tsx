import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiClient, normalizeServerUrl, type ServerConfig } from "../api/client";
import { ErrorMessage } from "../components/ErrorMessage";

interface Props {
  initial: ServerConfig | null;
  onConnected: (server: ServerConfig) => void;
}

export function ConnectScreen({ initial, onConnected }: Props) {
  const { t } = useTranslation();
  const [url, setUrl] = useState(initial?.url ?? "");
  const [token, setToken] = useState(initial?.token ?? "");
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [connecting, setConnecting] = useState(false);

  const connect = async (event: FormEvent) => {
    event.preventDefault();
    const normalized = normalizeServerUrl(url);
    setInvalid(normalized === null);
    setError(null);
    if (normalized === null) return;
    const server = { url: normalized, token: token.trim() };
    setConnecting(true);
    try {
      // Health is public, so a protected call is what proves that the token works.
      await new ApiClient(server).songs();
      onConnected(server);
    } catch (cause) {
      setError(cause);
      setConnecting(false);
    }
  };

  return (
    <main className="connect">
      <form className="panel stack" onSubmit={connect}>
        <h1>{t("connect.title")}</h1>
        <p className="muted">{t("connect.intro")}</p>
        <label className="field">
          {t("connect.url")}
          <input
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder={t("connect.urlExample")}
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
          />
        </label>
        {invalid && (
          <p className="error" role="alert">
            {t("connect.invalidUrl")}
          </p>
        )}
        <label className="field">
          {t("connect.token")}
          <input
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            autoComplete="off"
          />
          <small className="muted">{t("connect.tokenHint")}</small>
        </label>
        <ErrorMessage error={error} />
        <button type="submit" className="primary" disabled={connecting}>
          {connecting ? t("connect.connecting") : t("connect.submit")}
        </button>
      </form>
    </main>
  );
}
