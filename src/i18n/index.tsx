"use client";

import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import english from "@/i18n/en.json";
import hindi from "@/i18n/hi.json";

export type Language = "en" | "hi";
type Values = Record<string, string | number>;
type I18nContextValue = {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: string, values?: Values) => string;
};

const dictionaries: Record<Language, Record<string, string>> = { en: english, hi: hindi };
const I18nContext = createContext<I18nContextValue>({
  language: "en",
  setLanguage: () => undefined,
  t: key => key
});
let activeLanguage: Language = "en";

export function translate(language: Language, key: string, values: Values = {}) {
  const phrase = dictionaries[language][key] || key;
  return phrase.replace(/\{([^}]+)\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match
  );
}

export function translateForCurrentLanguage(key: string) {
  return translate(activeLanguage, key);
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>("en");
  const setLanguage = useCallback((next: Language) => {
    const selected = next === "hi" ? "hi" : "en";
    activeLanguage = selected;
    setLanguageState(selected);
  }, []);
  const value = useMemo<I18nContextValue>(() => ({
    language,
    setLanguage,
    t: (key, values) => translate(language, key, values)
  }), [language]);

  useEffect(() => {
    activeLanguage = language;
    document.documentElement.lang = language;
  }, [language]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
