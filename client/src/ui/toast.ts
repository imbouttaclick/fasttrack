import { Toast } from "bootstrap";
import { escapeHtml } from "./format";

export type ToastKind = "success" | "danger" | "warning" | "info";

export function showToast(message: string, kind: ToastKind = "info"): void {
  const container = document.getElementById("toast-container");
  if (!container) return;

  const iconMap: Record<ToastKind, string> = {
    success: "bi-check-circle-fill text-success",
    danger: "bi-exclamation-octagon-fill text-danger",
    warning: "bi-exclamation-triangle-fill text-warning",
    info: "bi-info-circle-fill text-primary",
  };

  const el = document.createElement("div");
  el.className = "toast align-items-center bg-white border shadow-sm mb-2";
  el.setAttribute("role", "alert");
  el.setAttribute("aria-live", "assertive");
  el.setAttribute("aria-atomic", "true");
  el.innerHTML = `
    <div class="d-flex">
      <div class="toast-body d-flex align-items-center gap-2">
        <i class="bi ${iconMap[kind]} fs-5"></i>
        <span>${escapeHtml(message)}</span>
      </div>
      <button type="button" class="btn-close me-2 m-auto" data-bs-dismiss="toast" aria-label="Закрыть"></button>
    </div>
  `;
  container.appendChild(el);
  const instance = new Toast(el, { delay: 3800 });
  el.addEventListener("hidden.bs.toast", () => el.remove());
  instance.show();
}
