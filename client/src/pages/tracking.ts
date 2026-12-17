import QRCode from "qrcode";
import { api } from "../api";
import { DeliveryMap } from "../components/map";
import type { OrderStatus, TrackingData } from "../types";
import { escapeHtml, formatDateTime, formatMoney, statusBadgeHtml } from "../ui/format";

const STEPS: { key: OrderStatus; title: string }[] = [
  { key: "CREATED", title: "1. Создан" },
  { key: "ASSIGNED", title: "2. Принят курьером" },
  { key: "IN_TRANSIT", title: "3. В пути" },
  { key: "DELIVERED", title: "4. Доставлен" },
];

export async function renderTracking(
  root: HTMLElement,
  navigate: (hash: string) => void
): Promise<() => void> {
  const query = window.location.hash.split("?")[1] || "";
  const initialTrack = new URLSearchParams(query).get("track") || "FT-20261215-DEMO01";
  let map: DeliveryMap | null = null;

  root.innerHTML = `
    <div class="ft-card p-4 mb-4">
      <h2 class="fw-bold mb-2">Отслеживание отправления</h2>
      <p class="text-secondary small mb-3">Введите трек-номер отправления, чтобы узнать текущий статус и увидеть маршрут на карте.</p>
      <form id="track-search-form" class="row g-2 align-items-center mb-3">
        <div class="col-sm-8 col-md-6">
          <input type="text" id="track-input" class="form-control form-control-lg" value="${escapeHtml(initialTrack)}" placeholder="Введите трек-номер FT-..." required>
        </div>
        <div class="col-sm-4 col-md-3">
          <button type="submit" class="btn btn-primary btn-lg w-100 fw-semibold">
            <i class="bi bi-search me-1"></i>Отследить
          </button>
        </div>
      </form>
      <div class="d-flex flex-wrap gap-2 small">
        <span class="text-secondary align-self-center">Демо-треки:</span>
        <button type="button" class="btn btn-sm btn-outline-secondary demo-track-chip" data-track="FT-20261215-DEMO01">DEMO01 (Доставлен)</button>
        <button type="button" class="btn btn-sm btn-outline-secondary demo-track-chip" data-track="FT-20261215-DEMO02">DEMO02 (В пути + курьер на карте)</button>
        <button type="button" class="btn btn-sm btn-outline-secondary demo-track-chip" data-track="FT-20261215-DEMO03">DEMO03 (Создан)</button>
      </div>
    </div>
    <div id="track-result"></div>
  `;

  const loadTrack = async (track: string) => {
    const resBox = document.getElementById("track-result");
    if (!resBox) return;
    if (map) {
      map.destroy();
      map = null;
    }
    resBox.innerHTML = `<div class="ft-card p-4 text-center text-secondary">Поиск отправления ${escapeHtml(track)}...</div>`;

    try {
      const data: TrackingData = await api.trackOrder(track);
      const orderIdx = STEPS.findIndex((s) => s.key === data.status);
      const stepperHtml = STEPS.map((st, idx) => {
        let cls = "";
        if (data.status === "CANCELLED") {
          cls = idx === 0 ? "cancelled" : "";
        } else if (idx < orderIdx || (data.status === "DELIVERED" && idx === 3)) {
          cls = "done";
        } else if (idx === orderIdx) {
          cls = "current";
        }
        return `<div class="ft-step ${cls}">${st.title}</div>`;
      }).join("");

      resBox.innerHTML = `
        <div class="ft-card p-4 mb-4">
          <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
            <div>
              <span class="ft-track-code fs-6 me-2">${escapeHtml(data.track_number)}</span>
              ${statusBadgeHtml(data.status)}
            </div>
            <button type="button" class="btn btn-outline-dark btn-sm no-print" id="print-waybill-btn">
              <i class="bi bi-qr-code me-1"></i>Накладная и QR-код
            </button>
          </div>

          <div class="ft-stepper mb-4">${stepperHtml}</div>

          <div class="row g-4">
            <div class="col-lg-6">
              <div class="bg-light rounded-3 p-3 border mb-3 small">
                <div class="mb-2"><strong>Откуда:</strong> ${escapeHtml(data.pickup_address)}</div>
                <div class="mb-2"><strong>Куда:</strong> ${escapeHtml(data.delivery_address)}</div>
                <div class="mb-2"><strong>Тариф:</strong> ${escapeHtml(data.tariff_name)} • <strong>Вес:</strong> ${escapeHtml(data.weight_kg)} кг • <strong>Дистанция:</strong> ${escapeHtml(data.distance_km)} км</div>
                <div class="mb-2"><strong>Стоимость:</strong> <span class="text-primary fw-bold">${formatMoney(data.total_cost)}</span> • <strong>ETA:</strong> ~${data.eta_minutes} мин</div>
                ${data.parcel_description ? `<div class="mb-2"><strong>Груз:</strong> ${escapeHtml(data.parcel_description)}</div>` : ""}
                ${data.courier_name ? `<div><strong>Курьер:</strong> ${escapeHtml(data.courier_name)}${data.courier_vehicle ? ` (${escapeHtml(data.courier_vehicle)})` : ""}</div>` : ""}
              </div>

              <h6 class="fw-bold mb-3">История статусов</h6>
              <div>
                ${data.history
                  .map(
                    (h) => `
                  <div class="ft-timeline-item">
                    <span class="ft-timeline-dot"></span>
                    <div class="d-flex justify-content-between align-items-center flex-wrap gap-1">
                      ${statusBadgeHtml(h.status)}
                      <span class="small text-secondary">${formatDateTime(h.created_at)}</span>
                    </div>
                    <div class="small mt-1">${escapeHtml(h.comment)}</div>
                  </div>`
                  )
                  .join("")}
              </div>

              ${
                data.delivery_photo
                  ? `<div class="mt-3 pt-3 border-top">
                      <h6 class="fw-bold mb-2"><i class="bi bi-camera-fill text-success me-1"></i>Фото-подтверждение вручения</h6>
                      <img src="${escapeHtml(data.delivery_photo)}" alt="Фото вручения" class="ft-photo-thumb img-fluid">
                    </div>`
                  : ""
              }
            </div>

            <div class="col-lg-6">
              <div id="tracking-map" class="ft-map-box"></div>
              <div class="small text-secondary mt-2">
                <span class="badge text-bg-primary me-1">А</span> Забор груза
                <span class="badge text-bg-success mx-1">Б</span> Доставка
                ${data.courier_coords ? `<span class="badge text-bg-warning mx-1">Курьер</span> Текущая геопозиция` : ""}
              </div>
            </div>
          </div>
        </div>
      `;

      map = new DeliveryMap({ containerId: "tracking-map" });
      map.renderRoute({
        pickup: data.pickup_coords,
        pickupLabel: escapeHtml(data.pickup_address),
        delivery: data.delivery_coords,
        deliveryLabel: escapeHtml(data.delivery_address),
        geometry: data.route_geometry,
        courier: data.courier_coords,
        courierLabel: data.courier_vehicle ? escapeHtml(data.courier_vehicle) : "Курьер в пути",
      });

      document.getElementById("print-waybill-btn")?.addEventListener("click", async () => {
        const trackUrl = `${window.location.origin}/#/tracking?track=${encodeURIComponent(data.track_number)}`;
        const qrDataUrl = await QRCode.toDataURL(trackUrl, { width: 160, margin: 1 });
        const modalHost = document.getElementById("modal-container")!;
        modalHost.innerHTML = `
          <div class="modal fade show d-block" style="background: rgba(15,23,42,0.55);" tabindex="-1">
            <div class="modal-dialog modal-dialog-centered">
              <div class="modal-content">
                <div class="modal-header">
                  <h5 class="modal-title fw-bold">Транспортная накладная FastTrack</h5>
                  <button type="button" class="btn-close no-print" id="close-waybill"></button>
                </div>
                <div class="modal-body">
                  <div class="d-flex justify-content-between align-items-center mb-3">
                    <div>
                      <div class="small text-secondary">Трек-номер</div>
                      <div class="fs-5 fw-bold">${escapeHtml(data.track_number)}</div>
                      <div class="small text-secondary">${formatDateTime(data.created_at)}</div>
                    </div>
                    <img src="${qrDataUrl}" alt="QR трекинга" width="120" height="120" class="border rounded p-1">
                  </div>
                  <div class="small border-top pt-2">
                    <p class="mb-1"><strong>Откуда:</strong> ${escapeHtml(data.pickup_address)}</p>
                    <p class="mb-1"><strong>Куда:</strong> ${escapeHtml(data.delivery_address)}</p>
                    <p class="mb-1"><strong>Тариф / Вес:</strong> ${escapeHtml(data.tariff_name)} / ${escapeHtml(data.weight_kg)} кг</p>
                    <p class="mb-0"><strong>Стоимость:</strong> ${formatMoney(data.total_cost)}</p>
                  </div>
                </div>
                <div class="modal-footer no-print">
                  <button type="button" class="btn btn-outline-secondary" id="close-waybill-2">Закрыть</button>
                  <button type="button" class="btn btn-primary" onclick="window.print()"><i class="bi bi-printer me-1"></i>Печать</button>
                </div>
              </div>
            </div>
          </div>`;
        const close = () => { modalHost.innerHTML = ""; };
        document.getElementById("close-waybill")?.addEventListener("click", close);
        document.getElementById("close-waybill-2")?.addEventListener("click", close);
      });
    } catch (err) {
      resBox.innerHTML = `<div class="alert alert-danger">${escapeHtml(err instanceof Error ? err.message : "Отправление не найдено")}</div>`;
    }
  };

  document.getElementById("track-search-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = (document.getElementById("track-input") as HTMLInputElement).value.trim();
    if (val) {
      navigate(`#/tracking?track=${encodeURIComponent(val)}`);
    }
  });

  root.querySelectorAll<HTMLButtonElement>(".demo-track-chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tr = btn.dataset.track || "";
      (document.getElementById("track-input") as HTMLInputElement).value = tr;
      void loadTrack(tr);
    });
  });

  await loadTrack(initialTrack);

  return () => {
    if (map) map.destroy();
  };
}
