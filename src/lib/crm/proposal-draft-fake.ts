import type { DraftFileInput } from "@/lib/crm/proposal-draft-store";

// OGS-200 — bộ file DRAFT GIẢ cho scripts/seed-proposal-draft-fake.ts (chỉ dev / test; AG-07 chưa nối vào OS). THUẦN, có test.
// Mỗi lần: 1 Báo giá (Google Sheet, có dòng kiểm giá) + 1 Deck (Google Slides). Link giả, không trỏ file thật.

/** Dòng kiểm giá agent ghi (Anna chốt Q3: agent tự kiểm, OS chỉ hiển thị). */
export const FAKE_PRICE_CHECK_NOTE = "giá giữ nguyên theo Master Quotation";

export function fakeDraftFiles(input: { brandName: string; requestId: string; round: number }): DraftFileInput[] {
  const key = `1FAKEOGS200${input.requestId}r${input.round}`;
  return [
    {
      kind: "QUOTATION",
      title: `Quotation ${input.brandName} (giả) · vòng ${input.round}`.slice(0, 300),
      url: `https://docs.google.com/spreadsheets/d/${key}/edit`,
      priceCheckNote: FAKE_PRICE_CHECK_NOTE,
    },
    {
      kind: "PROPOSAL",
      title: `Proposal ${input.brandName} (giả) · vòng ${input.round}`.slice(0, 300),
      url: `https://docs.google.com/presentation/d/${key}/edit`,
      priceCheckNote: null,
    },
  ];
}
