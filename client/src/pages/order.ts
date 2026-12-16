import { api, authStore } from "../api";
import { DeliveryMap } from "../components/map";
import type { AddressSuggestion, RouteCalculation, Tariff } from "../types";
import { escapeHtml, formatMoney } from "../ui/format";
import { showToast } from "../ui/toast";

function makeIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `ft_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

export async function renderOrder(
  root: HTMLElement,
  navigate: (hash: string) => void
): Promise<() => void> {
  const user = authStore.getUser();
  const hashQuery = window.location.hash.split("?")[1] || "";
  const preselectedTariff = Number(new URLSearchParams(hashQuery).get("tariff") || "0");

  let tariffs: Tariff[] = [];
  try {
    tariffs = (await api.getTariffs()).tariffs;
  } catch {
    tariffs = [];
  }

  let selectedTariffId = preselectedTariff || tariffs.find((t) => t.name === "Стандарт")?.id || tariffs[0]?.id || 0;
  let pickupCoords: [number, number] | null = [58.6036, 49.6642];
  let deliveryCoords: [number, number] | null = [58.592, 49.641];
  let pickMode: "pickup" | "delivery" | null = null;
  let idempotencyKey = makeIdempotencyKey();
  let lastCalc: RouteCalculation | null = null;

  root.innerHTML = `
    <div class="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
      <div>
        <h2 class="fw-bold mb-1">Оформление заказа и расчёт стоимости</h2>
        <p class="text-secondary small mb-0">Укажите адреса или кликните точки на карте OpenStreetMap для прокладки маршрута.</p>
      </div>
      ${user ? "" : `<span class="badge text-bg-light border text-secondary px-3 py-2">Гостевой режим (можно привязать к ЛК позже)</span>`}
    </div>

    <div class="row g-4">
      <div class="col-lg-7">
        <form id="order-form" class="ft-card p-4">
          <div class="mb-3 ft-suggest-wrap">
            <div class="d-flex justify-content-between align-items-center mb-1">
              <label for="pickup_address" class="form-label fw-semibold mb-0">Адрес отправления (Точка А) *</label>
              <button type="button" class="btn btn-link btn-sm p-0 text-decoration-none" id="pick-a-btn">
                <i class="bi bi-geo-alt"></i> Указать на карте
              </button>
            </div>
            <input type="text" id="pickup_address" class="form-control" value="г. Киров, ул. Московская, д. 36 (ВятГУ)" autocomplete="off" required>
            <div id="pickup-suggest" class="ft-suggest-list d-none"></div>
          </div>

          <div class="mb-3 ft-suggest-wrap">
            <div class="d-flex justify-content-between align-items-center mb-1">
              <label for="delivery_address" class="form-label fw-semibold mb-0">Адрес доставки (Точка Б) *</label>
              <button type="button" class="btn btn-link btn-sm p-0 text-decoration-none" id="pick-b-btn">
                <i class="bi bi-geo-alt"></i> Указать на карте
              </button>
            </div>
            <input type="text" id="delivery_address" class="form-control" value="г. Киров, ул. Воровского, д. 71 (ЦУМ)" autocomplete="off" required>
            <div id="delivery-suggest" class="ft-suggest-list d-none"></div>
          </div>

          <div class="row g-3 mb-3">
            <div class="col-sm-4">
              <label for="weight_kg" class="form-label fw-semibold">Вес груза (кг) *</label>
              <input type="number" id="weight_kg" class="form-control" step="0.1" min="0.1" max="500" value="1.5" required>
            </div>
            <div class="col-sm-8">
              <label for="parcel_description" class="form-label fw-semibold">Описание отправления</label>
              <input type="text" id="parcel_description" class="form-control" placeholder="Документы А4, коробка, электроника..." maxlength="250">
            </div>
          </div>

          <div class="mb-3">
            <label class="form-label fw-semibold">Тариф доставки</label>
            <div class="row g-2" id="tariff-cards"></div>
          </div>

          <div class="row g-3 mb-3">
            <div class="col-md-6">
              <label for="sender_contact" class="form-label fw-semibold">Контакт отправителя *</label>
              <input type="text" id="sender_contact" class="form-control" value="${escapeHtml(user ? `${user.full_name}${user.phone ? `, ${user.phone}` : ""}` : "")}" placeholder="ФИО и телефон" required>
            </div>
            <div class="col-md-6">
              <label for="recipient_contact" class="form-label fw-semibold">Контакт получателя *</label>
              <input type="text" id="recipient_contact" class="form-control" placeholder="ФИО и телефон" required>
            </div>
          </div>

          <div class="row g-3 mb-3 align-items-end">
            <div class="col-md-6">
              <label for="desired_delivery_at" class="form-label fw-semibold">Желаемое время доставки</label>
              <input type="datetime-local" id="desired_delivery_at" class="form-control">
            </div>
            <div class="col-md-6">
              <label for="payment_method" class="form-label fw-semibold">Способ оплаты</label>
              <select id="payment_method" class="form-select">
                <option value="card">Онлайн-оплата картой (ЮKassa демо)</option>
                <option value="sbp">Система быстрых платежей (СБП демо)</option>
                <option value="later">Оплатить позже в личном кабинете</option>
              </select>
            </div>
          </div>

          <div class="form-check mb-3">
            <input class="form-check-input" type="checkbox" id="pdn_consent" checked required>
            <label class="form-check-label small text-secondary" for="pdn_consent">
              Согласен(а) на обработку персональных данных согласно <a href="#/privacy" target="_blank">Политике 152-ФЗ</a>.
            </label>
          </div>

          <div id="order-error" class="alert alert-danger d-none mb-3"></div>

          <div class="d-flex flex-wrap gap-2">
            <button type="button" id="btn-calc" class="btn btn-outline-primary">
              <i class="bi bi-calculator me-1"></i>Пересчитать маршрут и цену
            </button>
            <button type="submit" id="btn-submit" class="btn btn-primary fw-semibold px-4 flex-grow-1">
              <i class="bi bi-check2-circle me-1"></i>Подтвердить и создать заказ
            </button>
          </div>
        </form>
      </div>

      <div class="col-lg-5">
        <div class="ft-card p-3 mb-3">
          <div class="d-flex justify-content-between align-items-center mb-2">
            <span class="fw-bold"><i class="bi bi-map text-primary me-1"></i>Карта маршрута</span>
            <span id="map-mode-badge" class="badge text-bg-light border text-secondary">Просмотр маршрута</span>
          </div>
          <div id="order-map" class="ft-map-box mb-3"></div>
          <div id="calc-summary" class="p-3 bg-light rounded-3 border">
            <div class="text-secondary small">Выполняется расчёт маршрута...</div>
          </div>
        </div>
        <div id="order-created-box" class="d-none"></div>
      </div>
    </div>
  `;

  const map = new DeliveryMap({
    containerId: "order-map",
    onMapClick: async (lat, lng) => {
      if (!pickMode) return;
      const label = `Координаты (${lat.toFixed(4)}, ${lng.toFixed(4)}), г. Киров`;
      if (pickMode === "pickup") {
        pickupCoords = [lat, lng];
        (document.getElementById("pickup_address") as HTMLInputElement).value = label;
      } else {
        deliveryCoords = [lat, lng];
        (document.getElementById("delivery_address") as HTMLInputElement).value = label;
      }
      pickMode = null;
      const badge = document.getElementById("map-mode-badge");
      if (badge) badge.textContent = "Просмотр маршрута";
      await runCalculate();
    },
  });

  const renderTariffCards = (quotes?: Tariff[]) => {
    const box = document.getElementById("tariff-cards");
    if (!box) return;
    const list = quotes && quotes.length ? quotes : tariffs;
    box.innerHTML = list
      .map(
        (t) => `
      <div class="col-4">
        <div class="ft-tariff-card p-2 text-center h-100 ${t.id === selectedTariffId ? "selected" : ""}" data-tariff-id="${t.id}">
          <div class="fw-bold small">${escapeHtml(t.name)}</div>
          <div class="text-primary fw-bold">${t.total_cost ? formatMoney(t.total_cost) : `${formatMoney(t.price_per_km)}/км`}</div>
          <div class="text-secondary" style="font-size: 0.72rem;">база ${formatMoney(t.base_price)}</div>
        </div>
      </div>`
      )
      .join("");

    box.querySelectorAll<HTMLElement>("[data-tariff-id]").forEach((card) => {
      card.addEventListener("click", () => {
        selectedTariffId = Number(card.dataset.tariffId);
        renderTariffCards(lastCalc?.tariff_quotes);
        if (lastCalc?.tariff_quotes) {
          const picked = lastCalc.tariff_quotes.find((q) => q.id === selectedTariffId);
          if (picked) updateCalcSummary({ ...lastCalc, tariff: picked, total_cost: picked.total_cost || lastCalc.total_cost });
        }
      });
    });
  };

  const updateCalcSummary = (calc: RouteCalculation) => {
    const sum = document.getElementById("calc-summary");
    if (!sum) return;
    sum.innerHTML = `
      <div class="row text-center g-2">
        <div class="col-4">
          <div class="small text-secondary">Расстояние</div>
          <div class="fw-bold">${escapeHtml(calc.distance_km)} км</div>
        </div>
        <div class="col-4">
          <div class="small text-secondary">Время (ETA)</div>
          <div class="fw-bold">~${calc.eta_minutes} мин</div>
        </div>
        <div class="col-4">
          <div class="small text-secondary">Итого (${escapeHtml(calc.tariff.name)})</div>
          <div class="fw-bold text-primary fs-5">${formatMoney(calc.total_cost)}</div>
        </div>
      </div>
      <div class="text-end mt-2 text-secondary" style="font-size: 0.75rem;">
        Маршрут: ${calc.route_source === "osrm" ? "дорожная сеть OSRM" : "локальный расчёт"}
      </div>
    `;
  };

  const runCalculate = async () => {
    const pickup = (document.getElementById("pickup_address") as HTMLInputElement).value.trim();
    const delivery = (document.getElementById("delivery_address") as HTMLInputElement).value.trim();
    const weight = (document.getElementById("weight_kg") as HTMLInputElement).value;
    if (pickup.length < 3 || delivery.length < 3) return;
    try {
      const calc = await api.calculateOrder({
        pickup_address: pickup,
        delivery_address: delivery,
        weight_kg: weight,
        tariff_id: selectedTariffId || undefined,
        pickup_coords: pickupCoords,
        delivery_coords: deliveryCoords,
      });
      lastCalc = calc;
      pickupCoords = calc.pickup_coords;
      deliveryCoords = calc.delivery_coords;
      renderTariffCards(calc.tariff_quotes);
      updateCalcSummary(calc);
      map.renderRoute({
        pickup: calc.pickup_coords,
        pickupLabel: escapeHtml(pickup),
        delivery: calc.delivery_coords,
        deliveryLabel: escapeHtml(delivery),
        geometry: calc.route_geometry,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка расчёта", "warning");
    }
  };

  const setupSuggest = (inputId: string, boxId: string, isPickup: boolean) => {
    const input = document.getElementById(inputId) as HTMLInputElement | null;
    const box = document.getElementById(boxId);
    if (!input || !box) return;
    let timer: number | undefined;

    const showList = (items: AddressSuggestion[]) => {
      if (!items.length) {
        box.classList.add("d-none");
        return;
      }
      box.innerHTML = items
        .map(
          (s, idx) =>
            `<div class="ft-suggest-item" data-idx="${idx}"><i class="bi bi-geo-alt text-primary me-1"></i>${escapeHtml(s.label)}</div>`
        )
        .join("");
      box.classList.remove("d-none");
      box.querySelectorAll<HTMLElement>(".ft-suggest-item").forEach((el) => {
        el.addEventListener("mousedown", (e) => {
          e.preventDefault();
          const chosen = items[Number(el.dataset.idx)];
          input.value = chosen.label;
          if (isPickup) pickupCoords = [chosen.lat, chosen.lng];
          else deliveryCoords = [chosen.lat, chosen.lng];
          box.classList.add("d-none");
          void runCalculate();
        });
      });
    };

    input.addEventListener("input", () => {
      if (isPickup) pickupCoords = null;
      else deliveryCoords = null;
      window.clearTimeout(timer);
      timer = window.setTimeout(async () => {
        try {
          const res = await api.suggestAddresses(input.value);
          showList(res.suggestions);
        } catch {
          box.classList.add("d-none");
        }
      }, 220);
    });

    input.addEventListener("blur", () => {
      setTimeout(() => box.classList.add("d-none"), 150);
    });
  };

  setupSuggest("pickup_address", "pickup-suggest", true);
  setupSuggest("delivery_address", "delivery-suggest", false);

  document.getElementById("pick-a-btn")?.addEventListener("click", () => {
    pickMode = "pickup";
    const badge = document.getElementById("map-mode-badge");
    if (badge) badge.textContent = "Кликните на карту: Точка А";
    showToast("Кликните на карту для выбора точки отправления (А)", "info");
  });

  document.getElementById("pick-b-btn")?.addEventListener("click", () => {
    pickMode = "delivery";
    const badge = document.getElementById("map-mode-badge");
    if (badge) badge.textContent = "Кликните на карту: Точка Б";
    showToast("Кликните на карту для выбора точки доставки (Б)", "info");
  });

  document.getElementById("btn-calc")?.addEventListener("click", () => void runCalculate());
  document.getElementById("weight_kg")?.addEventListener("change", () => void runCalculate());

  document.getElementById("order-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errBox = document.getElementById("order-error")!;
    errBox.classList.add("d-none");
    const submitBtn = document.getElementById("btn-submit") as HTMLButtonElement;
    const payMethod = (document.getElementById("payment_method") as HTMLSelectElement).value;
    const desiredRaw = (document.getElementById("desired_delivery_at") as HTMLInputElement).value;

    submitBtn.disabled = true;
    try {
      const res = await api.createOrder(
        {
          pickup_address: (document.getElementById("pickup_address") as HTMLInputElement).value.trim(),
          delivery_address: (document.getElementById("delivery_address") as HTMLInputElement).value.trim(),
          pickup_coords: pickupCoords,
          delivery_coords: deliveryCoords,
          weight_kg: (document.getElementById("weight_kg") as HTMLInputElement).value,
          parcel_description: (document.getElementById("parcel_description") as HTMLInputElement).value.trim(),
          tariff_id: selectedTariffId || undefined,
          sender_contact: (document.getElementById("sender_contact") as HTMLInputElement).value.trim(),
          recipient_contact: (document.getElementById("recipient_contact") as HTMLInputElement).value.trim(),
          desired_delivery_at: desiredRaw ? new Date(desiredRaw).toISOString() : null,
          pay_online: payMethod !== "later",
          payment_method: payMethod,
        },
        idempotencyKey
      );

      idempotencyKey = makeIdempotencyKey();
      const box = document.getElementById("order-created-box")!;
      box.className = "ft-card border-success p-4";
      box.innerHTML = `
        <div class="d-flex align-items-center gap-2 text-success fw-bold mb-2">
          <i class="bi bi-check-circle-fill fs-4"></i> Заказ успешно оформлен!
        </div>
        <div class="mb-2">Трек-номер: <span class="ft-track-code">${escapeHtml(res.order.track_number)}</span></div>
        <div class="small text-secondary mb-3">
          Стоимость: <strong>${formatMoney(res.order.total_cost)}</strong> • Статус: <strong>${res.order.is_paid ? "Оплачен" : "Ожидает оплаты"}</strong>
        </div>
        <div class="d-flex flex-wrap gap-2">
          <button type="button" class="btn btn-primary btn-sm" id="goto-track-btn">Открыть трекинг</button>
          ${user ? `<a href="#/cabinet" class="btn btn-outline-secondary btn-sm">В личный кабинет</a>` : ""}
        </div>
      `;
      document.getElementById("goto-track-btn")?.addEventListener("click", () => {
        navigate(`#/tracking?track=${encodeURIComponent(res.order.track_number)}`);
      });
      showToast(`Создан заказ ${res.order.track_number}`, "success");
    } catch (err) {
      errBox.textContent = err instanceof Error ? err.message : "Ошибка создания заказа";
      errBox.classList.remove("d-none");
    } finally {
      submitBtn.disabled = false;
    }
  });

  renderTariffCards();
  await runCalculate();

  return () => map.destroy();
}
