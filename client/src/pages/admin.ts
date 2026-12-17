import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Legend,
  LinearScale,
  Tooltip,
} from "chart.js";
import { api, authStore } from "../api";
import type { OrderStatus } from "../types";
import { STATUS_META, escapeHtml, formatDateTime, formatMoney, statusBadgeHtml } from "../ui/format";
import { showToast } from "../ui/toast";

Chart.register(
  BarController,
  BarElement,
  CategoryScale,
  LinearScale,
  DoughnutController,
  ArcElement,
  Tooltip,
  Legend
);

export async function renderAdmin(
  root: HTMLElement,
  navigate: (hash: string) => void
): Promise<() => void> {
  const user = authStore.getUser();
  if (!user || user.role !== "ADMIN") {
    navigate("#/auth");
    return () => {};
  }

  let charts: Chart[] = [];
  const destroyCharts = () => {
    charts.forEach((c) => c.destroy());
    charts = [];
  };

  root.innerHTML = `
    <div class="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
      <div>
        <h2 class="fw-bold mb-1">Панель администратора</h2>
        <div class="text-secondary small">Аналитика, управление заказами, пользователями, тарифами и журналом аудита</div>
      </div>
      <a href="/api/docs" target="_blank" class="btn btn-outline-dark btn-sm">
        <i class="bi bi-file-earmark-code me-1"></i>Swagger / OpenAPI
      </a>
    </div>

    <div id="admin-kpi" class="row g-3 mb-4"></div>

    <ul class="nav nav-tabs mb-4" id="adm-tabs">
      <li class="nav-item"><button class="nav-link active" data-tab="stats" type="button">Статистика и графики</button></li>
      <li class="nav-item"><button class="nav-link" data-tab="orders" type="button">Заказы</button></li>
      <li class="nav-item"><button class="nav-link" data-tab="users" type="button">Пользователи и курьеры</button></li>
      <li class="nav-item"><button class="nav-link" data-tab="tariffs" type="button">Тарифы</button></li>
      <li class="nav-item"><button class="nav-link" data-tab="audit" type="button">Журнал действий</button></li>
    </ul>

    <div id="adm-tab-stats">
      <div class="row g-4 mb-4">
        <div class="col-lg-8">
          <div class="ft-card p-3 h-100">
            <h6 class="fw-bold mb-3">Динамика заказов за 14 дней</h6>
            <div style="height: 260px;"><canvas id="chart-orders-daily"></canvas></div>
          </div>
        </div>
        <div class="col-lg-4">
          <div class="ft-card p-3 h-100">
            <h6 class="fw-bold mb-3">Распределение по статусам</h6>
            <div style="height: 260px;"><canvas id="chart-status-donut"></canvas></div>
          </div>
        </div>
      </div>
      <div class="ft-card p-3" id="adm-couriers-load"></div>
    </div>

    <div id="adm-tab-orders" class="d-none">
      <form id="adm-order-filter" class="ft-card p-3 mb-3 row g-2 align-items-end">
        <div class="col-md-5">
          <input type="text" id="adm-ord-search" class="form-control form-control-sm" placeholder="Поиск по треку, адресу, контакту...">
        </div>
        <div class="col-md-3">
          <select id="adm-ord-status" class="form-select form-select-sm">
            <option value="">Все статусы</option>
            <option value="CREATED">Ожидает курьера</option>
            <option value="ASSIGNED">Принят курьером</option>
            <option value="IN_TRANSIT">В пути</option>
            <option value="DELIVERED">Доставлен</option>
            <option value="CANCELLED">Отменён</option>
          </select>
        </div>
        <div class="col-md-2">
          <button type="submit" class="btn btn-primary btn-sm w-100">Найти</button>
        </div>
      </form>
      <div id="adm-orders-table"></div>
    </div>

    <div id="adm-tab-users" class="d-none">
      <div class="d-flex justify-content-end mb-3">
        <button type="button" class="btn btn-primary btn-sm" id="adm-add-user-btn">
          <i class="bi bi-person-plus me-1"></i>Создать пользователя
        </button>
      </div>
      <div id="adm-users-table"></div>
    </div>

    <div id="adm-tab-tariffs" class="d-none">
      <div class="row g-4">
        <div class="col-lg-5">
          <form id="adm-tariff-form" class="ft-card p-4">
            <h6 class="fw-bold mb-3">Добавить новый тариф</h6>
            <div class="mb-2">
              <label class="form-label small fw-semibold">Название</label>
              <input type="text" id="tar-name" class="form-control form-control-sm" required placeholder="Экспресс+">
            </div>
            <div class="row g-2 mb-3">
              <div class="col-4">
                <label class="form-label small">База (₽)</label>
                <input type="number" id="tar-base" class="form-control form-control-sm" value="200" step="10" required>
              </div>
              <div class="col-4">
                <label class="form-label small">За км (₽)</label>
                <input type="number" id="tar-km" class="form-control form-control-sm" value="60" step="5" required>
              </div>
              <div class="col-4">
                <label class="form-label small">За кг (₽)</label>
                <input type="number" id="tar-kg" class="form-control form-control-sm" value="25" step="5" required>
              </div>
            </div>
            <button type="submit" class="btn btn-primary btn-sm">Создать тариф</button>
          </form>
        </div>
        <div class="col-lg-7">
          <div id="adm-tariffs-table"></div>
        </div>
      </div>
    </div>

    <div id="adm-tab-audit" class="d-none">
      <div id="adm-audit-table"></div>
    </div>
  `;

  let courierOptions: { user_id: number; full_name: string }[] = [];

  const loadStats = async () => {
    const st = await api.adminStats();
    courierOptions = st.couriers.map((c) => ({ user_id: c.user_id, full_name: c.full_name }));

    document.getElementById("admin-kpi")!.innerHTML = `
      <div class="col-6 col-md-3"><div class="ft-card p-3"><div class="small text-secondary">Всего заказов</div><div class="fs-3 fw-bold">${st.total_orders}</div></div></div>
      <div class="col-6 col-md-3"><div class="ft-card p-3"><div class="small text-secondary">Выручка</div><div class="fs-3 fw-bold text-success">${formatMoney(st.revenue)}</div></div></div>
      <div class="col-6 col-md-3"><div class="ft-card p-3"><div class="small text-secondary">Пользователей</div><div class="fs-3 fw-bold">${st.total_users}</div></div></div>
      <div class="col-6 col-md-3"><div class="ft-card p-3"><div class="small text-secondary">Средний рейтинг</div><div class="fs-3 fw-bold text-warning">${st.avg_rating} ★</div></div></div>
    `;

    destroyCharts();
    const dailyCanvas = document.getElementById("chart-orders-daily") as HTMLCanvasElement | null;
    const statusCanvas = document.getElementById("chart-status-donut") as HTMLCanvasElement | null;

    if (dailyCanvas) {
      charts.push(
        new Chart(dailyCanvas, {
          type: "bar",
          data: {
            labels: st.orders_by_day.map((d) => d.date),
            datasets: [
              {
                label: "Заказов",
                data: st.orders_by_day.map((d) => d.count),
                backgroundColor: "#2563eb",
                borderRadius: 6,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
          },
        })
      );
    }

    if (statusCanvas) {
      const keys = Object.keys(st.by_status);
      const colors: Record<string, string> = {
        CREATED: "#64748b",
        ASSIGNED: "#06b6d4",
        IN_TRANSIT: "#2563eb",
        DELIVERED: "#10b981",
        CANCELLED: "#ef4444",
      };
      charts.push(
        new Chart(statusCanvas, {
          type: "doughnut",
          data: {
            labels: keys.map((k) => STATUS_META[k as OrderStatus]?.label || k),
            datasets: [
              {
                data: keys.map((k) => st.by_status[k]),
                backgroundColor: keys.map((k) => colors[k] || "#94a3b8"),
              },
            ],
          },
          options: { responsive: true, maintainAspectRatio: false },
        })
      );
    }

    document.getElementById("adm-couriers-load")!.innerHTML = `
      <h6 class="fw-bold mb-3">Нагрузка на курьеров</h6>
      <div class="table-responsive">
        <table class="table table-sm align-middle mb-0 small">
          <thead><tr><th>Курьер</th><th>Транспорт</th><th>Статус</th><th>Активных</th><th>Выполнено</th><th>Рейтинг</th></tr></thead>
          <tbody>
            ${st.couriers
              .map(
                (c) => `<tr>
                  <td class="fw-semibold">${escapeHtml(c.full_name)}</td>
                  <td>${escapeHtml(c.vehicle_type)}</td>
                  <td>${c.is_available ? `<span class="badge text-bg-success-subtle text-success">На линии</span>` : `<span class="badge text-bg-secondary">Офлайн</span>`}</td>
                  <td>${c.active_orders}</td>
                  <td>${c.completed_orders}</td>
                  <td class="text-warning fw-bold">${escapeHtml(c.rating)} ★</td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  };

  const loadOrders = async () => {
    const params: Record<string, string> = {};
    const q = (document.getElementById("adm-ord-search") as HTMLInputElement).value.trim();
    const s = (document.getElementById("adm-ord-status") as HTMLSelectElement).value;
    if (q) params.search = q;
    if (s) params.status = s;
    const { orders } = await api.adminOrders(params);

    document.getElementById("adm-orders-table")!.innerHTML = `
      <div class="ft-card overflow-hidden">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0 small">
            <thead class="table-light">
              <tr><th>Трек</th><th>Маршрут</th><th>Статус</th><th>Сумма</th><th>Назначить курьера</th><th>Действия</th></tr>
            </thead>
            <tbody>
              ${orders
                .map(
                  (o) => `<tr>
                    <td><a href="#/tracking?track=${encodeURIComponent(o.track_number)}" class="ft-track-code text-decoration-none">${escapeHtml(o.track_number)}</a></td>
                    <td style="max-width: 240px;"><div class="text-truncate">${escapeHtml(o.pickup_address)}</div><div class="text-secondary text-truncate">→ ${escapeHtml(o.delivery_address)}</div></td>
                    <td>${statusBadgeHtml(o.status)}</td>
                    <td class="fw-semibold text-nowrap">${formatMoney(o.total_cost)}</td>
                    <td>
                      ${
                        o.status === "DELIVERED" || o.status === "CANCELLED"
                          ? `<span class="text-secondary">${escapeHtml(o.courier_name || "Не назначен")}</span>`
                          : `<select class="form-select form-select-sm adm-assign-sel" data-id="${o.id}" style="min-width: 150px;">
                              <option value="">Не назначен</option>
                              ${courierOptions
                                .map((c) => `<option value="${c.user_id}" ${o.courier_id === c.user_id ? "selected" : ""}>${escapeHtml(c.full_name)}</option>`)
                                .join("")}
                            </select>`
                      }
                    </td>
                    <td class="text-nowrap">
                      ${o.status === "CREATED" || o.status === "ASSIGNED" ? `<button type="button" class="btn btn-sm btn-outline-danger adm-cancel-ord" data-id="${o.id}">Отменить</button>` : "—"}
                    </td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.querySelectorAll<HTMLSelectElement>(".adm-assign-sel").forEach((sel) => {
      sel.addEventListener("change", async () => {
        const val = sel.value ? Number(sel.value) : null;
        try {
          await api.adminUpdateOrder(Number(sel.dataset.id), { courier_id: val });
          showToast("Курьер успешно обновлён", "success");
          await Promise.all([loadOrders(), loadStats()]);
        } catch (err) {
          showToast(err instanceof Error ? err.message : "Ошибка назначения", "danger");
          await loadOrders();
        }
      });
    });

    document.querySelectorAll<HTMLButtonElement>(".adm-cancel-ord").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await api.cancelOrder(Number(btn.dataset.id), "Отменено администратором");
          showToast("Заказ отменён", "info");
          await loadOrders();
        } catch (err) {
          showToast(err instanceof Error ? err.message : "Ошибка", "danger");
        }
      });
    });
  };

  const loadUsers = async () => {
    const { users } = await api.adminUsers();
    document.getElementById("adm-users-table")!.innerHTML = `
      <div class="ft-card overflow-hidden">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0 small">
            <thead class="table-light">
              <tr><th>ID</th><th>ФИО / Email</th><th>Роль</th><th>Статус</th><th class="text-end">Действия</th></tr>
            </thead>
            <tbody>
              ${users
                .map(
                  (u) => `<tr>
                    <td>#${u.id}</td>
                    <td><div class="fw-semibold">${escapeHtml(u.full_name)}</div><div class="text-secondary">${escapeHtml(u.email)}</div></td>
                    <td>
                      <select class="form-select form-select-sm adm-role-sel" data-id="${u.id}" style="width: auto;">
                        ${["CLIENT", "COURIER", "ADMIN"]
                          .map((r) => `<option value="${r}" ${u.role === r ? "selected" : ""}>${r}</option>`)
                          .join("")}
                      </select>
                    </td>
                    <td>${u.is_active ? `<span class="badge text-bg-success-subtle text-success">Активен</span>` : `<span class="badge text-bg-danger-subtle text-danger">Заблокирован</span>`}</td>
                    <td class="text-end text-nowrap">
                      <button type="button" class="btn btn-sm btn-outline-secondary adm-resetpw-btn" data-id="${u.id}" data-email="${escapeHtml(u.email)}">Сброс пароля</button>
                      <button type="button" class="btn btn-sm ${u.is_active ? "btn-outline-danger" : "btn-outline-success"} adm-toggle-user" data-id="${u.id}" data-next="${!u.is_active}">
                        ${u.is_active ? "Заблокировать" : "Разблокировать"}
                      </button>
                    </td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.querySelectorAll<HTMLSelectElement>(".adm-role-sel").forEach((sel) => {
      sel.addEventListener("change", async () => {
        try {
          await api.adminUpdateUser(Number(sel.dataset.id), { role: sel.value });
          showToast("Роль обновлена", "success");
        } catch (err) {
          showToast(err instanceof Error ? err.message : "Ошибка", "danger");
        }
      });
    });

    document.querySelectorAll<HTMLButtonElement>(".adm-toggle-user").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const next = btn.dataset.next === "true";
        try {
          await api.adminUpdateUser(Number(btn.dataset.id), { is_active: next });
          showToast(next ? "Пользователь разблокирован" : "Пользователь заблокирован", "info");
          await loadUsers();
        } catch (err) {
          showToast(err instanceof Error ? err.message : "Ошибка", "danger");
        }
      });
    });

    document.querySelectorAll<HTMLButtonElement>(".adm-resetpw-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const pw = prompt(`Новый пароль (от 8 символов) для ${btn.dataset.email}:`);
        if (!pw) return;
        try {
          await api.adminUpdateUser(Number(btn.dataset.id), { reset_password: pw });
          showToast("Пароль обновлён", "success");
        } catch (err) {
          showToast(err instanceof Error ? err.message : "Ошибка сброса", "danger");
        }
      });
    });
  };

  const loadTariffs = async () => {
    const { tariffs } = await api.adminTariffs();
    document.getElementById("adm-tariffs-table")!.innerHTML = `
      <div class="ft-card overflow-hidden">
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0 small">
            <thead class="table-light"><tr><th>Тариф</th><th>База</th><th>За км</th><th>За кг</th><th>Статус</th><th></th></tr></thead>
            <tbody>
              ${tariffs
                .map(
                  (t) => `<tr>
                    <td class="fw-semibold">${escapeHtml(t.name)}</td>
                    <td>${formatMoney(t.base_price)}</td>
                    <td>${formatMoney(t.price_per_km)}</td>
                    <td>${formatMoney(t.price_per_kg)}</td>
                    <td>${t.is_active ? `<span class="badge text-bg-success-subtle text-success">Активен</span>` : `<span class="badge text-bg-secondary">Архив</span>`}</td>
                    <td class="text-end"><button type="button" class="btn btn-sm btn-outline-secondary adm-toggle-tar" data-id="${t.id}" data-next="${!t.is_active}">${t.is_active ? "Выключить" : "Включить"}</button></td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
    document.querySelectorAll<HTMLButtonElement>(".adm-toggle-tar").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await api.adminToggleTariff(Number(btn.dataset.id), btn.dataset.next === "true");
        await loadTariffs();
      });
    });
  };

  const loadAudit = async () => {
    const { audit_logs } = await api.adminAudit();
    document.getElementById("adm-audit-table")!.innerHTML = `
      <div class="ft-card overflow-hidden">
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0 small">
            <thead class="table-light"><tr><th>Время</th><th>Исполнитель</th><th>Событие</th><th>Объект</th></tr></thead>
            <tbody>
              ${audit_logs
                .map(
                  (l) => `<tr>
                    <td class="text-secondary text-nowrap">${formatDateTime(l.created_at)}</td>
                    <td>${escapeHtml(l.actor_email)}</td>
                    <td><code>${escapeHtml(l.action)}</code></td>
                    <td>${escapeHtml(l.entity_type)}${l.entity_id ? ` #${l.entity_id}` : ""}</td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  };

  const tabBtns = root.querySelectorAll<HTMLButtonElement>("#adm-tabs button");
  const tabDivs = {
    stats: document.getElementById("adm-tab-stats")!,
    orders: document.getElementById("adm-tab-orders")!,
    users: document.getElementById("adm-tab-users")!,
    tariffs: document.getElementById("adm-tab-tariffs")!,
    audit: document.getElementById("adm-tab-audit")!,
  };
  tabBtns.forEach((b) => {
    b.addEventListener("click", () => {
      const t = b.dataset.tab as keyof typeof tabDivs;
      tabBtns.forEach((x) => x.classList.toggle("active", x === b));
      Object.entries(tabDivs).forEach(([k, el]) => el.classList.toggle("d-none", k !== t));
      if (t === "orders") void loadOrders();
      if (t === "users") void loadUsers();
      if (t === "tariffs") void loadTariffs();
      if (t === "audit") void loadAudit();
    });
  });

  document.getElementById("adm-order-filter")?.addEventListener("submit", (e) => {
    e.preventDefault();
    void loadOrders();
  });

  document.getElementById("adm-tariff-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api.adminCreateTariff({
        name: (document.getElementById("tar-name") as HTMLInputElement).value.trim(),
        base_price: (document.getElementById("tar-base") as HTMLInputElement).value,
        price_per_km: (document.getElementById("tar-km") as HTMLInputElement).value,
        price_per_kg: (document.getElementById("tar-kg") as HTMLInputElement).value,
      });
      showToast("Тариф создан", "success");
      (document.getElementById("adm-tariff-form") as HTMLFormElement).reset();
      await loadTariffs();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка создания тарифа", "danger");
    }
  });

  document.getElementById("adm-add-user-btn")?.addEventListener("click", () => {
    const mh = document.getElementById("modal-container")!;
    mh.innerHTML = `
      <div class="modal fade show d-block" style="background: rgba(15,23,42,0.55);" tabindex="-1">
        <div class="modal-dialog modal-dialog-centered">
          <form id="new-user-form" class="modal-content">
            <div class="modal-header"><h5 class="modal-title fw-bold">Новый пользователь</h5><button type="button" class="btn-close" id="nu-close"></button></div>
            <div class="modal-body small">
              <div class="mb-2"><label class="form-label">ФИО *</label><input type="text" id="nu-name" class="form-control form-control-sm" required></div>
              <div class="mb-2"><label class="form-label">Email *</label><input type="email" id="nu-email" class="form-control form-control-sm" required></div>
              <div class="mb-2"><label class="form-label">Телефон</label><input type="text" id="nu-phone" class="form-control form-control-sm"></div>
              <div class="mb-2"><label class="form-label">Роль</label><select id="nu-role" class="form-select form-select-sm"><option value="CLIENT">CLIENT</option><option value="COURIER">COURIER</option><option value="ADMIN">ADMIN</option></select></div>
              <div><label class="form-label">Пароль (от 8 символов) *</label><input type="password" id="nu-pw" class="form-control form-control-sm" minlength="8" required></div>
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-outline-secondary btn-sm" id="nu-close-2">Отмена</button>
              <button type="submit" class="btn btn-primary btn-sm">Создать</button>
            </div>
          </form>
        </div>
      </div>`;
    const close = () => { mh.innerHTML = ""; };
    document.getElementById("nu-close")?.addEventListener("click", close);
    document.getElementById("nu-close-2")?.addEventListener("click", close);
    document.getElementById("new-user-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api.adminCreateUser({
          full_name: (document.getElementById("nu-name") as HTMLInputElement).value.trim(),
          email: (document.getElementById("nu-email") as HTMLInputElement).value.trim(),
          phone: (document.getElementById("nu-phone") as HTMLInputElement).value.trim(),
          role: (document.getElementById("nu-role") as HTMLSelectElement).value,
          password: (document.getElementById("nu-pw") as HTMLInputElement).value,
        });
        close();
        showToast("Пользователь создан", "success");
        await loadUsers();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Ошибка", "danger");
      }
    });
  });

  await loadStats();
  return destroyCharts;
}
