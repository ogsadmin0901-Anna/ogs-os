export const translations = {
  en: {
    dashboard: "Dashboard",
    bugs: "Bugs",
    testCases: "Test Cases",
    quality: "Quality",
    users: "Users",
    products: "Product line",
    signOut: "Sign out",
  },
} as const;

export type TranslationKey = keyof typeof translations.en;
