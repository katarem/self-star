import en from "./en.json";
import es from "./es.json";

export type Locale = "en" | "es";
export type Messages = typeof en;

export const messages: Record<Locale, Messages> = { en, es };
