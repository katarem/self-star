import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type RemoteHost, remoteHostStart } from "../engine/engine";
import { ErrorMessage } from "./ErrorMessage";

/** Opens this computer to phones that want to be its microphones, and shows how to reach it. */
export function PhoneHostPanel() {
  const { t } = useTranslation();
  const [host, setHost] = useState<RemoteHost | null>(null);
  const [error, setError] = useState<unknown>(null);

  const open = async () => {
    setError(null);
    try {
      setHost(await remoteHostStart());
    } catch (cause) {
      setError(cause);
    }
  };

  return (
    <section className="stack" aria-labelledby="phone-host-title">
      <h2 id="phone-host-title">{t("remote.hostTitle")}</h2>
      <p className="muted">{t("remote.hostHint")}</p>
      <ErrorMessage error={error} />
      {host ? (
        <dl className="stack">
          <dt>{t("remote.addresses")}</dt>
          <dd>
            {host.addresses.length > 0
              ? host.addresses.map((address) => `${address}:${host.port}`).join(" · ")
              : t("remote.noAddress")}
          </dd>
          <dt>{t("remote.code")}</dt>
          <dd>
            <strong>{host.code}</strong>
          </dd>
        </dl>
      ) : (
        <div className="row">
          <button type="button" onClick={() => void open()}>
            {t("remote.hostStart")}
          </button>
        </div>
      )}
    </section>
  );
}
