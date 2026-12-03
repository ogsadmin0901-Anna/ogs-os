"use client";

import { useState, useCallback, useEffect } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { attachFileToTestCase } from "@/actions/test-cases";
import { actionErrorMessage } from "@/lib/action-error";
import { uploadEntityFile } from "@/lib/upload-client";

interface SpreadsheetEditorProps {
  fileId: string;
  fileName: string;
  fileUrl: string;
}

export function SpreadsheetEditor({ fileId, fileName, fileUrl }: SpreadsheetEditorProps) {
  const [data, setData] = useState<Record<string, string>[]>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [editCell, setEditCell] = useState<{ row: number; col: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hasChanges, setHasChanges] = useState(false);

  // Fetch and parse Excel from R2 on mount
  useEffect(() => {
    async function loadFile() {
      try {
        const XLSX = await import("xlsx");
        const response = await fetch(fileUrl);
        const buffer = await response.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: "array" });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        const jsonData = XLSX.utils.sheet_to_json(sheet, { defval: "" }) as Record<string, unknown>[];

        const rows = jsonData.map((row) =>
          Object.fromEntries(Object.entries(row).map(([k, v]) => [k, String(v ?? "")]))
        );
        setData(rows);
        if (rows.length > 0) setColumns(Object.keys(rows[0]));
      } catch {
        toast.error("Failed to load file from R2");
      } finally {
        setLoading(false);
      }
    }
    loadFile();
  }, [fileUrl]);

  const updateCell = useCallback((rowIndex: number, col: string, value: string) => {
    setData((prev) => {
      const next = [...prev];
      next[rowIndex] = { ...next[rowIndex], [col]: value };
      return next;
    });
    setHasChanges(true);
  }, []);

  function addRow() {
    const emptyRow = Object.fromEntries(columns.map((col) => [col, ""]));
    setData((prev) => [...prev, emptyRow]);
    setHasChanges(true);
  }

  function deleteRow(index: number) {
    setData((prev) => prev.filter((_, i) => i !== index));
    setHasChanges(true);
  }

  async function handleSave() {
    setSaving(true);
    try {
      // 1. Generate Excel from current data
      const XLSX = await import("xlsx");
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "TestCases");
      const xlsxBuffer = XLSX.write(wb, { type: "array", bookType: "xlsx" });
      const blob = new Blob([xlsxBuffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });

      // 2. Upload via API route (fileId = id của test case)
      const { fileUrl, key } = await uploadEntityFile("testCase", fileId, blob, `${fileName}.xlsx`);

      // 3. Update DB
      await attachFileToTestCase(fileId, key, fileUrl);

      setHasChanges(false);
      toast.success("Saved");
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không lưu được tệp"));
    } finally {
      setSaving(false);
    }
  }

  async function handleDownload() {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "TestCases");
    XLSX.writeFile(wb, `${fileName}.xlsx`);
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-xl border border-slate-200/60 bg-white py-20 shadow-sm">
        <div className="text-center">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
          <p className="text-sm text-slate-500">Loading file from R2...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex items-center gap-2 rounded-xl border border-slate-200/60 bg-white p-3 shadow-sm">
        <Button
          onClick={handleSave}
          disabled={saving || !hasChanges}
          className="h-9 bg-blue-600 text-[13px] font-medium shadow-sm hover:bg-blue-700"
        >
          {saving ? "Saving to R2..." : "Save"}
        </Button>
        <Button
          variant="outline"
          onClick={handleDownload}
          className="h-9 border-slate-200 text-[13px] font-medium text-slate-600"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className="mr-1.5">
            <path d="M2 11V13C2 13.5523 2.44772 14 3 14H13C13.5523 14 14 13.5523 14 13V11M8 2V10M8 10L5 7M8 10L11 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          Download Excel
        </Button>
        <Button
          variant="outline"
          onClick={addRow}
          className="h-9 border-slate-200 text-[13px] font-medium text-slate-600"
        >
          + Add Row
        </Button>
        <div className="flex-1" />
        {hasChanges && (
          <span className="mr-2 text-[12px] font-medium text-amber-600">Unsaved changes</span>
        )}
      </div>

      {/* Spreadsheet */}
      <div className="overflow-auto rounded-xl border border-slate-200/60 bg-white shadow-sm">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/80">
              <th className="sticky left-0 z-10 w-12 border-r border-slate-100 bg-slate-50 px-2 py-2.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                #
              </th>
              {columns.map((col) => (
                <th
                  key={col}
                  className="min-w-[150px] border-r border-slate-100 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400"
                >
                  {col}
                </th>
              ))}
              <th className="w-12 px-2 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {data.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-b border-slate-50 hover:bg-blue-50/30">
                <td className="sticky left-0 z-10 border-r border-slate-100 bg-white px-2 py-1 text-center text-[11px] font-medium text-slate-400">
                  {rowIndex + 1}
                </td>
                {columns.map((col) => {
                  const isEditing = editCell?.row === rowIndex && editCell?.col === col;
                  return (
                    <td
                      key={col}
                      className="border-r border-slate-50 px-0 py-0"
                      onClick={() => setEditCell({ row: rowIndex, col })}
                    >
                      {isEditing ? (
                        <input
                          autoFocus
                          value={row[col]}
                          onChange={(e) => updateCell(rowIndex, col, e.target.value)}
                          onBlur={() => setEditCell(null)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") setEditCell(null);
                            if (e.key === "Tab") {
                              e.preventDefault();
                              const colIdx = columns.indexOf(col);
                              if (colIdx < columns.length - 1) {
                                setEditCell({ row: rowIndex, col: columns[colIdx + 1] });
                              } else if (rowIndex < data.length - 1) {
                                setEditCell({ row: rowIndex + 1, col: columns[0] });
                              }
                            }
                            if (e.key === "Escape") setEditCell(null);
                          }}
                          className="w-full border-2 border-blue-500 bg-white px-3 py-1.5 text-[13px] outline-none"
                        />
                      ) : (
                        <div className="cursor-cell truncate px-3 py-1.5 text-slate-700">
                          {row[col] || <span className="text-slate-300">&nbsp;</span>}
                        </div>
                      )}
                    </td>
                  );
                })}
                <td className="px-1 py-0.5 text-center">
                  <button
                    onClick={() => deleteRow(rowIndex)}
                    className="rounded p-1 text-slate-300 transition-colors hover:bg-red-50 hover:text-red-500"
                    title="Delete row"
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                      <path d="M4 4L12 12M12 4L4 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                    </svg>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data.length === 0 && (
          <div className="py-12 text-center text-sm text-slate-400">No data. Click &quot;Add Row&quot; to start.</div>
        )}
      </div>

      <p className="text-[12px] text-slate-400">
        {data.length} rows × {columns.length} columns • Click cell to edit • Tab to navigate • File stored on Cloudflare R2
      </p>
    </div>
  );
}
