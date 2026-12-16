import { api, authStore } from "../api";
import type { Order } from "../types";
import { escapeHtml, formatDateTime, formatMoney, statusBadgeHtml } from "../ui/format";
import { showToast } from "../ui/toast";

export async function renderCabinet(
  root: HTMLElement,
  navigate: (hash: string) => void,
  onAuthChange: () => void
): Promise<void> {
  const user = authStore.getUser();
  if (!user) {
    navigate("#/auth");
    return;
  }

  root.innerHTML = `
    <div class="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
      <div>
        <h2 class="fw-bold mb-1">Личный кабинет клиента</h2>
        <div class="text-secondary small">${escapeHtml(user.full_name)} • ${escapeHtml(user.email)}</div>
      </div>
      <a href="#/order" class="btn btn-primary fw-semibold"><i class="bi bi-plus-lg me-1"></i>Новый заказ</a>
    </div>

    <ul class="nav nav-tabs mb-4" id="cab-tabs">
      <li class="nav-item"><button class="nav-link active" data-tab="orders" type="button">Мои заказы</button></li>
      <li class="nav-item"><button class="nav-link" data-tab="claim" type="button">Привязать заказ</button></li>
      <li class="nav-item"><button class="nav-link" data-tab="notifications" type="button">Уведомления</button></li>
      <li class="nav-item"><button class="nav-link" data-tab="profile" type="button">Профиль и безопасность</button></li>
    </ul>

    <div id="cab-tab-orders">
      <form id="cab-filter-form" class="ft-card p-3 mb-3 row g-2 align-items-end">
        <div class="col-md-4">
          <label for="cab-search" class="form-label small text-secondary mb-1">Поиск (трек или адрес)</label>
          <input type="text" id="cab-search" class="form-control form-control-sm" placeholder="FT-... или улица">
        </div>
        <div class="col-md-2">
          <label for="cab-status" class="form-label small text-secondary mb-1">Статус</label>
          <select id="cab-status" class="form-select form-select-sm">
            <option value="">Все</option>
            <option value="CREATED">Создан</option>
            <option value="ASSIGNED">Принят курьером</option>
            <option value="IN_TRANSIT">В пути</option>
            <option value="DELIVERED">Доставлен</option>
            <option value="CANCELLED">Отменён</option>
          </select>
        </div>
        <div class="col-md-2">
          <label for="cab-from" class="form-label small text-secondary mb-1">Дата с</label>
          <input type="date" id="cab-from" class="form-control form-control-sm">
        </div>
        <div class="col-md-2">
          <label for="cab-to" class="form-label small text-secondary mb-1">Дата по</label>
          <input type="date" id="cab-to" class="form-control form-control-sm">
        </div>
        <div class="col-md-2 d-flex gap-1">
          <button type="submit" class="btn btn-primary btn-sm flex-grow-1">Применить</button>
          <button type="button" id="cab-reset-btn" class="btn btn-outline-secondary btn-sm">Сброс</button>
        </div>
      </form>
      <div id="cab-orders-list"></div>
    </div>

    <div id="cab-tab-claim" class="d-none">
      <div class="ft-card p-4" style="max-width: 560px;">
        <h5 class="fw-bold mb-2">Привязать гостевой заказ к аккаунту</h5>
        <p class="small text-secondary mb-3">
          Если вы оформили заказ без входа (например, тестовый <code>FT-20261216-GUEST1</code>), укажите трек-номер и телефон/email отправителя для привязки.
        </p>
        <form id="claim-form">
          <div class="mb-3">
            <label for="claim-track" class="form-label fw-semibold">Трек-номер *</label>
            <input type="text" id="claim-track" class="form-control" placeholder="FT-20261216-GUEST1" required>
          </div>
          <div class="mb-3">
            <label for="claim-contact" class="form-label fw-semibold">Контакт отправителя (телефон или email)</label>
            <input type="text" id="claim-contact" class="form-control" value="${escapeHtml(user.phone || user.email)}">
          </div>
          <button type="submit" class="btn btn-primary">Привязать заказ</button>
        </form>
      </div>
    </div>

    <div id="cab-tab-notifications" class="d-none">
      <div id="cab-notif-list" class="ft-card p-3"></div>
    </div>

    <div id="cab-tab-profile" class="d-none">
      <div class="row g-4">
        <div class="col-lg-6">
          <form id="profile-form" class="ft-card p-4">
            <h5 class="fw-bold mb-3">Контактные данные и уведомления</h5>
            <div class="mb-3">
              <label for="prof-name" class="form-label fw-semibold">ФИО *</label>
              <input type="text" id="prof-name" class="form-control" value="${escapeHtml(user.full_name)}" required>
            </div>
            <div class="mb-3">
              <label for="prof-phone" class="form-label fw-semibold">Телефон</label>
              <input type="text" id="prof-phone" class="form-control" value="${escapeHtml(user.phone)}">
            </div>
            <div class="form-check form-switch mb-2">
              <input class="form-check-input" type="checkbox" id="prof-sms" ${user.notify_sms ? "checked" : ""}>
              <label class="form-check-label small" for="prof-sms">Получать SMS-уведомления о статусах</label>
            </div>
            <div class="form-check form-switch mb-3">
              <input class="form-check-input" type="checkbox" id="prof-email" ${user.notify_email ? "checked" : ""}>
              <label class="form-check-label small" for="prof-email">Получать Email-уведомления</label>
            </div>
            <button type="submit" class="btn btn-primary">Сохранить настройки</button>
          </form>
        </div>

        <div class="col-lg-6">
          <form id="chpass-form" class="ft-card p-4 mb-3">
            <h5 class="fw-bold mb-3">Смена пароля</h5>
            <div class="mb-2">
              <label for="old-pw" class="form-label small fw-semibold">Текущий пароль</label>
              <input type="password" id="old-pw" class="form-control" required>
            </div>
            <div class="mb-3">
              <label for="new-pw" class="form-label small fw-semibold">Новый пароль (от 8 символов)</label>
              <input type="password" id="new-pw" class="form-control" minlength="8" required>
            </div>
            <button type="submit" class="btn btn-outline-primary">Обновить пароль</button>
          </form>

          <div class="ft-card border-danger p-4">
            <h6 class="fw-bold text-danger mb-2"><i class="bi bi-exclamation-triangle me-1"></i>Удаление персональных данных (152-ФЗ)</h6>
            <p class="small text-secondary mb-3">
              При подтверждении ваши ФИО, email и телефон будут обезличены, а учётная запись деактивирована без возможности восстановления входа.
            </p>
            <button type="button" id="erase-pdn-btn" class="btn btn-outline-danger btn-sm">Удалить мои ПДн и выйти</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const loadOrders = async () => {
    const box = document.getElementById("cab-orders-list");
    if (!box) return;
    box.innerHTML = `<div class="ft-card p-4 text-center text-secondary">Загрузка заказов...</div>`;
    try {
      const params: Record<string, string> = {};
      const s = (document.getElementById("cab-search") as HTMLInputElement).value.trim();
      const st = (document.getElementById("cab-status") as HTMLSelectElement).value;
      const df = (document.getElementById("cab-from") as HTMLInputElement).value;
      const dt = (document.getElementById("cab-to") as HTMLInputElement).value;
      if (s) params.search = s;
      if (st) params.status = st;
      if (df) params.date_from = df;
      if (dt) params.date_to = dt;

      const { orders } = await api.listOrders(params);
      if (!orders.length) {
        box.innerHTML = `<div class="ft-card p-4 text-center text-secondary">Заказы по заданным критериям не найдены.</div>`;
        return;
      }

      box.innerHTML = `
        <div class="ft-card overflow-hidden">
          <div class="table-responsive">
            <table class="table table-hover align-middle mb-0 small">
              <thead class="table-light">
                <tr>
                  <th>Трек-номер</th>
                  <th>Маршрут</th>
                  <th>Статус</th>
                  <th>Сумма</th>
                  <th>Оплата</th>
                  <th>Создан</th>
                  <th class="text-end">Действия</th>
                </tr>
              </thead>
              <tbody>
                ${orders
                  .map(
                    (o) => `
                  <tr>
                    <td><a href="#/tracking?track=${encodeURIComponent(o.track_number)}" class="ft-track-code text-decoration-none">${escapeHtml(o.track_number)}</a></td>
                    <td>
                      <div class="fw-semibold text-truncate" style="max-width: 240px;">${escapeHtml(o.pickup_address)}</div>
                      <div class="text-secondary text-truncate" style="max-width: 240px;">→ ${escapeHtml(o.delivery_address)}</div>
                    </td>
                    <td>${statusBadgeHtml(o.status)}</td>
                    <td class="fw-semibold text-nowrap">${formatMoney(o.total_cost)}</td>
                    <td>${o.is_paid ? `<span class="badge text-bg-success-subtle text-success">Оплачен</span>` : `<span class="badge text-bg-warning-subtle text-warning-emphasis">Не оплачен</span>`}</td>
                    <td class="text-nowrap text-secondary">${formatDateTime(o.created_at)}</td>
                    <td class="text-end text-nowrap">
                      <button type="button" class="btn btn-sm btn-outline-secondary cab-det-btn" data-id="${o.id}">Детали</button>
                      ${!o.is_paid && o.status !== "CANCELLED" ? `<button type="button" class="btn btn-sm btn-primary cab-pay-btn" data-id="${o.id}">Оплатить</button>` : ""}
                      ${(o.status === "CREATED" || o.status === "ASSIGNED") ? `<button type="button" class="btn btn-sm btn-outline-danger cab-cancel-btn" data-id="${o.id}">Отменить</button>` : ""}
                      ${o.status === "DELIVERED" && !o.has_review ? `<button type="button" class="btn btn-sm btn-outline-success cab-rev-btn" data-id="${o.id}">Отзыв</button>` : ""}
                    </td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;

      box.querySelectorAll<HTMLButtonElement>(".cab-pay-btn").forEach((b) => {
        b.addEventListener("click", () => openPayModal(Number(b.dataset.id)));
      });
      box.querySelectorAll<HTMLButtonElement>(".cab-cancel-btn").forEach((b) => {
        b.addEventListener("click", async () => {
          try {
            await api.cancelOrder(Number(b.dataset.id), "Отменено клиентом в личном кабинете");
            showToast("Заказ отменён", "info");
            await loadOrders();
          } catch (err) {
            showToast(err instanceof Error ? err.message : "Ошибка отмены", "danger");
          }
        });
      });
      box.querySelectorAll<HTMLButtonElement>(".cab-rev-btn").forEach((b) => {
        b.addEventListener("click", () => openReviewModal(Number(b.dataset.id)));
      });
      box.querySelectorAll<HTMLButtonElement>(".cab-det-btn").forEach((b) => {
        b.addEventListener("click", async () => {
          const found = orders.find((x) => x.id === Number(b.dataset.id));
          if (found) openOrderDetailsModal(found);
        });
      });
    } catch (err) {
      box.innerHTML = `<div class="alert alert-danger">${escapeHtml(err instanceof Error ? err.message : "Ошибка загрузки")}</div>`;
    }
  };

  const openPayModal = (orderId: number) => {
    const mh = document.getElementById("modal-container")!;
    mh.innerHTML = `
      <div class="modal fade show d-block" style="background: rgba(15,23,42,0.55);" tabindex="-1">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content">
            <div class="modal-header">
              <h5 class="modal-title fw-bold">Онлайн-оплата ЮKassa (Демо)</h5>
              <button type="button" class="btn-close" id="pay-close"></button>
            </div>
            <div class="modal-body">
              <p class="small text-secondary">Выберите тестовый способ оплаты заказа #${orderId}:</p>
              <select id="pay-method-select" class="form-select mb-3">
                <option value="card">Банковская карта (МИР / Visa / MasterCard)</option>
                <option value="sbp">СБП (Система быстрых платежей)</option>
              </select>
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-outline-secondary" id="pay-close-2">Отмена</button>
              <button type="button" class="btn btn-primary fw-semibold" id="pay-confirm">Подтвердить оплату</button>
            </div>
          </div>
        </div>
      </div>`;
    const close = () => { mh.innerHTML = ""; };
    document.getElementById("pay-close")?.addEventListener("click", close);
    document.getElementById("pay-close-2")?.addEventListener("click", close);
    document.getElementById("pay-confirm")?.addEventListener("click", async () => {
      const method = (document.getElementById("pay-method-select") as HTMLSelectElement).value;
      try {
        await api.payOrder(orderId, method);
        close();
        showToast("Оплата успешно подтверждена", "success");
        await loadOrders();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Ошибка оплаты", "danger");
      }
    });
  };

  const openReviewModal = (orderId: number) => {
    const mh = document.getElementById("modal-container")!;
    mh.innerHTML = `
      <div class="modal fade show d-block" style="background: rgba(15,23,42,0.55);" tabindex="-1">
        <div class="modal-dialog modal-dialog-centered">
          <form id="rev-modal-form" class="modal-content">
            <div class="modal-header">
              <h5 class="modal-title fw-bold">Оценить доставку</h5>
              <button type="button" class="btn-close" id="rev-close"></button>
            </div>
            <div class="modal-body">
              <div class="mb-3">
                <label class="form-label fw-semibold">Оценка курьера (1–5)</label>
                <select id="rev-rating" class="form-select">
                  <option value="5">5 — Отлично</option>
                  <option value="4">4 — Хорошо</option>
                  <option value="3">3 — Удовлетворительно</option>
                  <option value="2">2 — Плохо</option>
                  <option value="1">1 — Очень плохо</option>
                </select>
              </div>
              <div>
                <label class="form-label fw-semibold">Комментарий</label>
                <textarea id="rev-comment" class="form-control" rows="3" placeholder="Впечатления о доставке..."></textarea>
              </div>
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-outline-secondary" id="rev-close-2">Отмена</button>
              <button type="submit" class="btn btn-success">Отправить отзыв</button>
            </div>
          </form>
        </div>
      </div>`;
    const close = () => { mh.innerHTML = ""; };
    document.getElementById("rev-close")?.addEventListener("click", close);
    document.getElementById("rev-close-2")?.addEventListener("click", close);
    document.getElementById("rev-modal-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const rating = Number((document.getElementById("rev-rating") as HTMLSelectElement).value);
      const comment = (document.getElementById("rev-comment") as HTMLTextAreaElement).value.trim();
      try {
        await api.reviewOrder(orderId, rating, comment);
        close();
        showToast("Спасибо! Отзыв сохранён", "success");
        await loadOrders();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Ошибка отправки отзыва", "danger");
      }
    });
  };

  const openOrderDetailsModal = (o: Order) => {
    const mh = document.getElementById("modal-container")!;
    const paymentsHtml = (o.payments || [])
      .map(
        (p) =>
          `<li>${escapeHtml(p.provider)} — <strong>${formatMoney(p.amount)}</strong> (${escapeHtml(p.status)}, <code>${escapeHtml(p.external_id)}</code>)</li>`
      )
      .join("");
    mh.innerHTML = `
      <div class="modal fade show d-block" style="background: rgba(15,23,42,0.55);" tabindex="-1">
        <div class="modal-dialog modal-lg modal-dialog-centered">
          <div class="modal-content">
            <div class="modal-header">
              <h5 class="modal-title fw-bold">Заказ ${escapeHtml(o.track_number)}</h5>
              <button type="button" class="btn-close" id="det-close"></button>
            </div>
            <div class="modal-body small">
              <p><strong>Статус:</strong> ${statusBadgeHtml(o.status)}</p>
              <p><strong>Откуда:</strong> ${escapeHtml(o.pickup_address)}</p>
              <p><strong>Куда:</strong> ${escapeHtml(o.delivery_address)}</p>
              <p><strong>Отправитель / Получатель:</strong> ${escapeHtml(o.sender_contact)} → ${escapeHtml(o.recipient_contact)}</p>
              <p><strong>Параметры:</strong> ${escapeHtml(o.tariff_name)}, ${escapeHtml(o.weight_kg)} кг, ${escapeHtml(o.distance_km)} км, итого <strong>${formatMoney(o.total_cost)}</strong></p>
              ${o.parcel_description ? `<p><strong>Груз:</strong> ${escapeHtml(o.parcel_description)}</p>` : ""}
              ${o.courier_name ? `<p><strong>Курьер:</strong> ${escapeHtml(o.courier_name)}</p>` : ""}
              ${o.delivery_photo ? `<p><strong>Фото вручения:</strong><br><img src="${escapeHtml(o.delivery_photo)}" class="ft-photo-thumb mt-1"></p>` : ""}
              <h6>Платежи</h6>
              <ul>${paymentsHtml || "<li>Платежей пока нет</li>"}</ul>
            </div>
            <div class="modal-footer">
              <a href="#/tracking?track=${encodeURIComponent(o.track_number)}" id="det-track" class="btn btn-primary btn-sm">Открыть на карте</a>
              <button type="button" class="btn btn-outline-secondary btn-sm" id="det-close-2">Закрыть</button>
            </div>
          </div>
        </div>
      </div>`;
    const close = () => { mh.innerHTML = ""; };
    document.getElementById("det-close")?.addEventListener("click", close);
    document.getElementById("det-close-2")?.addEventListener("click", close);
    document.getElementById("det-track")?.addEventListener("click", close);
  };

  const loadNotifications = async () => {
    const box = document.getElementById("cab-notif-list")!;
    box.innerHTML = `<div class="text-secondary small">Загрузка уведомлений...</div>`;
    try {
      const { notifications } = await api.getNotifications();
      if (!notifications.length) {
        box.innerHTML = `<div class="text-secondary small">Уведомлений пока нет.</div>`;
        return;
      }
      box.innerHTML = `
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0 small">
            <thead><tr><th>Канал</th><th>Трек-номер</th><th>Получатель</th><th>Статус</th><th>Время</th></tr></thead>
            <tbody>
              ${notifications
                .map(
                  (n) => `<tr>
                    <td><span class="badge text-bg-light border">${escapeHtml(n.channel)}</span></td>
                    <td><a href="#/tracking?track=${encodeURIComponent(n.track_number)}" class="ft-track-code text-decoration-none">${escapeHtml(n.track_number)}</a></td>
                    <td>${escapeHtml(n.recipient)}</td>
                    <td>${escapeHtml(n.status)}</td>
                    <td class="text-secondary">${formatDateTime(n.sent_at)}</td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>`;
    } catch (err) {
      box.innerHTML = `<div class="alert alert-danger mb-0">${escapeHtml(err instanceof Error ? err.message : "Ошибка")}</div>`;
    }
  };

  const tabBtns = root.querySelectorAll<HTMLButtonElement>("#cab-tabs button");
  const tabDivs = {
    orders: document.getElementById("cab-tab-orders")!,
    claim: document.getElementById("cab-tab-claim")!,
    notifications: document.getElementById("cab-tab-notifications")!,
    profile: document.getElementById("cab-tab-profile")!,
  };
  tabBtns.forEach((b) => {
    b.addEventListener("click", () => {
      const t = b.dataset.tab as keyof typeof tabDivs;
      tabBtns.forEach((x) => x.classList.toggle("active", x === b));
      Object.entries(tabDivs).forEach(([k, el]) => el.classList.toggle("d-none", k !== t));
      if (t === "notifications") void loadNotifications();
    });
  });

  document.getElementById("cab-filter-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    void loadOrders();
  });
  document.getElementById("cab-reset-btn")?.addEventListener("click", () => {
    (document.getElementById("cab-search") as HTMLInputElement).value = "";
    (document.getElementById("cab-status") as HTMLSelectElement).value = "";
    (document.getElementById("cab-from") as HTMLInputElement).value = "";
    (document.getElementById("cab-to") as HTMLInputElement).value = "";
    void loadOrders();
  });

  document.getElementById("claim-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const tr = (document.getElementById("claim-track") as HTMLInputElement).value.trim();
    const ct = (document.getElementById("claim-contact") as HTMLInputElement).value.trim();
    try {
      await api.claimGuestOrder(tr, ct);
      showToast(`Заказ ${tr} привязан к вашему аккаунту`, "success");
      tabBtns[0].click();
      await loadOrders();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка привязки", "danger");
    }
  });

  document.getElementById("profile-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const res = await api.updateMe({
        full_name: (document.getElementById("prof-name") as HTMLInputElement).value.trim(),
        phone: (document.getElementById("prof-phone") as HTMLInputElement).value.trim(),
        notify_sms: (document.getElementById("prof-sms") as HTMLInputElement).checked,
        notify_email: (document.getElementById("prof-email") as HTMLInputElement).checked,
      });
      authStore.updateUser(res.user);
      onAuthChange();
      showToast("Профиль обновлён", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка обновления профиля", "danger");
    }
  });

  document.getElementById("chpass-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const oldPw = (document.getElementById("old-pw") as HTMLInputElement).value;
    const newPw = (document.getElementById("new-pw") as HTMLInputElement).value;
    try {
      const res = await api.changePassword(oldPw, newPw);
      showToast(res.message, "success");
      (document.getElementById("chpass-form") as HTMLFormElement).reset();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка смены пароля", "danger");
    }
  });

  document.getElementById("erase-pdn-btn")?.addEventListener("click", async () => {
    if (!confirm("Обезличить персональные данные и деактивировать учётную запись?")) return;
    try {
      await api.deleteMe();
      authStore.clear();
      onAuthChange();
      showToast("Персональные данные удалены (152-ФЗ)", "info");
      navigate("#/");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка удаления", "danger");
    }
  });

  await loadOrders();
}
