import appVi from "../../../messages/vi.json";
import appEn from "../../../messages/en.json";
import { HUB_BASE_MESSAGES, appHubBranch, hubTranslator, mergeHubTree, type HubLocale, type HubMessageTree, type HubTranslator } from "./hub-i18n";

// Chữ Company Hub ĐẦY ĐỦ cho máy chủ + test (OGS-207): bộ riêng src/lib/company-hub/messages/* + chữ mới ở messages/{vi,en}.json chung
// (nhánh components.companyHub). KHÔNG import file này ở component client (nhúng cả file chữ chung vào gói JS) — client dùng
// HubI18nProvider (lấy nhánh đó qua next-intl useMessages).

const APP_BRANCH: Record<HubLocale, HubMessageTree | undefined> = { vi: appHubBranch(appVi), en: appHubBranch(appEn) };

export const HUB_MESSAGES: Record<HubLocale, HubMessageTree> = {
  vi: mergeHubTree(HUB_BASE_MESSAGES.vi, APP_BRANCH.vi),
  en: mergeHubTree(HUB_BASE_MESSAGES.en, APP_BRANCH.en),
};

export function hubAppTranslator(locale: HubLocale): HubTranslator {
  return hubTranslator(locale, APP_BRANCH[locale], APP_BRANCH.vi);
}
