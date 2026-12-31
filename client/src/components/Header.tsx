import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";

interface Props {
  title: string;
  onBack?: () => void;
  children?: ReactNode;
}

export function Header({ title, onBack, children }: Props) {
  const { t } = useTranslation();
  return (
    <header className="header">
      {onBack && (
        <button
          type="button"
          className="icon-button"
          onClick={onBack}
          aria-label={t("common.back")}
        >
          <Icon name="back" />
        </button>
      )}
      <h1>{title}</h1>
      <div className="header-actions">{children}</div>
    </header>
  );
}
