import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { loadPreferences } from "../preferences";
import en from "./en.json";
import es from "./es.json";

export const LANGUAGES = { es: "Español", en: "English" } as const;
export type Language = keyof typeof LANGUAGES;

const systemLanguage: Language = navigator.language.startsWith("es") ? "es" : "en";

i18n.use(initReactI18next).init({
  resources: { es: { translation: es }, en: { translation: en } },
  lng: loadPreferences().language ?? systemLanguage,
  fallbackLng: "en",
  // React already escapes what it renders.
  interpolation: { escapeValue: false },
});
i18n.on("languageChanged", (language) => {
  document.documentElement.lang = language;
});
document.documentElement.lang = i18n.language;

export default i18n;
