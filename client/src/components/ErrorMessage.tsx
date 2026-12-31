import { useTranslation } from "react-i18next";
import { ApiError } from "../api/client";

/** Shows a server or engine error in the user's language. */
export function ErrorMessage({ error }: { error: unknown }) {
  const { t, i18n } = useTranslation();
  if (!error) return null;
  const code = error instanceof ApiError ? error.code : "unexpected";
  const message = error instanceof Error ? error.message : String(error);
  const key = i18n.exists(`errors.${code}`) ? code : "unexpected";
  return (
    <p className="error" role="alert">
      {t(`errors.${key}`, { message })}
    </p>
  );
}
