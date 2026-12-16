import { api, authStore } from "../api";
import { escapeHtml, formatDateTime, formatMoney, statusBadgeHtml } from "../ui/format";
import { showToast } from "../ui/toast";

export async function renderCourier(
  root: HTMLElement,
  navigate: (hash: string) => void
): Promise<void> {
  const user = authStore.getUser();
  if (!user || (user.role !== "COURIER" && user.role !== "ADMIN")) {
    navigate("#/auth");
    return;
  }

  root.innerHTML = `
    <div class="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
      <div>
        <h2 class="fw-bold mb-1">Кабинет курьера</h2>
        <div class="text-secondary small" id="cour-header-meta">Загрузка профиля...</div>
      </div>
      <div class="d-flex flex-wrap align-items-center gap-2" id="cour-controls"></div>
    </div>

    <ul class="nav nav-tabs mb-4" id="cour-tabs">
      <li class="nav-item"><button class="nav-link active" data-tab="pool" type="button">Свободные заказы</button></li>
      <li class="nav-item"><button class="nav-link" data-tab="my" type="button">Мои доставки</button></li>
      <li class="nav-item"><button class="nav-link" data-tab="reviews" type="button">Рейтинг и отзывы</button></li>
    </ul>

    <div id="cour-tab-pool">
      <form id="pool-filter-form" class="ft-card p-3 mb-3 row g-2 align-items-end">
        <div class="col-md-5">
          <label for="pool-search" class="form-label small text-secondary mb-1">Район / улица / трек</label>
          <input type="text" id="pool-search" class="form-control form-control-sm" placeholder="Например: Карла Маркса">
        </div>
        <div class="col-md-3">
          <label for="pool-date" class="form-label small text-secondary mb-1">Дата доставки</label>
          <input type="date" id="pool-date" class="form-control form-control-sm">
        </div>
        <div class="col-md-4 d-flex gap-2">
          <button type="submit" class="btn btn-primary btn-sm">Фильтр</button>
          <button type="button" id="pool-reset" class="btn btn-outline-secondary btn-sm">Сброс</button>
          <button type="button" id="pool-refresh" class="btn btn-outline-primary btn-sm ms-auto"><i class="bi bi-arrow-clockwise"></i> Обновить</button>
        </div>
      </form>
      <div id="pool-list"></div>
    </div>

    <div id="cour-tab-my" class="d-none">
      <div id="my-deliveries-list"></div>
    </div>

    <div id="cour-tab-reviews" class="d-none">
      <div id="cour-reviews-list"></div>
    </div>
  `;

  const loadPool = async () => {
    const box = document.getElementById("pool-list")!;
    box.innerHTML = `<div class="ft-card p-4 text-center text-secondary">Загрузка свободных заказов...</div>`;
    try {
      const params: Record<string, string> = {};
      const q = (document.getElementById("pool-search") as HTMLInputElement).value.trim();
      const d = (document.getElementById("pool-date") as HTMLInputElement).value;
      if (q) params.search = q;
      if (d) params.date = d;

      const { orders } = await api.courierAvailable(params);
      if (!orders.length) {
        box.innerHTML = `<div class="ft-card p-4 text-center text-secondary">Свободных заказов в пуле сейчас нет.</div>`;
        return;
      }

      box.innerHTML = `
        <div class="row g-3">
          ${orders
            .map(
              (o) => `
            <div class="col-md-6">
              <div class="ft-card p-3 h-100 d-flex flex-column justify-content-between">
                <div>
                  <div class="d-flex justify-content-between align-items-center mb-2">
                    <span class="ft-track-code">${escapeHtml(o.track_number)}</span>
                    <span class="fw-bold text-primary">${formatMoney(o.total_cost)}</span>
                  </div>
                  <div class="small mb-1"><strong>Откуда:</strong> ${escapeHtml(o.pickup_address)}</div>
                  <div class="small mb-1"><strong>Куда:</strong> ${escapeHtml(o.delivery_address)}</div>
                  <div class="small text-secondary mb-3">Вес: ${escapeHtml(o.weight_kg)} кг • Дистанция: ${escapeHtml(o.distance_km)} км • Тариф: ${escapeHtml(o.tariff_name)}</div>
                </div>
                <button type="button" class="btn btn-primary btn-sm w-100 take-order-btn" data-id="${o.id}">
                  <i class="bi bi-bag-check me-1"></i>Взять заказ в работу
                </button>
              </div>
            </div>`
            )
            .join("")}
        </div>
      `;

      box.querySelectorAll<HTMLButtonElement>(".take-order-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          btn.disabled = true;
          try {
            await api.courierTake(Number(btn.dataset.id));
            showToast("Заказ взят в работу", "success");
            await Promise.all([loadPool(), loadMy()]);
          } catch (err) {
            showToast(err instanceof Error ? err.message : "Заказ уже взят", "danger");
            await loadPool();
          }
        });
      });
    } catch (err) {
      box.innerHTML = `<div class="alert alert-danger">${escapeHtml(err instanceof Error ? err.message : "Ошибка")}</div>`;
    }
  };

  const loadMy = async () => {
    const myBox = document.getElementById("my-deliveries-list")!;
    const revBox = document.getElementById("cour-reviews-list")!;
    try {
      const data = await api.courierMy();
      const meta = document.getElementById("cour-header-meta");
      if (meta) {
        meta.textContent = `${user.full_name} • Рейтинг: ${data.profile.rating} ★ • Выполнено доставок: ${data.profile.completed_orders}`;
      }

      const controls = document.getElementById("cour-controls");
      if (controls) {
        controls.innerHTML = `
          <select id="cour-vehicle" class="form-select form-select-sm" style="width: auto;">
            ${["Пеший / Вело", "Велокурьер", "Автомобиль"]
              .map((v) => `<option value="${v}" ${data.profile.vehicle_type === v ? "selected" : ""}>${v}</option>`)
              .join("")}
          </select>
          <button type="button" id="cour-toggle-avail" class="btn btn-sm ${data.profile.is_available ? "btn-success" : "btn-outline-secondary"}">
            <i class="bi bi-broadcast me-1"></i>${data.profile.is_available ? "На линии" : "Офлайн"}
          </button>
          <button type="button" id="cour-gps-btn" class="btn btn-sm btn-outline-primary">
            <i class="bi bi-geo-alt me-1"></i>Обновить GPS
          </button>
        `;

        document.getElementById("cour-vehicle")?.addEventListener("change", async (e) => {
          const val = (e.target as HTMLSelectElement).value;
          await api.courierUpdateProfile({ vehicle_type: val });
          showToast(`Транспорт: ${val}`, "success");
        });

        document.getElementById("cour-toggle-avail")?.addEventListener("click", async () => {
          const next = !data.profile.is_available;
          await api.courierUpdateProfile({ is_available: next });
          showToast(next ? "Статус: На линии" : "Статус: Офлайн", "info");
          await loadMy();
        });

        document.getElementById("cour-gps-btn")?.addEventListener("click", async () => {
          const baseLat = 58.598 + (Math.random() - 0.5) * 0.015;
          const baseLng = 49.654 + (Math.random() - 0.5) * 0.02;
          await api.courierUpdateProfile({
            current_lat: Number(baseLat.toFixed(6)),
            current_lng: Number(baseLng.toFixed(6)),
          });
          showToast(`Геопозиция обновлена (${baseLat.toFixed(4)}, ${baseLng.toFixed(4)})`, "success");
        });
      }

      if (!data.orders.length) {
        myBox.innerHTML = `<div class="ft-card p-4 text-center text-secondary">У вас пока нет принятых заказов.</div>`;
      } else {
        myBox.innerHTML = `
          <div class="row g-3">
            ${data.orders
              .map(
                (o) => `
              <div class="col-md-6">
                <div class="ft-card p-3 h-100">
                  <div class="d-flex justify-content-between align-items-center mb-2">
                    <a href="#/tracking?track=${encodeURIComponent(o.track_number)}" class="ft-track-code text-decoration-none">${escapeHtml(o.track_number)}</a>
                    ${statusBadgeHtml(o.status)}
                  </div>
                  <div class="small mb-1"><strong>Откуда:</strong> ${escapeHtml(o.pickup_address)}</div>
                  <div class="small mb-1"><strong>Куда:</strong> ${escapeHtml(o.delivery_address)}</div>
                  <div class="small text-secondary mb-2">Контакты: ${escapeHtml(o.sender_contact || "—")} → ${escapeHtml(o.recipient_contact || "—")}</div>
                  <div class="d-flex flex-wrap gap-2 mt-2">
                    ${o.status === "ASSIGNED" ? `<button type="button" class="btn btn-sm btn-primary cour-st-btn" data-id="${o.id}" data-st="IN_TRANSIT">Взял груз → В пути</button>` : ""}
                    ${o.status === "IN_TRANSIT" ? `<button type="button" class="btn btn-sm btn-success cour-st-btn" data-id="${o.id}" data-st="DELIVERED">Доставлен получателю</button>` : ""}
                    <label class="btn btn-sm btn-outline-secondary mb-0">
                      <i class="bi bi-camera me-1"></i>Фото вручения
                      <input type="file" accept="image/jpeg,image/png,image/webp" class="d-none cour-photo-input" data-id="${o.id}">
                    </label>
                  </div>
                  ${o.delivery_photo ? `<div class="mt-2"><img src="${escapeHtml(o.delivery_photo)}" class="ft-photo-thumb img-fluid" alt="Фото"></div>` : ""}
                </div>
              </div>`
              )
              .join("")}
          </div>`;

        myBox.querySelectorAll<HTMLButtonElement>(".cour-st-btn").forEach((b) => {
          b.addEventListener("click", async () => {
            try {
              await api.courierUpdateStatus(Number(b.dataset.id), b.dataset.st || "");
              showToast("Статус заказа обновлён", "success");
              await loadMy();
            } catch (err) {
              showToast(err instanceof Error ? err.message : "Ошибка статуса", "danger");
            }
          });
        });

        myBox.querySelectorAll<HTMLInputElement>(".cour-photo-input").forEach((inp) => {
          inp.addEventListener("change", async () => {
            const file = inp.files?.[0];
            if (!file) return;
            try {
              await api.courierUploadPhoto(Number(inp.dataset.id), file);
              showToast("Фото-подтверждение загружено", "success");
              await loadMy();
            } catch (err) {
              showToast(err instanceof Error ? err.message : "Ошибка загрузки фото", "danger");
            }
          });
        });
      }

      revBox.innerHTML = data.reviews.length
        ? `<div class="ft-card p-3">
            ${data.reviews
              .map(
                (r) => `<div class="border-bottom pb-2 mb-2 small">
                  <div class="d-flex justify-content-between">
                    <span class="ft-track-code">${escapeHtml(r.track_number)}</span>
                    <span class="text-warning fw-bold">${"★".repeat(r.rating)}</span>
                  </div>
                  <div class="mt-1">${escapeHtml(r.comment || "Без комментария")}</div>
                  <div class="text-secondary">${formatDateTime(r.created_at)}</div>
                </div>`
              )
              .join("")}
           </div>`
        : `<div class="ft-card p-4 text-center text-secondary">Отзывов пока нет.</div>`;
    } catch (err) {
      myBox.innerHTML = `<div class="alert alert-warning mb-0">${escapeHtml(err instanceof Error ? err.message : "Недоступно")}</div>`;
    }
  };

  const tabBtns = root.querySelectorAll<HTMLButtonElement>("#cour-tabs button");
  const tabDivs = {
    pool: document.getElementById("cour-tab-pool")!,
    my: document.getElementById("cour-tab-my")!,
    reviews: document.getElementById("cour-tab-reviews")!,
  };
  tabBtns.forEach((b) => {
    b.addEventListener("click", () => {
      const t = b.dataset.tab as keyof typeof tabDivs;
      tabBtns.forEach((x) => x.classList.toggle("active", x === b));
      Object.entries(tabDivs).forEach(([k, el]) => el.classList.toggle("d-none", k !== t));
    });
  });

  document.getElementById("pool-filter-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    void loadPool();
  });
  document.getElementById("pool-reset")?.addEventListener("click", () => {
    (document.getElementById("pool-search") as HTMLInputElement).value = "";
    (document.getElementById("pool-date") as HTMLInputElement).value = "";
    void loadPool();
  });
  document.getElementById("pool-refresh")?.addEventListener("click", () => void loadPool());

  await Promise.all([loadPool(), loadMy()]);
}
