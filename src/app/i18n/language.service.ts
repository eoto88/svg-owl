import { Injectable, computed, effect, signal } from '@angular/core';
import { en } from './en';
import { fr } from './fr';

/** To add a language: its texts here, and its labels in server/vocabulary.json. */
const LANGUAGES = {
  en: { name: 'English', messages: en },
  fr: { name: 'Français', messages: fr },
};
export type Language = keyof typeof LANGUAGES;
const KEY = 'svg-owl.language';

function saved(): Language {
  try {
    const value = localStorage.getItem(KEY);
    if (value && Object.hasOwn(LANGUAGES, value)) return value as Language;
  } catch {
    // storage refused by the browser: the choice is not kept
  }
  return 'en';
}

@Injectable({ providedIn: 'root' })
export class LanguageService {
  readonly all = Object.entries(LANGUAGES).map(([id, { name }]) => ({ id: id as Language, name }));
  readonly current = signal<Language>(saved());
  /** Texts of the interface in the current language. */
  readonly t = computed(() => LANGUAGES[this.current()].messages);

  constructor() {
    effect(() => (document.documentElement.lang = this.current()));
  }

  choose(language: Language): void {
    this.current.set(language);
    try {
      localStorage.setItem(KEY, language);
    } catch {
      // see saved()
    }
  }
}
