import type { HistoryStatus } from "../types";

export const STATUS_META: Record<HistoryStatus, { label: string; badge: string; icon: string }> = {
  CREATED: { label: "Ожидает курьера", badge: "bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle", icon: "bi-clock" },
  ASSIGNED: { label: "Принят курьером", badge: "bg-info-subtle text-info-emphasis border border-info-subtle", icon: "bi-person-check" },
  REASSIGNED: { label: "Смена курьера", badge: "bg-warning-subtle text-warning-emphasis border border-warning-subtle", icon: "bi-arrow-left-right" },
  IN_TRANSIT: { label: "В пути", badge: "bg-primary-subtle text-primary-emphasis border border-primary-subtle", icon: "bi-truck" },
  DELIVERED: { label: "Доставлен", badge: "bg-success-subtle text-success-emphasis border border-success-subtle", icon: "bi-check-circle-fill" },
  CANCELLED: { label: "Отменён", badge: "bg-danger-subtle text-danger-emphasis border border-danger-subtle", icon: "bi-x-circle" },
};

export function escapeHtml(raw: unknown): string {
  const s = String(raw ?? "");
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatMoney(val: string | number): string {
  const num = typeof val === "string" ? parseFloat(val) : val;
  if (Number.isNaN(num)) return "0,00 ₽";
  return `${num.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function statusBadgeHtml(status: HistoryStatus): string {
  const meta = STATUS_META[status] || { label: status, badge: "bg-secondary text-white", icon: "bi-tag" };
  return `<span class="badge rounded-pill ${meta.badge} px-2 py-1"><i class="bi ${meta.icon} me-1"></i>${escapeHtml(meta.label)}</span>`;
}
