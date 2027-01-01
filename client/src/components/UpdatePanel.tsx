import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { checkForUpdate, type UpdateCheck } from "../update/updates";
import { ErrorMessage } from "./ErrorMessage";

type State =
  | { step: "idle" }
  | { step: "checking" }
  | { step: "done"; check: UpdateCheck }
  | { step: "installing"; version: string }
  | { step: "failed"; error: unknown };

interface Props {
  /** Checks on its own and stays silent unless a newer version exists. */
  automatic?: boolean;
}

/** Looks for a newer version of the app and installs it from inside the app. */
export function UpdatePanel({ automatic = false }: Props) {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ step: "idle" });

  /** Manual check: the reason for a failure is shown to the user. */
  const look = async () => {
    setState({ step: "checking" });
    try {
      setState({ step: "done", check: await checkForUpdate() });
    } catch (error) {
      setState({ step: "failed", error });
    }
  };

  useEffect(() => {
    if (!automatic) return;
    // Checking is a request to the outside world, so it runs once when the screen opens.
    let active = true;
    const run = async () => {
      setState({ step: "checking" });
      try {
        const check = await checkForUpdate();
        if (active) setState({ step: "done", check });
      } catch {
        // Automatic checks stay silent: the manual button shows the reason when asked.
        if (active) setState({ step: "idle" });
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [automatic]);

  const install = async (check: Extract<UpdateCheck, { status: "available" }>) => {
    setState({ step: "installing", version: check.version });
    try {
      await check.install();
      setState({ step: "idle" });
    } catch (error) {
      setState({ step: "failed", error });
    }
  };

  if (automatic && (state.step === "idle" || state.step === "checking")) return null;
  if (automatic && state.step === "done" && state.check.status === "current") return null;

  return (
    <section className="stack" aria-live="polite">
      {state.step === "idle" && (
        <div className="row">
          <button type="button" onClick={() => void look()}>
            {t("update.check")}
          </button>
        </div>
      )}
      {state.step === "checking" && <p className="muted">{t("update.checking")}</p>}
      {state.step === "done" && state.check.status === "current" && (
        <p className="muted">{t("update.current", { version: state.check.version })}</p>
      )}
      {state.step === "done" && state.check.status === "available" && (
        <div className="row">
          <p>{t("update.available", { version: state.check.version })}</p>
          <button
            type="button"
            className="primary"
            onClick={() => {
              const check = state.check;
              if (check.status === "available") void install(check);
            }}
          >
            {t("update.install")}
          </button>
        </div>
      )}
      {state.step === "installing" && (
        <p className="muted">{t("update.installing", { version: state.version })}</p>
      )}
      {state.step === "failed" && (
        <>
          <ErrorMessage error={state.error} />
          <div className="row">
            <button type="button" onClick={() => void look()}>
              {t("update.check")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
