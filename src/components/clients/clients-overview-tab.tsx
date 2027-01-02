"use client";

import "./client-360.css";
import Link from "next/link";
import { useCallback, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Money } from "@/components/clients/clients-ui";
import { useClientsMainAction } from "@/components/clients/clients-nav";
import { AddContactDialog, ClientContactsPanel, ClientLegalPanel, EditInfoDialog } from "@/components/clients/clients-info-tab";
import { brandCreateHref, brandPagePath, clientsTabHref } from "@/lib/crm/clients-screen-model";
import { workItemHref } from "@/lib/search/global-search-model";
import { LINK_ICON, clientStageOf, ddmm, initialOf, percentOf, type Client360Data, type FocusTask } from "@/lib/crm/client-360-model";
import { ClientStatusStrip } from "@/components/clients/client-status-strip";
import type { ClientFinance } from "@/lib/crm/clients-overview-model";
import type { ClientInfo } from "@/lib/crm/clients-info-model";
import type { ClientStatusValue } from "@/lib/crm/client-status-model";
import { KpiFitGroup } from "@/components/os/kpi-fit-group";
import { KeepTogether } from "@/components/os/keep-together";
import { cn } from "@/lib/utils";

// OGS-358 — tab Client 360 (Client Studio V3 · US2) dựng đúng mockup Tab 2 Anna gửi 28/12 (HTML + CSS Thiên An dán ở OGS-358, CSS:
// client-360.css khoá trong khung `.c360`). Thay khối Tổng quan cũ (OGS-247 / OGS-287 — bảng Nhãn hàng / Dự án, 4 thẻ số).
//  - Phần đầu (.c360hero): chữ cái đầu, CLIENT 360, tên, mã CUS · PIC, chip trạng thái, nút Sửa (CEO / Quản lý kinh doanh — form Sửa thông tin
//    giữ nguyên); 4 ô số; dải 5 ô trạng thái khách (OGS-394 — client-status-strip.tsx: bấm ô để đổi theo luật, có hộp xác nhận; huy hiệu cạnh
//    tên dùng cùng nhãn với ô đang sáng, khách Đã hủy hiện "Đã hủy").
//  - Tài chính khách hàng: chỉ khi máy chủ gửi `finance` (OGS-398: vai thật CEO / Tài chính — canSeeClientFinance) — người khác không có số tiền nào trong dữ liệu trang.
//  - Cột trái: Tiến độ công việc (bấm dòng trạng thái → tab Công việc lọc sẵn trạng thái đó), Việc cần chú ý (bấm → mở đúng bản ghi việc),
//    Working link đang dùng (bấm → mở link). Cột phải: Nhãn hàng & dự án, Đầu mối, Thông tin & pháp lý.
//  - Nút chính đầu màn "＋ Đầu mối" và nút "＋ Thêm" của khối Đầu mối cùng mở form Thêm đầu mối (máy chủ kiểm quyền lại).
// Xoá khách / xoá nhãn (CEO V6.3) vẫn ở tab Danh sách và trang Nhãn hàng.

const NOOP = () => {};

/** Lớp chip trạng thái khách (mockup: Đang hoạt động .activechip). */
const CLIENT_CHIP: Partial<Record<ClientStatusValue, string>> = { ACTIVE: "activechip", NEGOTIATING: "neg", PAUSED: "paused" };
/** Lớp chip trạng thái việc (mockup: Đang chờ .paused, Đang làm .activechip, Chờ duyệt .neg). */
const TASK_CHIP: Readonly<Record<string, string>> = { BLOCKED: "paused", IN_PROGRESS: "activechip", IN_REVIEW: "neg" };

export function Client360Tab({
  spaceId,
  data,
  info,
  canEdit,
  canAddContact,
  canCreateBrand,
  people,
  focus = false,
}: {
  spaceId: string;
  data: Client360Data;
  /** Thông tin & pháp lý + đầu mối (form Sửa / Thêm đầu mối dùng lại). */
  info: ClientInfo;
  /** Nút Sửa: CEO, Quản lý kinh doanh (máy chủ kiểm lại — assertCanManage). */
  canEdit: boolean;
  /** Nút "＋ Thêm" đầu mối. */
  canAddContact: boolean;
  /** Nút "＋ Tạo nhãn" (canCreateClient). */
  canCreateBrand: boolean;
  /** Người chọn được ở ô PIC (form Sửa) — chỉ gửi khi canEdit. */
  people: readonly { id: string; name: string }[];
  /** ?section=info: mở sẵn + cuộn tới Thông tin & pháp lý. */
  focus?: boolean;
}) {
  const t = useTranslations("components.clients.c360");
  const tStatus = useTranslations("common.clientStatus");
  const [dialog, setDialog] = useState<"contact" | "edit" | null>(null);
  const openContact = useCallback(() => setDialog("contact"), []);
  useClientsMainAction("addContact", canAddContact ? openContact : NOOP);
  const { client: loaded, facts, finance, progress, links } = data;
  // Trạng thái vừa đổi trên dải → huy hiệu đổi ngay (chờ máy chủ gửi lại); máy chủ gửi trạng thái khác → theo máy chủ.
  const [saved, setSaved] = useState<{ id: string; base: ClientStatusValue; status: ClientStatusValue } | null>(null);
  const status = saved && saved.id === loaded.id && saved.base === loaded.status ? saved.status : loaded.status;
  const client = { ...loaded, status };
  const workHref = clientsTabHref(spaceId, "work", client.id);
  const stage = clientStageOf(client.status);
  const meta = [client.code, client.picName ? t("pic", { name: client.picName }) : t("chuaCoPic")].filter(Boolean).join(" · ");

  return (
    <div className="c360" data-client-360>
      <section className="panel c360hero" aria-label={t("phanDau")}>
        <div className="clienthero">
          <span className="initial" aria-hidden>
            {initialOf(client.name)}
          </span>
          <div className="grow">
            <span className="eyebrow">{t("eyebrow")}</span>
            <h2>{client.name}</h2>
            <div className="meta">{meta}</div>
          </div>
          <span className={cn("chip", CLIENT_CHIP[client.status])} data-client-status-badge={client.status}>
            {client.status === "CANCELLED" ? tStatus(client.status) : t(`stage.${stage}`)}
          </span>
          {canEdit && (
            <button type="button" className="mini" onClick={() => setDialog("edit")}>
              {t("sua")}
            </button>
          )}
        </div>
        <dl className="c360facts">
          <Fact label={t("fact.nhanHang")} value={facts.brandNames ?? "—"} />
          <Fact label={t("fact.duAn")} value={facts.projects} />
          <Fact label={t("fact.hopDongDaKy")} value={facts.signedContracts} />
          <Fact label={t("fact.workingLink")} value={facts.activeLinks} />
        </dl>
        <ClientStatusStrip
          spaceId={spaceId}
          client={client}
          rule={data.statusRule}
          onSaved={(next) => setSaved({ id: loaded.id, base: loaded.status, status: next })}
        />
      </section>

      {finance && <FinancePanel finance={finance} />}

      <div className="two grid c360cols">
        <div>
          <section className="panel" aria-labelledby="c360-progress">
            <div className="panelhead">
              <div>
                <h2 id="c360-progress">{t("tienDo")}</h2>
                <p className="sub">{t("tienDoSub")}</p>
              </div>
              <Link href={workHref} className="mini jump">
                {t("xemTatCa")}
              </Link>
            </div>
            <div className="sectionbody">
              <div className="progresssummary">
                <strong>{t("phanTram", { n: progress.percent })}</strong>
                <div>
                  <b>{t("hoanThanh", { done: progress.done, total: progress.total })}</b>
                  <Bar percent={progress.percent} label={t("hoanThanh", { done: progress.done, total: progress.total })} />
                </div>
              </div>
              <div className="mini-metrics">
                <div>
                  <b>{progress.open}</b>
                  <span>{t("viecMo")}</span>
                </div>
                <div>
                  <b>{progress.pending}</b>
                  <span>{t("choXuLy")}</span>
                </div>
                <div>
                  <b>{progress.overdue}</b>
                  <span>{t("quaHan")}</span>
                </div>
              </div>
              {progress.total === 0 ? (
                <p data-screen-state="empty" className="empty">
                  {t("chuaCoViec")}
                </p>
              ) : (
                progress.lines.map((l) => (
                  <Link
                    key={l.status}
                    href={clientsTabHref(spaceId, "work", client.id, { status: l.status })}
                    className="statusline"
                    data-jump-status={l.status}
                    aria-label={t("moTrangThai", { status: t(`status.${l.status}`), n: l.count })}
                  >
                    <span>{t(`status.${l.status}`)}</span>
                    <span className="bar" aria-hidden>
                      <i style={{ width: `${percentOf(l.count, progress.total)}%` }} />
                    </span>
                    <b>{l.count}</b>
                  </Link>
                ))
              )}
              {data.workTruncated && <p className="meta">{t("quaNhieuViec")}</p>}
            </div>
          </section>

          <section className="panel" aria-labelledby="c360-focus">
            <div className="panelhead">
              <div>
                <h2 id="c360-focus">{t("canChuY")}</h2>
                <p className="sub">{t("canChuYSub")}</p>
              </div>
              <Link href={workHref} className="mini jump">
                {t("moCongViec")}
              </Link>
            </div>
            {data.focus.length === 0 ? (
              <p data-screen-state="empty" className="empty">
                {t("khongCoViecCanChuY")}
              </p>
            ) : (
              data.focus.map((f) => <FocusRow key={f.id} task={f} />)
            )}
          </section>

          <section className="panel" aria-labelledby="c360-links">
            <div className="panelhead">
              <div>
                <h2 id="c360-links">{t("workingLinkDangDung")}</h2>
                <p className="sub">{t("demLink", { active: links.active, closed: links.closed })}</p>
              </div>
              <Link href={clientsTabHref(spaceId, "links", client.id)} className="mini jump">
                {t("tatCaLink")}
              </Link>
            </div>
            {links.top.length === 0 ? (
              <p data-screen-state="empty" className="empty">
                {t("chuaCoLink")}
              </p>
            ) : (
              links.top.map((l) => (
                <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" className="focusrow">
                  <span className="initial" aria-hidden>
                    {LINK_ICON}
                  </span>
                  <div className="grow">
                    <b>{l.name}</b>
                    {l.meta && <span className="meta">{l.meta}</span>}
                  </div>
                  <span className="chip activechip">{t("active")}</span>
                </a>
              ))
            )}
          </section>
        </div>

        <div>
          <section className="panel" aria-labelledby="c360-brands">
            <div className="panelhead">
              <h2 id="c360-brands">{t("nhanHangDuAn")}</h2>
              {canCreateBrand && (
                <Link href={brandCreateHref(spaceId, client.id)} className="mini">
                  {t("taoNhan")}
                </Link>
              )}
            </div>
            {data.brands.length === 0 ? (
              <p data-screen-state="empty" className="empty">
                {t("chuaCoNhan")}
              </p>
            ) : (
              <div className="sectionbody c360brands">
                {data.brands.map((b) => (
                  <Link key={b.id} href={brandPagePath(spaceId, client.id, b.id)} className="namecell">
                    <span className="initial" aria-hidden>
                      {initialOf(b.name)}
                    </span>
                    <div>
                      <b>{b.name}</b>
                      <span className="meta">{t(b.signed ? "nhanMetaKy" : "nhanMetaChuaKy", { n: b.projectCount })}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
          <ClientContactsPanel info={info} onAdd={canAddContact ? openContact : null} />
          <ClientLegalPanel info={info} focus={focus} />
        </div>
      </div>

      {dialog === "contact" && (
        <AddContactDialog spaceId={spaceId} customerId={info.id} hasPrimary={info.contacts.some((c) => c.isPrimary)} onClose={() => setDialog(null)} />
      )}
      {dialog === "edit" && <EditInfoDialog spaceId={spaceId} info={info} people={people} onClose={() => setDialog(null)} />}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt>
        <span>{label}</span>
      </dt>
      <dd>
        <b>{value}</b>
      </dd>
    </div>
  );
}

/** Thanh % (0–100; thu thừa vẫn đầy thanh). */
function Bar({ percent, label }: { percent: number; label: string }) {
  const width = Math.max(0, Math.min(100, percent));
  return (
    <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={width} aria-label={label}>
      <i style={{ width: `${width}%` }} />
    </div>
  );
}

function FinancePanel({ finance }: { finance: ClientFinance }) {
  const t = useTranslations("components.clients.c360");
  // OGS-447: chưa có Giá trị HĐ → % = null, hiện "—" (không chia cho 0).
  const pct = finance.percent;
  const ofContract = pct === null ? t("phanTramGiaTriHdTrong") : t("phanTramGiaTriHd", { n: pct });
  const collected = pct === null ? t("phanTramDaThuTrong") : t("phanTramDaThu", { n: pct });
  return (
    <section className="panel" aria-labelledby="c360-finance" data-c360-finance>
      <div className="panelhead">
        <div>
          <h2 id="c360-finance">{t("taiChinh")}</h2>
          <p className="sub">{t("taiChinhSub")}</p>
        </div>
      </div>
      {/* OGS-442: 3 ô tiền giữ số cột, số 1 dòng — số dài thì co chữ cả 3 ô (KpiFitGroup). */}
      <KpiFitGroup className="money grid">
        <div className="stat">
          <span>{t("giaTriHd")}</span>
          <strong data-kpi-fit="">
            <Money value={finance.contractValue} />
          </strong>
          <small>{t("tuHopDong")}</small>
        </div>
        <div className="stat">
          <span>{t("daThu")}</span>
          <strong data-kpi-fit="">
            <Money value={finance.received} />
          </strong>
          <small>
            <KeepTogether>{ofContract}</KeepTogether>
          </small>
        </div>
        <div className="stat">
          <span>{t("conPhaiThu")}</span>
          <strong data-kpi-fit="">
            <Money value={finance.outstanding} />
          </strong>
          <small>{t("conPhaiThuGoiY")}</small>
        </div>
      </KpiFitGroup>
      <div className="sectionbody financeprogress">
        <span>{collected}</span>
        <Bar percent={pct ?? 0} label={collected} />
      </div>
      {/* OGS-378 — cách A: tiền cọc / thu hộ không nằm trong Đã thu, hiện riêng bên dưới (đủ chữ số, canh phải). */}
      <dl className="sectionbody heldmoney" data-c360-held-money>
        <div data-money="deposit">
          <dt>
            {t("tienCoc")}
            <small>{t("tienCocGoiY")}</small>
          </dt>
          <dd>
            <Money value={finance.depositReceived} />
          </dd>
        </div>
        <div data-money="collection">
          <dt>
            {t("thuHo")}
            <small>{t("thuHoGoiY")}</small>
          </dt>
          <dd>
            <Money value={finance.collectionReceived} />
          </dd>
        </div>
      </dl>
    </section>
  );
}

function FocusRow({ task }: { task: FocusTask }) {
  const t = useTranslations("components.clients.c360");
  const sub = [task.picName, task.code].filter(Boolean).join(" · ");
  const statusLabel = t.has(`status.${task.status}`) ? t(`status.${task.status}`) : task.status;
  return (
    <Link href={workItemHref(task.spaceId, task.id)} className="focusrow" data-focus-task={task.id}>
      <div className="grow">
        <b>{task.title}</b>
        {sub && <span className="meta">{sub}</span>}
      </div>
      <div className="focus-right">
        <span className={cn("chip", (task.priority === "P0" || task.priority === "P1") && "P1")}>{task.priority}</span>
        <span className={cn("chip", TASK_CHIP[task.status])}>{statusLabel}</span>
        {task.due && <span className={cn("meta", task.overdue && "late")}>{ddmm(task.due)}</span>}
      </div>
    </Link>
  );
}
