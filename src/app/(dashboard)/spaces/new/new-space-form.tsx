"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createSpace } from "@/actions/spaces";
import { actionErrorMessage } from "@/lib/action-error";
import { spaceHomeHref } from "@/lib/space-types";

/** Mã space tối đa 3 ký tự (khớp createSpace). */
const SPACE_KEY_MAX = 3;

// Chữ hiển thị (tên / mô tả mẫu) lấy theo khoá dịch `templates.<type>.*`. HR & FIN (OGS-148): luôn riêng tư — chỉ thành viên + Admin.
const TEMPLATES = [
  {
    type: "SCRUM",
    privateOnly: false,
    color: "border-blue-300 bg-blue-50",
    selectedColor: "border-blue-500 bg-blue-50 ring-2 ring-blue-200",
    iconBg: "bg-blue-600",
    icon: (
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
      </svg>
    ),
  },
  {
    type: "CRM",
    privateOnly: false,
    color: "border-green-300 bg-green-50",
    selectedColor: "border-green-500 bg-green-50 ring-2 ring-green-200",
    iconBg: "bg-green-600",
    icon: (
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" />
      </svg>
    ),
  },
  {
    type: "HR_FIN",
    privateOnly: true,
    color: "border-amber-300 bg-amber-50",
    selectedColor: "border-amber-500 bg-amber-50 ring-2 ring-amber-200",
    iconBg: "bg-amber-600",
    icon: (
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18" /><path d="M8 15h3" /><path d="M14 15h2" />
      </svg>
    ),
  },
  // OGS-355: mẫu "Đơn giản" — danh sách việc gọn (space General dùng mẫu này).
  {
    type: "SIMPLE",
    privateOnly: false,
    color: "border-slate-300 bg-slate-50",
    selectedColor: "border-slate-500 bg-slate-50 ring-2 ring-slate-200",
    iconBg: "bg-slate-700",
    icon: (
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 6h11" /><path d="M9 12h11" /><path d="M9 18h11" /><path d="M4 6l1 1 2-2" /><path d="M4 12l1 1 2-2" /><path d="M4 18l1 1 2-2" />
      </svg>
    ),
  },
] as const;

/** `allowedTypes`: loại space người xem tạo được (OGS-146: thiếu quyền Xem Dự án & Công việc → không có Scrum). */
export function NewSpaceForm({ allowedTypes }: { allowedTypes: readonly string[] }) {
  const t = useTranslations("app.dashboard.spaces.new.newSpaceForm");
  const router = useRouter();
  const templates = TEMPLATES.filter((tpl) => allowedTypes.includes(tpl.type));
  // Chỉ 1 mẫu → vào thẳng form, bỏ bước chọn mẫu.
  const hasChoice = templates.length > 1;
  const [step, setStep] = useState<"template" | "form">(hasChoice ? "template" : "form");
  const [selectedType, setSelectedType] = useState<string>(templates[0]?.type ?? "CRM");
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !key.trim()) return;
    setLoading(true);
    try {
      const space = await createSpace({ name: name.trim(), key: key.trim(), description: description || undefined, type: selectedType });
      toast.success(t("daTaoSpace"));
      router.push(spaceHomeHref(space.id));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongTaoDuocSpace")));
    } finally {
      setLoading(false);
    }
  }

  if (step === "template") {
    return (
      <div className="mx-auto max-w-3xl space-y-8 animate-fade-in">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t("taoSpace")}</h1>
          <p className="mt-1 text-[14px] text-slate-500">{t("chonMauDeBatDau")}</p>
        </div>

        {/* 4 mẫu (OGS-355) → lưới 2 × 2; 3 mẫu → 3 cột. */}
        <div className={`grid gap-4 ${templates.length === 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
          {templates.map((tpl) => {
            const isSelected = selectedType === tpl.type;
            return (
            <button
              key={tpl.type}
              onClick={() => { setSelectedType(tpl.type); setStep("form"); }}
              className={`group relative rounded-xl border-2 p-6 text-left transition-all duration-200 hover:shadow-xl hover:scale-[1.04] hover:-translate-y-1 ${isSelected ? tpl.selectedColor : tpl.color}`}
            >
              {/* Selected checkmark */}
              {isSelected && (
                <div className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-white shadow-sm">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="text-green-600"><path d="M20 6L9 17l-5-5" /></svg>
                </div>
              )}
              <div className={`mb-4 flex h-14 w-14 items-center justify-center rounded-xl ${tpl.iconBg} shadow-lg transition-transform duration-200 group-hover:scale-110`}>
                {tpl.icon}
              </div>
              <h3 className="text-[16px] font-bold text-slate-900 mb-1.5">{t(`templates.${tpl.type}.name`)}</h3>
              <p className="text-[13px] text-slate-600 leading-[1.6]">{t(`templates.${tpl.type}.description`)}</p>
              {tpl.privateOnly && <PrivateNote label={t("riengTu")} hint={t("riengTuGoiY")} />}
            </button>
            );
          })}
        </div>
      </div>
    );
  }

  const template = templates.find((tpl) => tpl.type === selectedType) ?? TEMPLATES.find((tpl) => tpl.type === selectedType)!;

  return (
    <div className="mx-auto max-w-lg space-y-6 animate-fade-in">
      {hasChoice && (
        <button onClick={() => setStep("template")} className="inline-flex items-center gap-1 text-[13px] text-slate-500 hover:text-slate-700">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M10 12L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          {t("quayLaiChonMau")}
        </button>
      )}

      <div className="flex items-center gap-3">
        <div className={`flex h-12 w-12 items-center justify-center rounded-xl ${template.iconBg} shadow-lg`}>{template.icon}</div>
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("spaceMoi", { name: t(`templates.${template.type}.name`) })}</h1>
          <p className="text-[12px] text-slate-500 leading-[1.5]">{t(`templates.${template.type}.description`)}</p>
          {template.privateOnly && <PrivateNote label={t("riengTu")} hint={t("riengTuGoiY")} />}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200/60 bg-white p-6 shadow-none space-y-5">
        <div className="space-y-2">
          <Label className="text-[13px] font-medium text-slate-700">{t("tenSpace")}</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("vdArenaApp")} required className="h-11 rounded-lg text-[14px] border-slate-200 focus:border-blue-400 focus:ring-blue-100" />
        </div>
        <div className="space-y-2">
          <Label className="text-[13px] font-medium text-slate-700">{t("ma")} <span className="font-normal text-slate-500">{t("maGoiY")}</span></Label>
          <Input value={key} onChange={(e) => setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, SPACE_KEY_MAX))}
            placeholder={t("vdExc")} required maxLength={SPACE_KEY_MAX} className="h-11 rounded-lg text-[14px] font-mono uppercase border-slate-200 focus:border-blue-400 focus:ring-blue-100" />
        </div>
        <div className="space-y-2">
          <Label className="text-[13px] font-medium text-slate-700">{t("moTa")}</Label>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t("spaceDungDeLamGi")} rows={3} className="rounded-lg text-[13px] leading-[1.6] border-slate-200 focus:border-blue-400 focus:ring-blue-100" />
        </div>
        <Button type="submit" disabled={loading} className="h-11 w-full rounded-lg bg-blue-600 text-[14px] font-semibold hover:bg-blue-700 shadow-md hover:shadow-lg transition-all">
          {loading ? t("dangTao") : t("taoSpaceNut")}
        </Button>
      </form>
    </div>
  );
}

/** Ghi chú "Riêng tư" của mẫu HR & FIN. */
function PrivateNote({ label, hint }: { label: string; hint: string }) {
  return (
    <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200" title={hint}>
      <Lock className="h-3 w-3" aria-hidden />{label}
      <span className="sr-only"> — {hint}</span>
    </p>
  );
}
