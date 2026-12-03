"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getTimeInsight } from "@/actions/time-insight";
import { actionErrorMessage } from "@/lib/action-error";
import type { TimeInsightView } from "@/lib/time-insight/types";

// Dữ liệu tab "Phân bổ thời gian": tải theo (người, tháng). Bản server đã render thì không tải lại lần đầu; chỉ nhận kết
// quả của lần tải mới nhất (bấm ◀ ▶ / đổi người nhanh không bị ghi đè bởi kết quả cũ). `reload` = tải lại (sau khi tạo sự kiện).

interface Request {
  person: string;
  month: string;
}

const key = (r: Request) => `${r.person}|${r.month}`;

export function useTimeInsight(request: Request, initialView: TimeInsightView | null, initialError: string | null) {
  const [view, setView] = useState<TimeInsightView | null>(initialView);
  const [error, setError] = useState<string | null>(initialError);
  const [loading, setLoading] = useState(false);
  const loadedRef = useRef<string | null>(initialView ? key({ person: initialView.person.id, month: initialView.month }) : null);
  const seqRef = useRef(0);

  const load = useCallback(async (req: Request) => {
    const seq = ++seqRef.current;
    setLoading(true);
    try {
      const next = await getTimeInsight({ person: req.person, month: req.month });
      if (seq !== seqRef.current) return;
      loadedRef.current = key(req);
      setView(next);
      setError(null);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(actionErrorMessage(err, "Không tải được phân bổ thời gian"));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, []);

  const { person, month } = request;
  useEffect(() => {
    const req = { person, month };
    if (loadedRef.current === key(req)) return;
    void load(req);
  }, [load, person, month]);

  const reload = useCallback(() => void load({ person, month }), [load, person, month]);
  return { view, error, loading, reload };
}
