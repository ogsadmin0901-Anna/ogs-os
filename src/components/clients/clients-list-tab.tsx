"use client";

import "./clients-list.css";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { CustomSelect } from "@/components/custom-select";
import { useFormat } from "@/components/i18n/use-format";
import { ClientsExportDialog } from "@/components/clients/clients-export-dialog";
import { OverflowMenu } from "@/components/os/overflow-menu";
import { BulkCustomerDeleteFlow, ClientDeleteFlow, type ClientDeleteTarget } from "@/components/clients/client-delete-flow";
import { ClientsKanban, type ChangeClientStatus } from "@/components/clients/clients-status-tab";
import { changeClientStatusFromScreen } from "@/actions/clients-screen";
import { actionErrorMessage } from "@/lib/action-error";
import type { ClientStatusValue } from "@/lib/crm/client-status-model";
import type { ClientFinance } from "@/lib/crm/clients-overview-model";
import {
  CLIENTS_MAIN_ACTION_EVENT,
  clientRowHref,
  clientsCreateHref,
  clientsTabHref,
  type ClientListRow,
  type ClientsListView,
  type ClientsMainAction,
} from "@/lib/crm/clients-screen-model";
import {
  CLIENT_STAT_CARDS,
  EMPTY_CLIENT_LIST_FILTER,
  LIST_STATUS_OPTIONS,
  activeStatCard,
  clientInitial,
  clientStatCounts,
  filterListRows,
  listPicOptions,
  parseListStatus,
  type ClientListV3Filter,
} from "@/lib/crm/clients-list-model";
import { withStatusOverrides } from "@/lib/crm/clients-status-board-model";
import { KpiFitGroup } from "@/components/os/kpi-fit-group";
import { KeepTogether } from "@/components/os/keep-together";
import { cn } from "@/lib/utils";
import { ProjectCreateStudio } from "@/components/create-studio/project-create-studio";

// OGS-357 — tab Danh sách của Client Studio V3 (US1), dựng đúng mockup Tab 1 (CSS: clients-list.css, khoá trong `.cslist`):
//  - 4 thẻ số Tổng / Đang hoạt động / Đang chào dịch vụ / Đàm phán hợp đồng — đếm mọi khách người xem thấy trong Phạm vi đang chọn, không đổi
//    theo ô Tìm / ô lọc. Bấm thẻ → đổi ô lọc Trạng thái theo (Tổng = Mọi tình trạng); thẻ đang chọn có class active.
//  - Panel "Danh mục khách hàng": dòng phụ "X / Y khách" (X = đang hiện sau lọc, Y = tổng), nút gạt List / Kanban gắn &view=kanban (đổi tại
//    chỗ, giữ bộ lọc, sửa URL bằng history.replaceState). Hàng lọc: ô Tìm (tên, mã CUS, PIC, Nhãn — không dấu), Mọi tình trạng, Mọi PIC,
//    Xuất Excel (hộp chọn cột như cũ).
//  - List 6 cột Khách hàng · Trạng thái · PIC · Nhãn · PRJ · Mã CUS; bấm dòng mở Client 360. ≤ 600px: thẻ khách thay bảng (không kéo ngang).
//  - Kanban: clients-status-tab.tsx. Đổi trạng thái giữ trạng thái tạm ở đây (thẻ sang cột mới ngay); lỗi → bỏ tạm (về cột cũ) + báo lỗi.
//  - Khối "Tổng quan danh mục" chỉ khi máy chủ gửi `finance` (CEO / Tài chính — canSeePortfolioMoney); tiền đủ chữ số, canh phải.
//  - Giữ như cũ: nút "＋ Tạo khách" ở đầu màn (trạng thái trống vẫn có nút Tạo); CEO V6.3 (canDelete) có ô chọn đầu dòng + thanh "Xoá n khách"
//    + nút ⋯ Xoá khách hàng (điện thoại: nút ⋯ trên thẻ).
// OGS-367: cờ createStudio.client bật (createStudio) → nút Tạo ở trạng thái trống mở drawer Create Studio (drawer nằm ở nút chính đầu màn —
// clients-nav.tsx, gọi qua CLIENTS_MAIN_ACTION_EVENT) thay vì sang trang /customers/new. Tắt cờ → link trang cũ như trước.
// OGS-368: canCreateProject (CEO / Finance + cờ createStudio.project) → nút "+ Tạo dự án" ở hàng lọc mở drawer Tạo dự án (ProjectCreateStudio,
// crumb «Client Studio / Tạo dự án») — dự án khách cấp PRJ theo báo giá CEO đã duyệt + email khách đồng ý.

export function ClientsListTab({
  spaceId,
  spaceKey,
  customerId = null,
  rows,
  view: initialView = "table",
  canCreate,
  createStudio = false,
  canExport,
  canDelete = false,
  canCreateProject = false,
  canDrag = false,
  finance = null,
}: {
  spaceId: string;
  spaceKey: string;
  /** Khách đang chọn ở ô Phạm vi (null = Tất cả) — giữ ?customer= khi đổi List / Kanban. */
  customerId?: string | null;
  /** Mọi khách trong phạm vi người xem + ô Phạm vi. */
  rows: readonly ClientListRow[];
  view?: ClientsListView;
  canCreate: boolean;
  /** OGS-367: cờ createStudio.client — nút Tạo mở drawer (drawer ở phần đầu màn). */
  createStudio?: boolean;
  canExport: boolean;
  /** OGS-322: CEO V6.3 — ô chọn + nút Xoá khách. */
  canDelete?: boolean;
  /** OGS-368: nút Tạo dự án (CEO / Finance, cờ createStudio.project). */
  canCreateProject?: boolean;
  /** Kéo thả / đổi trạng thái ở Kanban: CEO, Quản lý kinh doanh (can.dragKanban). */
  canDrag?: boolean;
  /** Tổng quan danh mục — chỉ CEO / Tài chính (máy chủ không gửi cho vai khác). */
  finance?: ClientFinance | null;
}) {
  const t = useTranslations("components.clients.list");
  const fmt = useFormat();
  const router = useRouter();
  const [view, setView] = useState<ClientsListView>(initialView);
  // URL đổi từ ngoài (link cũ ?tab=status, nút Lùi…) → theo URL; đổi bằng nút gạt thì URL đã khớp sẵn.
  const [urlView, setUrlView] = useState<ClientsListView>(initialView);
  if (urlView !== initialView) {
    setUrlView(initialView);
    setView(initialView);
  }
  const [filter, setFilter] = useState<ClientListV3Filter>(EMPTY_CLIENT_LIST_FILTER);
  const [overrides, setOverrides] = useState<ReadonlyMap<string, ClientStatusValue>>(() => new Map());
  const [saving, setSaving] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [deleting, setDeleting] = useState<ClientDeleteTarget | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [projectOpen, setProjectOpen] = useState(false);

  const all = useMemo(() => withStatusOverrides(rows, overrides), [rows, overrides]);
  const counts = useMemo(() => clientStatCounts(all), [all]);
  const shown = useMemo(() => filterListRows(all, filter), [all, filter]);
  const pics = useMemo(() => listPicOptions(rows), [rows]);
  const activeCard = activeStatCard(filter.status);
  const statusText = (s: ClientStatusValue) => t(`status.${s}`);

  const switchView = (next: ClientsListView) => {
    setView(next);
    const href = clientsTabHref(spaceId, "list", customerId, { view: next });
    if (`${window.location.pathname}${window.location.search}` !== href) window.history.replaceState(null, "", href);
  };
  const clearFilters = () => setFilter(EMPTY_CLIENT_LIST_FILTER);

  const setOverride = (id: string, status: ClientStatusValue | null) =>
    setOverrides((prev) => {
      const next = new Map(prev);
      if (status) next.set(id, status);
      else next.delete(id);
      return next;
    });
  const setSavingId = (id: string, on: boolean) =>
    setSaving((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  // Thẻ sang cột mới ngay; máy chủ từ chối (thiếu điều kiện Đang hoạt động, không có quyền…) → bỏ tạm = thẻ về cột cũ, báo đúng câu lỗi.
  const changeStatus: ChangeClientStatus = async (row, to, cancelReason) => {
    const before = overrides.get(row.id) ?? null;
    setOverride(row.id, to);
    setSavingId(row.id, true);
    try {
      await changeClientStatusFromScreen(spaceId, row.id, to, cancelReason ?? null);
      toast.success(t("kanban.daChuyen", { name: row.name, status: statusText(to) }));
      router.refresh();
      return true;
    } catch (err) {
      setOverride(row.id, before);
      toast.error(actionErrorMessage(err, t("kanban.khongLuuDuoc")));
      return false;
    } finally {
      setSavingId(row.id, false);
    }
  };

  // Chọn nhiều (CEO V6.3): chỉ trong các khách đang hiện; khách không còn trong danh sách tự rơi khỏi lựa chọn.
  const shownIds = shown.map((r) => r.id);
  const picked = rows.filter((r) => selected.has(r.id));
  const allShownPicked = shownIds.length > 0 && shownIds.every((id) => selected.has(id));
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const deleteMenu = (r: ClientListRow) => (
    <span className="inline-flex" onClick={(e) => e.stopPropagation()}>
      <OverflowMenu
        label={t("thaoTacVoi", { name: r.name })}
        triggerClassName="md:h-7 md:w-7 h-9 w-9"
        items={[
          {
            key: "delete",
            label: t("xoaKhachHang"),
            icon: <Trash2 size={15} />,
            danger: true,
            onSelect: () => setDeleting({ kind: "customer", id: r.id, name: r.name, code: r.code }),
          },
        ]}
      />
    </span>
  );

  const createButton = !canCreate ? null : createStudio ? (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={() => window.dispatchEvent(new CustomEvent<ClientsMainAction>(CLIENTS_MAIN_ACTION_EVENT, { detail: "createClient" }))}
      className={cn(OS_ACTION_CLASS, "h-9 px-3 text-[13px]")}
    >
      <Plus size={14} aria-hidden />
      {t("taoKhachHang")}
    </button>
  ) : (
    <Link href={clientsCreateHref(spaceId)} className={cn(OS_ACTION_CLASS, "h-9 px-3 text-[13px]")}>
      <Plus size={14} aria-hidden />
      {t("taoKhachHang")}
    </Link>
  );
  const chip = (s: ClientStatusValue) => <span className={cn("chip", s === "ACTIVE" && "activechip")}>{statusText(s)}</span>;
  const dash = <span className="meta">—</span>;

  const statusOptions = [{ value: "", label: t("moiTinhTrang") }, ...LIST_STATUS_OPTIONS.map((s) => ({ value: s, label: statusText(s) }))];
  const picOptions = [{ value: "", label: t("moiPic") }, ...pics.map((p) => ({ value: p.id, label: p.name }))];

  const body =
    rows.length === 0 ? (
      <ScreenEmpty title={t("chuaCoKhach")} hint={canCreate ? t("chuaCoKhachGoiYTao") : t("chuaCoKhachGoiY")} action={createButton} />
    ) : shown.length === 0 ? (
      <ScreenNoResults title={t("khongCoKhachPhuHop")} hint={t("khongKhopGoiY")} onClear={clearFilters} />
    ) : view === "kanban" ? (
      <ClientsKanban spaceId={spaceId} rows={shown} canDrag={canDrag} savingIds={saving} onChangeStatus={changeStatus} />
    ) : (
      <>
        <div className="tablewrap">
          <table aria-label={t("bangKhachHang")} data-clients-list-table>
            <thead>
              <tr>
                {canDelete && (
                  <th className="pick">
                    <input
                      type="checkbox"
                      className="h-4 w-4 cursor-pointer accent-[var(--os-accent)]"
                      checked={allShownPicked}
                      onChange={() => setSelected(allShownPicked ? new Set() : new Set(shownIds))}
                      aria-label={t("chonTatCaDangHien")}
                    />
                  </th>
                )}
                <th>{t("cot.khachHang")}</th>
                <th>{t("cot.trangThai")}</th>
                <th>{t("cot.pic")}</th>
                <th>{t("cot.nhan")}</th>
                <th className="num">{t("cot.prj")}</th>
                <th>{t("cot.maCus")}</th>
                {canDelete && (
                  <th className="act">
                    <span className="sr-only">{t("thaoTac")}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const href = clientRowHref(spaceId, r);
                return (
                  <tr key={r.id} data-client={r.code ?? r.id} onClick={() => router.push(href)}>
                    {canDelete && (
                      <td className="pick" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          className="h-4 w-4 cursor-pointer accent-[var(--os-accent)]"
                          checked={selected.has(r.id)}
                          onChange={() => toggle(r.id)}
                          aria-label={t("chonKhach", { name: r.name })}
                        />
                      </td>
                    )}
                    <td>
                      <div className="namecell">
                        <span className="initial" aria-hidden>
                          {clientInitial(r.name)}
                        </span>
                        <b>
                          <Link href={href} onClick={(e) => e.stopPropagation()} title={t("moClient360", { name: r.name })}>
                            {r.name}
                          </Link>
                        </b>
                      </div>
                    </td>
                    <td>{chip(r.status)}</td>
                    <td>{r.pic?.name ?? dash}</td>
                    <td>
                      {r.brandNames.length > 0 ? (
                        <span className="brands" title={r.brandNames.join(", ")}>
                          {r.brandNames.join(", ")}
                        </span>
                      ) : (
                        dash
                      )}
                    </td>
                    <td className="num">{fmt.number(r.runningProjectCount, 0)}</td>
                    <td className="meta">{r.code ?? "—"}</td>
                    {canDelete && <td className="act">{deleteMenu(r)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {/* Điện thoại: thẻ thay bảng (CSS ≤ 600px của mockup). */}
        <div className="mobilecards" data-clients-mobile-cards>
          {shown.map((r) => {
            const href = clientRowHref(spaceId, r);
            return (
              <div key={r.id} className="mobilecard" data-client={r.code ?? r.id} onClick={() => router.push(href)}>
                <span className="initial" aria-hidden>
                  {clientInitial(r.name)}
                </span>
                <div className="grow">
                  <b>
                    <Link href={href} onClick={(e) => e.stopPropagation()}>
                      {r.name}
                    </Link>
                  </b>
                  <div className="line">
                    {chip(r.status)}
                    {r.pic && <span className="meta">{r.pic.name}</span>}
                  </div>
                </div>
                <div className="end">
                  {r.code ?? "—"}
                  <br />
                  {t("soPrj", { n: r.runningProjectCount })}
                </div>
                {canDelete && deleteMenu(r)}
              </div>
            );
          })}
        </div>
      </>
    );

  return (
    <div className="cslist" data-clients-list>
      <KpiFitGroup className="grid stats" role="group" aria-label={t("theSo")} data-clients-stats>
        {CLIENT_STAT_CARDS.map((card) => (
          <button
            key={card.key}
            type="button"
            className={cn("stat", activeCard === card.key && "active")}
            aria-pressed={activeCard === card.key}
            data-stat={card.key}
            onClick={() => setFilter((f) => ({ ...f, status: card.status ?? "" }))}
          >
            <span>{t(`stats.${card.key}.label`)}</span>
            <strong data-kpi-fit="">{fmt.number(counts[card.key], 0)}</strong>
            <small>{t(`stats.${card.key}.hint`)}</small>
          </button>
        ))}
      </KpiFitGroup>

      <section className="panel" aria-labelledby="clients-list-title">
        <div className="panelhead">
          <div>
            <h2 id="clients-list-title">{t("danhMuc")}</h2>
            <p className="sub" data-clients-list-count>
              {t("danhMucSub", { x: shown.length, y: rows.length })}
            </p>
          </div>
          <div className="seg" role="group" aria-label={t("cheDoXem")}>
            {(["table", "kanban"] as const).map((v) => (
              <button key={v} type="button" className={cn(view === v && "on")} aria-pressed={view === v} onClick={() => switchView(v)}>
                {t(`view.${v}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="filters" data-clients-list-filters>
          <input
            type="search"
            className="search"
            value={filter.query}
            onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
            placeholder={t("timGoiY")}
            aria-label={t("tim")}
          />
          <div className="fsel">
            <CustomSelect
              value={filter.status}
              onChange={(v) => setFilter((f) => ({ ...f, status: parseListStatus(v) }))}
              options={statusOptions}
              aria-label={t("locTrangThai")}
            />
          </div>
          <div className="fsel">
            <CustomSelect
              value={filter.picId}
              onChange={(v) => setFilter((f) => ({ ...f, picId: pics.some((p) => p.id === v) ? v : "" }))}
              options={picOptions}
              aria-label={t("locPic")}
            />
          </div>
          {canExport && rows.length > 0 && (
            <button type="button" className="mini" onClick={() => setExportOpen(true)} aria-haspopup="dialog">
              {t("xuatExcel")}
            </button>
          )}
          {canCreateProject && (
            <button type="button" className="mini inline-flex items-center gap-1" onClick={() => setProjectOpen(true)} aria-haspopup="dialog">
              <Plus size={13} aria-hidden />
              {t("taoDuAn")}
            </button>
          )}
        </div>

        {canDelete && picked.length > 0 && (
          <div
            role="region"
            aria-label={t("thaoTacDaChon")}
            className="flex flex-wrap items-center gap-3 border-b border-os-line bg-os-page px-4 py-2"
            data-clients-bulk-bar
          >
            <span className="text-[13px] font-semibold text-os-ink">{t("daChon", { n: picked.length })}</span>
            <button type="button" onClick={() => setSelected(new Set())} className="text-[13px] font-medium text-os-accent hover:underline">
              {t("boChon")}
            </button>
            <div className="flex-1" />
            <button
              type="button"
              onClick={() => setBulkOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-[13px] font-semibold text-white hover:bg-red-700"
            >
              <Trash2 size={14} aria-hidden />
              {t("xoaDaChon", { n: picked.length })}
            </button>
          </div>
        )}

        {body}
      </section>

      {finance && (
        <section className="panel" aria-labelledby="clients-portfolio-title" data-clients-portfolio>
          <div className="panelhead">
            <div>
              <h2 id="clients-portfolio-title">{t("tongQuan")}</h2>
              <p className="sub">{t("tongQuanSub")}</p>
            </div>
          </div>
          {/* OGS-442: 3 ô tiền giữ số cột, số 1 dòng — số dài thì co chữ cả 3 ô (KpiFitGroup). */}
          <KpiFitGroup className="money grid">
            <div className="stat" data-money="contract">
              <span>{t("tien.giaTriHd")}</span>
              <strong data-kpi-fit="">{fmt.money(finance.contractValue)}</strong>
              <small>{t("tien.giaTriHdGoiY")}</small>
            </div>
            <div className="stat" data-money="received">
              <span>{t("tien.daThu")}</span>
              <strong data-kpi-fit="">{fmt.money(finance.received)}</strong>
              <small>
                {/* OGS-447: chưa có Giá trị HĐ → "—". */}
                <KeepTogether>{finance.percent === null ? t("tien.daThuGoiYTrong") : t("tien.daThuGoiY", { p: finance.percent })}</KeepTogether>
              </small>
            </div>
            <div className="stat" data-money="outstanding">
              <span>{t("tien.conPhaiThu")}</span>
              <strong data-kpi-fit="">{fmt.money(finance.outstanding)}</strong>
              <small>{t("tien.conPhaiThuGoiY")}</small>
            </div>
          </KpiFitGroup>
          {/* OGS-378 — cách A: tiền cọc / thu hộ không nằm trong Đã thu, hiện riêng bên dưới (đủ chữ số, canh phải). */}
          <dl className="heldmoney" data-clients-held-money>
            <div data-money="deposit">
              <dt>
                {t("tien.tienCoc")}
                <small>{t("tien.tienCocGoiY")}</small>
              </dt>
              <dd>{fmt.money(finance.depositReceived)}</dd>
            </div>
            <div data-money="collection">
              <dt>
                {t("tien.thuHo")}
                <small>{t("tien.thuHoGoiY")}</small>
              </dt>
              <dd>{fmt.money(finance.collectionReceived)}</dd>
            </div>
          </dl>
        </section>
      )}

      {canDelete && (
        <>
          <ClientDeleteFlow
            target={deleting}
            onClose={() => setDeleting(null)}
            onDeleted={(x) => {
              setDeleting(null);
              setSelected((prev) => {
                const next = new Set(prev);
                next.delete(x.id);
                return next;
              });
              router.refresh();
            }}
            onChanged={() => router.refresh()}
          />
          <BulkCustomerDeleteFlow
            open={bulkOpen}
            spaceId={spaceId}
            customers={picked.map((r) => ({ id: r.id, name: r.name, code: r.code }))}
            onClose={() => setBulkOpen(false)}
            onDone={(result) => {
              setSelected(new Set(result.skipped.map((x) => x.id)));
              router.refresh();
            }}
          />
        </>
      )}

      {exportOpen && <ClientsExportDialog spaceId={spaceId} spaceKey={spaceKey} rows={rows} query={filter.query} onClose={() => setExportOpen(false)} />}
      {canCreateProject && <ProjectCreateStudioClients spaceId={spaceId} open={projectOpen} onClose={() => setProjectOpen(false)} />}
    </div>
  );
}

/** Drawer Tạo dự án mở từ Client Studio (crumb theo trang mở). */
function ProjectCreateStudioClients({ spaceId, open, onClose }: { spaceId: string; open: boolean; onClose: () => void }) {
  const t = useTranslations("components.createStudio.project");
  return <ProjectCreateStudio spaceId={spaceId} open={open} onClose={onClose} crumb={t("crumbClientStudio")} />;
}
