"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { attachFileToTestCase } from "@/actions/test-cases";
import { actionErrorMessage } from "@/lib/action-error";
import { UPLOAD_FAILED_MESSAGE, uploadEntityFile } from "@/lib/upload-client";

const REQUIRED_HEADERS = [
  "Tên Testcase",
  "Điều kiện tiên quyết",
  "Bước thực hiện",
  "Kết quả mong đợi",
  "Kết quả thực tế",
  "Evidence",
  "Trạng thái",
];

async function validateExcelHeaders(file: File): Promise<{ valid: boolean; missing: string[]; extra: string[] }> {
  const { read, utils } = await import("xlsx");
  const buffer = await file.arrayBuffer();
  const wb = read(buffer, { type: "array" });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) return { valid: false, missing: [...REQUIRED_HEADERS], extra: [] };

  // Read first row as headers
  const rows = utils.sheet_to_json<string[]>(ws, { header: 1 });
  const headerRow = (rows[0] ?? []).map((h) => String(h).trim());

  const missing = REQUIRED_HEADERS.filter((h) => !headerRow.includes(h));
  const extra = headerRow.filter((h) => h && !REQUIRED_HEADERS.includes(h));

  return { valid: missing.length === 0, missing, extra };
}

interface ExcelUploadProps {
  testCaseId: string;
  replace?: boolean;
}

export function ExcelUpload({ testCaseId, replace }: ExcelUploadProps) {
  const router = useRouter();
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<{ missing: string[]; extra: string[] } | null>(null);

  const processFile = useCallback(async (file: File) => {
    setError(null);

    if (!file.name.match(/\.(xlsx|xls|csv)$/i)) {
      toast.error("Please upload an Excel or CSV file");
      return;
    }

    // Validate headers
    try {
      const result = await validateExcelHeaders(file);
      if (!result.valid) {
        setError({ missing: result.missing, extra: result.extra });
        toast.error("File header does not match template");
        return;
      }
    } catch {
      toast.error("Cannot read file. Please check the format.");
      return;
    }

    setUploading(true);
    try {
      const { fileUrl, key } = await uploadEntityFile("testCase", testCaseId, file);
      await attachFileToTestCase(testCaseId, key, fileUrl);

      toast.success("File uploaded");
      setError(null);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, UPLOAD_FAILED_MESSAGE));
    } finally {
      setUploading(false);
    }
  }, [testCaseId, router]);

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) processFile(file);
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) processFile(file);
    e.target.value = "";
  }

  return (
    <div className="space-y-1.5">
      <label
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`flex cursor-pointer items-center gap-2 rounded-lg border-2 border-dashed px-3 py-2.5 transition-colors ${
          error
            ? "border-red-300 bg-red-50/30 hover:border-red-400"
            : dragging
              ? "border-blue-400 bg-blue-50/50"
              : "border-slate-200 hover:border-blue-300 hover:bg-blue-50/30"
        }`}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className={`shrink-0 ${error ? "text-red-400" : "text-slate-400"}`}>
          <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
        </svg>
        <span className={`text-[12px] font-medium ${error ? "text-red-500" : "text-slate-500"}`}>
          {uploading ? "Uploading..." : replace ? "Replace File" : "Upload Excel"}
        </span>
        <input
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={handleFileChange}
          disabled={uploading}
          className="hidden"
        />
      </label>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px]">
          <p className="font-semibold text-red-700 mb-1">Header does not match template:</p>
          {error.missing.length > 0 && (
            <p className="text-red-600">
              <span className="font-medium">Missing:</span> {error.missing.join(", ")}
            </p>
          )}
          {error.extra.length > 0 && (
            <p className="text-amber-600">
              <span className="font-medium">Unexpected:</span> {error.extra.join(", ")}
            </p>
          )}
          <p className="mt-1 text-red-500">
            Required: {REQUIRED_HEADERS.join(" | ")}
          </p>
        </div>
      )}
    </div>
  );
}
