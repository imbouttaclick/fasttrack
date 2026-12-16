/**
 * FastTrack SPA Router & Views
 */
(() => {
  const STATUS_LABELS = {
    CREATED: { text: "Создан (в пуле)", badge: "bg-secondary" },
    ASSIGNED: { text: "Принят курьером", badge: "bg-info text-dark" },
    IN_TRANSIT: { text: "В пути", badge: "bg-warning text-dark" },
    DELIVERED: { text: "Доставлен", badge: "bg-success" },
    CANCELLED: { text: "Отменён", badge: "bg-danger" },
  };

  function escapeHtml(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function formatDate(iso) {
    if (!iso) return "—";
    try {
      return new Date(iso).toLocaleString("ru-RU");
    } catch {
      return escapeHtml(iso);
    }
  }

  function statusBadge(status) {
    const info = STATUS_LABELS[status] || { text: status, badge: "bg-secondary" };
    return `<span class="badge ${info.badge}">${escapeHtml(info.text)}</span>`;
  }

  function renderAlert(err) {
    let html = `<div class="alert alert-danger" role="alert"><strong>Ошибка:</strong> ${escapeHtml(err.message)}`;
    if (err.fields) {
      html += "<ul class='mb-0 mt-1 small'>";
      for (const [k, v] of Object.entries(err.fields)) {
        html += `<li><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</li>`;
      }
      html += "</ul>";
    }
    html += "</div>";
    return html;
  }

  function renderNav() {
    const user = Api.getCurrentUser();
    const navLinks = document.getElementById("nav-links");
    const navUser = document.getElementById("nav-user");
    const route = getRoute().path;

    const links = [
      { path: "/", label: "Главная" },
      { path: "/order", label: "Оформить заказ" },
      { path: "/tracking", label: "Отследить" },
    ];

    if (user) {
      if (user.role === "CLIENT") links.push({ path: "/cabinet", label: "Мои заказы" });
      if (user.role === "COURIER") links.push({ path: "/courier", label: "Кабинет курьера" });
      if (user.role === "ADMIN") links.push({ path: "/admin", label: "Панель администратора" });
    }

    navLinks.innerHTML = links
      .map(
        (l) =>
          `<li class="nav-item"><a class="nav-link ${route === l.path ? "active fw-semibold" : ""}" href="#${l.path}">${escapeHtml(l.label)}</a></li>`
      )
      .join("");

    if (user) {
      navUser.innerHTML = `
        <span class="text-white-50 small d-none d-md-inline">${escapeHtml(user.full_name || user.email)} (${escapeHtml(user.role)})</span>
        <button class="btn btn-outline-light btn-sm" id="btn-logout">Выйти</button>
      `;
      document.getElementById("btn-logout").addEventListener("click", () => {
        Api.clearSession();
        navigate("/");
      });
    } else {
      navUser.innerHTML = `<a class="btn btn-light btn-sm fw-semibold" href="#/auth">Войти / Регистрация</a>`;
    }
  }

  function getRoute() {
    const raw = (window.location.hash || "#/").slice(1);
    const [path, queryStr] = raw.split("?");
    return {
      path: path || "/",
      params: new URLSearchParams(queryStr || ""),
    };
  }

  function navigate(hashPath) {
    window.location.hash = `#${hashPath}`;
  }

  // ==================== 1. ГЛАВНАЯ СТРАНИЦА ====================
  function renderHome(root) {
    root.innerHTML = `
      <section class="hero-card p-4 p-md-5 mb-4 shadow-sm">
        <div class="row align-items-center g-4">
          <div class="col-lg-7">
            <span class="badge bg-light text-primary mb-2">Экспресс-доставка по городу</span>
            <h1 class="display-6 fw-bold mb-3">Быстрая курьерская доставка и трекинг отправлений FastTrack</h1>
            <p class="lead mb-4 opacity-90">
              Оформляйте заявки за минуту без обязательной регистрации, рассчитывайте расстояние и стоимость по карте в реальном времени и отслеживайте статус по трек-номеру.
            </p>
            <div class="d-flex flex-wrap gap-2">
              <a href="#/order" class="btn btn-light btn-lg fw-semibold text-primary">Оформить заказ</a>
              <a href="#/auth" class="btn btn-outline-light btn-lg">Личный кабинет</a>
            </div>
          </div>
          <div class="col-lg-5">
            <div class="card text-dark shadow border-0">
              <div class="card-body p-4">
                <h5 class="card-title fw-bold mb-3">Отследить отправление</h5>
                <form id="home-track-form">
                  <label class="form-label small text-muted" for="home-track-input">Введите трек-номер</label>
                  <div class="input-group mb-2">
                    <input type="text" id="home-track-input" class="form-control" placeholder="FT-20261215-DEMO01" required maxlength="32">
                    <button class="btn btn-primary" type="submit">Найти</button>
                  </div>
                  <div class="form-text">
                    Примеры: <a href="#/tracking?track=FT-20261215-DEMO01">FT-20261215-DEMO01</a>,
                    <a href="#/tracking?track=FT-20261215-DEMO02">FT-20261215-DEMO02</a>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div class="row g-3">
        <div class="col-md-4">
          <div class="stat-card p-4 h-100">
            <h5 class="fw-bold">Онлайн-калькулятор</h5>
            <p class="text-muted mb-0">Автоматический расчёт маршрута по Яндекс.Картам и точной стоимости до подтверждения заявки.</p>
          </div>
        </div>
        <div class="col-md-4">
          <div class="stat-card p-4 h-100">
            <h5 class="fw-bold">Пул заказов курьеров</h5>
            <p class="text-muted mb-0">Транзакционное взятие свободного заказа в работу без конфликтов и дублирования назначений.</p>
          </div>
        </div>
        <div class="col-md-4">
          <div class="stat-card p-4 h-100">
            <h5 class="fw-bold">Безопасность и аудит</h5>
            <p class="text-muted mb-0">Хеширование паролей Argon2id, JWT-токены с TTL, ролевой доступ, защита от IDOR/SQLi/XSS и ФЗ-152.</p>
          </div>
        </div>
      </div>
    `;

    document.getElementById("home-track-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const val = document.getElementById("home-track-input").value.trim();
      if (val) navigate(`/tracking?track=${encodeURIComponent(val)}`);
    });
  }

  // ==================== 2. ОФОРМЛЕНИЕ ЗАКАЗА И КАЛЬКУЛЯТОР ====================
  function renderOrderForm(root) {
    const user = Api.getCurrentUser();
    const idempotencyKey = (crypto.randomUUID ? crypto.randomUUID() : `idem_${Date.now()}_${Math.random()}`);

    root.innerHTML = `
      <div class="row justify-content-center">
        <div class="col-lg-8">
          <div class="card shadow-sm border-0">
            <div class="card-body p-4">
              <div class="d-flex justify-content-between align-items-center mb-3">
                <h2 class="h4 fw-bold mb-0">Оформление заявки на доставку</h2>
                <span class="badge bg-info text-dark">${user ? "Клиент: " + escapeHtml(user.email) : "Гостевой режим"}</span>
              </div>
              <div id="order-alert"></div>
              <form id="order-form" novalidate>
                <div class="row g-3">
                  <div class="col-md-6">
                    <label class="form-label" for="pickup_address">Адрес отправления *</label>
                    <input type="text" class="form-control" id="pickup_address" required minlength="3" maxlength="300"
                           placeholder="г. Киров, ул. Московская, д. 36">
                  </div>
                  <div class="col-md-6">
                    <label class="form-label" for="delivery_address">Адрес доставки *</label>
                    <input type="text" class="form-control" id="delivery_address" required minlength="3" maxlength="300"
                           placeholder="г. Киров, ул. Воровского, д. 71">
                  </div>
                  <div class="col-md-6">
                    <label class="form-label" for="sender_contact">Контакт отправителя *</label>
                    <input type="text" class="form-control" id="sender_contact" required minlength="3" maxlength="150"
                           value="${user ? escapeHtml((user.full_name || "") + (user.phone ? ", " + user.phone : "")) : ""}"
                           placeholder="Иван Петров, +79001234567">
                  </div>
                  <div class="col-md-6">
                    <label class="form-label" for="recipient_contact">Контакт получателя *</label>
                    <input type="text" class="form-control" id="recipient_contact" required minlength="3" maxlength="150"
                           placeholder="Анна Сидорова, +79007654321">
                  </div>
                  <div class="col-md-4">
                    <label class="form-label" for="weight_kg">Вес груза (кг) *</label>
                    <input type="number" step="0.1" min="0.1" max="500" class="form-control" id="weight_kg" value="1.5" required>
                  </div>
                  <div class="col-md-8 d-flex align-items-end">
                    <div class="form-check mb-2">
                      <input class="form-check-input" type="checkbox" id="pay_online">
                      <label class="form-check-label" for="pay_online">
                        Оплатить онлайн сразу через ЮKassa (демо-сессия)
                      </label>
                    </div>
                  </div>
                </div>

                <div id="calc-preview" class="alert alert-light border mt-3 d-none"></div>

                <div class="d-flex flex-wrap gap-2 mt-4">
                  <button type="button" class="btn btn-outline-primary" id="btn-calc">Рассчитать стоимость</button>
                  <button type="submit" class="btn btn-primary" id="btn-submit-order">Подтвердить заказ</button>
                </div>
              </form>
              <div id="order-result" class="mt-4 d-none"></div>
            </div>
          </div>
        </div>
      </div>
    `;

    const alertBox = document.getElementById("order-alert");
    const calcBox = document.getElementById("calc-preview");
    const resBox = document.getElementById("order-result");

    async function doCalculate() {
      alertBox.innerHTML = "";
      const pickup = document.getElementById("pickup_address").value.trim();
      const delivery = document.getElementById("delivery_address").value.trim();
      const weight = document.getElementById("weight_kg").value;
      try {
        const data = await Api.post("/api/orders/calculate", {
          pickup_address: pickup,
          delivery_address: delivery,
          weight_kg: weight,
        });
        calcBox.classList.remove("d-none");
        calcBox.innerHTML = `
          <div class="d-flex flex-wrap justify-content-between align-items-center gap-2">
            <div>
              <strong>Расчёт по тарифу «${escapeHtml(data.tariff.name)}»:</strong>
              расстояние <strong>${escapeHtml(data.distance_km)} км</strong>, ориентировочно ${escapeHtml(data.eta_minutes)} мин.
            </div>
            <div class="fs-5 fw-bold text-primary">${escapeHtml(data.total_cost)} ₽</div>
          </div>
        `;
      } catch (err) {
        alertBox.innerHTML = renderAlert(err);
      }
    }

    document.getElementById("btn-calc").addEventListener("click", doCalculate);

    document.getElementById("order-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      alertBox.innerHTML = "";
      const btn = document.getElementById("btn-submit-order");
      btn.disabled = true;
      btn.textContent = "Оформление...";
      try {
        const data = await Api.post(
          "/api/orders",
          {
            pickup_address: document.getElementById("pickup_address").value.trim(),
            delivery_address: document.getElementById("delivery_address").value.trim(),
            sender_contact: document.getElementById("sender_contact").value.trim(),
            recipient_contact: document.getElementById("recipient_contact").value.trim(),
            weight_kg: document.getElementById("weight_kg").value,
            pay_online: document.getElementById("pay_online").checked,
          },
          { "Idempotency-Key": idempotencyKey }
        );
        const o = data.order;
        resBox.classList.remove("d-none");
        resBox.innerHTML = `
          <div class="alert alert-success">
            <h5 class="alert-heading fw-bold">Заказ успешно создан!</h5>
            <p class="mb-2">Трек-номер для отслеживания: <span class="track-badge">${escapeHtml(o.track_number)}</span></p>
            <p class="mb-2">Итоговая стоимость: <strong>${escapeHtml(o.total_cost)} ₽</strong> (${escapeHtml(o.distance_km)} км)</p>
            <a class="btn btn-sm btn-success" href="#/tracking?track=${encodeURIComponent(o.track_number)}">Перейти к отслеживанию</a>
          </div>
        `;
      } catch (err) {
        alertBox.innerHTML = renderAlert(err);
      } finally {
        btn.disabled = false;
        btn.textContent = "Подтвердить заказ";
      }
    });
  }

  // ==================== 3. ПУБЛИЧНЫЙ ТРЕКИНГ ====================
  async function renderTracking(root, params) {
    const initialTrack = params.get("track") || "";
    root.innerHTML = `
      <div class="row justify-content-center">
        <div class="col-lg-8">
          <div class="card shadow-sm border-0 mb-4">
            <div class="card-body p-4">
              <h2 class="h4 fw-bold mb-3">Публичное отслеживание отправления</h2>
              <form id="track-form" class="row g-2">
                <div class="col-sm-9">
                  <input type="text" id="track-input" class="form-control" value="${escapeHtml(initialTrack)}"
                         placeholder="Введите трек-номер (например, FT-20261215-DEMO01)" required maxlength="32">
                </div>
                <div class="col-sm-3 d-grid">
                  <button type="submit" class="btn btn-primary">Отследить</button>
                </div>
              </form>
            </div>
          </div>
          <div id="track-result"></div>
        </div>
      </div>
    `;

    const resBox = document.getElementById("track-result");

    async function loadTrack(trackNum) {
      if (!trackNum) return;
      resBox.innerHTML = `<div class="text-center py-4 text-muted">Поиск отправления...</div>`;
      try {
        const d = await Api.get(`/api/tracking/${encodeURIComponent(trackNum)}`);
        const timeline = (d.history || [])
          .map(
            (h) => `
            <div class="timeline-item">
              <span class="timeline-dot"></span>
              <div class="d-flex justify-content-between flex-wrap gap-2">
                <strong>${statusBadge(h.status)}</strong>
                <small class="text-muted">${formatDate(h.created_at)}</small>
              </div>
              <div class="small text-secondary mt-1">${escapeHtml(h.comment)}</div>
            </div>
          `
          )
          .join("");

        resBox.innerHTML = `
          <div class="card shadow-sm border-0">
            <div class="card-body p-4">
              <div class="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
                <div>
                  <div class="text-muted small">Трек-номер</div>
                  <span class="track-badge fs-6">${escapeHtml(d.track_number)}</span>
                </div>
                <div>${statusBadge(d.status)}</div>
              </div>
              <div class="row g-3 small mb-4">
                <div class="col-md-6"><strong>Откуда:</strong> ${escapeHtml(d.pickup_address)}</div>
                <div class="col-md-6"><strong>Куда:</strong> ${escapeHtml(d.delivery_address)}</div>
                <div class="col-md-4"><strong>Расстояние:</strong> ${escapeHtml(d.distance_km)} км</div>
                <div class="col-md-4"><strong>Вес:</strong> ${escapeHtml(d.weight_kg)} кг</div>
                <div class="col-md-4"><strong>Стоимость:</strong> ${escapeHtml(d.total_cost)} ₽</div>
              </div>
              <h6 class="fw-bold mb-3">История статусов</h6>
              <div>${timeline || '<p class="text-muted mb-0">Событий пока нет.</p>'}</div>
            </div>
          </div>
        `;
      } catch (err) {
        resBox.innerHTML = renderAlert(err);
      }
    }

    document.getElementById("track-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const val = document.getElementById("track-input").value.trim();
      if (val) {
        window.history.replaceState(null, "", `#/tracking?track=${encodeURIComponent(val)}`);
        loadTrack(val);
      }
    });

    if (initialTrack) {
      loadTrack(initialTrack);
    }
  }

  // ==================== 4. ВХОД И РЕГИСТРАЦИЯ ====================
  function renderAuth(root) {
    root.innerHTML = `
      <div class="row justify-content-center g-4">
        <div class="col-md-5">
          <div class="card shadow-sm border-0 h-100">
            <div class="card-body p-4">
              <h3 class="h5 fw-bold mb-3">Вход в систему</h3>
              <div id="login-alert"></div>
              <form id="login-form">
                <div class="mb-3">
                  <label class="form-label" for="login-email">Email</label>
                  <input type="email" class="form-control" id="login-email" required>
                </div>
                <div class="mb-3">
                  <label class="form-label" for="login-pass">Пароль</label>
                  <input type="password" class="form-control" id="login-pass" required>
                </div>
                <button type="submit" class="btn btn-primary w-100">Войти</button>
              </form>
              <hr>
              <div class="small text-muted">
                <div class="fw-semibold mb-1">Демо-учётки для проверки:</div>
                <div>Клиент: <code>client1@fasttrack.local</code> / <code>Client123!</code></div>
                <div>Курьер: <code>courier1@fasttrack.local</code> / <code>Courier123!</code></div>
                <div>Админ: <code>admin@fasttrack.local</code> / <code>Admin123!</code></div>
              </div>
            </div>
          </div>
        </div>
        <div class="col-md-5">
          <div class="card shadow-sm border-0 h-100">
            <div class="card-body p-4">
              <h3 class="h5 fw-bold mb-3">Регистрация клиента</h3>
              <div id="reg-alert"></div>
              <form id="reg-form">
                <div class="mb-2">
                  <label class="form-label" for="reg-name">ФИО *</label>
                  <input type="text" class="form-control" id="reg-name" required maxlength="150">
                </div>
                <div class="mb-2">
                  <label class="form-label" for="reg-email">Email *</label>
                  <input type="email" class="form-control" id="reg-email" required maxlength="254">
                </div>
                <div class="mb-2">
                  <label class="form-label" for="reg-phone">Телефон</label>
                  <input type="text" class="form-control" id="reg-phone" placeholder="+79001112233">
                </div>
                <div class="mb-3">
                  <label class="form-label" for="reg-pass">Пароль (от 8 символов) *</label>
                  <input type="password" class="form-control" id="reg-pass" required minlength="8">
                </div>
                <button type="submit" class="btn btn-outline-primary w-100">Создать аккаунт</button>
              </form>
            </div>
          </div>
        </div>
      </div>
    `;

    function redirectByRole(user) {
      if (user.role === "ADMIN") navigate("/admin");
      else if (user.role === "COURIER") navigate("/courier");
      else navigate("/cabinet");
    }

    document.getElementById("login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const box = document.getElementById("login-alert");
      box.innerHTML = "";
      try {
        const data = await Api.post("/api/auth/login", {
          email: document.getElementById("login-email").value.trim(),
          password: document.getElementById("login-pass").value,
        });
        Api.setSession(data);
        redirectByRole(data.user);
      } catch (err) {
        box.innerHTML = renderAlert(err);
      }
    });

    document.getElementById("reg-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const box = document.getElementById("reg-alert");
      box.innerHTML = "";
      try {
        const data = await Api.post("/api/auth/register", {
          full_name: document.getElementById("reg-name").value.trim(),
          email: document.getElementById("reg-email").value.trim(),
          phone: document.getElementById("reg-phone").value.trim(),
          password: document.getElementById("reg-pass").value,
        });
        Api.setSession(data);
        redirectByRole(data.user);
      } catch (err) {
        box.innerHTML = renderAlert(err);
      }
    });
  }

  // ==================== 5. ЛИЧНЫЙ КАБИНЕТ КЛИЕНТА ====================
  async function renderClientCabinet(root) {
    const user = Api.getCurrentUser();
    if (!user) return navigate("/auth");

    root.innerHTML = `
      <div class="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
        <h2 class="h4 fw-bold mb-0">Личный кабинет клиента</h2>
        <div class="d-flex gap-2">
          <a href="#/order" class="btn btn-primary btn-sm">+ Новый заказ</a>
          <button class="btn btn-outline-danger btn-sm" id="btn-erase-pdn">Удалить аккаунт и ПДн</button>
        </div>
      </div>
      <div id="cab-alert"></div>
      <div class="card shadow-sm border-0 mb-4">
        <div class="card-body">
          <div class="row g-2 mb-3">
            <div class="col-md-5">
              <input type="text" class="form-control form-control-sm" id="cab-search" placeholder="Поиск по трек-номеру...">
            </div>
            <div class="col-md-4">
              <select class="form-select form-select-sm" id="cab-status">
                <option value="">Все статусы</option>
                <option value="CREATED">Создан</option>
                <option value="ASSIGNED">Принят курьером</option>
                <option value="IN_TRANSIT">В пути</option>
                <option value="DELIVERED">Доставлен</option>
                <option value="CANCELLED">Отменён</option>
              </select>
            </div>
            <div class="col-md-3 d-grid">
              <button class="btn btn-outline-secondary btn-sm" id="cab-filter-btn">Применить</button>
            </div>
          </div>
          <div id="cab-orders-wrap">Загрузка заказов...</div>
        </div>
      </div>
    `;

    const alertBox = document.getElementById("cab-alert");
    const wrap = document.getElementById("cab-orders-wrap");

    async function loadOrders() {
      const track = document.getElementById("cab-search").value.trim();
      const status = document.getElementById("cab-status").value;
      const qs = new URLSearchParams();
      if (track) qs.set("track", track);
      if (status) qs.set("status", status);
      try {
        const data = await Api.get(`/api/orders?${qs.toString()}`);
        if (!data.orders.length) {
          wrap.innerHTML = `<p class="text-muted mb-0">Заказы не найдены.</p>`;
          return;
        }
        wrap.innerHTML = `
          <div class="table-responsive">
            <table class="table table-hover align-middle mb-0 small">
              <thead class="table-light">
                <tr>
                  <th>Трек-номер</th>
                  <th>Маршрут</th>
                  <th>Сумма</th>
                  <th>Статус</th>
                  <th>Действия</th>
                </tr>
              </thead>
              <tbody>
                ${data.orders
                  .map(
                    (o) => `
                  <tr>
                    <td><a class="track-badge text-decoration-none" href="#/tracking?track=${encodeURIComponent(o.track_number)}">${escapeHtml(o.track_number)}</a></td>
                    <td>${escapeHtml(o.pickup_address)} → ${escapeHtml(o.delivery_address)}</td>
                    <td class="fw-semibold text-nowrap">${escapeHtml(o.total_cost)} ₽</td>
                    <td>${statusBadge(o.status)}</td>
                    <td class="text-nowrap">
                      ${!o.is_paid && o.status !== "CANCELLED" ? `<button class="btn btn-sm btn-success me-1 btn-pay" data-id="${o.id}">Оплатить</button>` : `<span class="badge bg-light text-success border me-1">Оплачено</span>`}
                      ${o.status === "CREATED" ? `<button class="btn btn-sm btn-outline-danger btn-cancel" data-id="${o.id}">Отменить</button>` : ""}
                      ${o.status === "DELIVERED" && !o.has_review ? `<button class="btn btn-sm btn-outline-primary btn-review" data-id="${o.id}">Отзыв</button>` : ""}
                    </td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        `;

        wrap.querySelectorAll(".btn-pay").forEach((b) =>
          b.addEventListener("click", async () => {
            try {
              await Api.post(`/api/orders/${b.dataset.id}/pay`, {});
              loadOrders();
            } catch (err) {
              alertBox.innerHTML = renderAlert(err);
            }
          })
        );

        wrap.querySelectorAll(".btn-cancel").forEach((b) =>
          b.addEventListener("click", async () => {
            try {
              await Api.patch(`/api/orders/${b.dataset.id}`, { status: "CANCELLED" });
              loadOrders();
            } catch (err) {
              alertBox.innerHTML = renderAlert(err);
            }
          })
        );

        wrap.querySelectorAll(".btn-review").forEach((b) =>
          b.addEventListener("click", async () => {
            const rating = prompt("Оцените доставку от 1 до 5:", "5");
            if (!rating) return;
            const comment = prompt("Комментарий о работе курьера:", "Отличная доставка!") || "";
            try {
              await Api.post(`/api/orders/${b.dataset.id}/review`, { rating: Number(rating), comment });
              loadOrders();
            } catch (err) {
              alertBox.innerHTML = renderAlert(err);
            }
          })
        );
      } catch (err) {
        alertBox.innerHTML = renderAlert(err);
      }
    }

    document.getElementById("cab-filter-btn").addEventListener("click", loadOrders);
    document.getElementById("btn-erase-pdn").addEventListener("click", async () => {
      if (!confirm("Обезличить персональные данные и деактивировать учётную запись (152-ФЗ)?")) return;
      try {
        await Api.del("/api/auth/me");
        Api.clearSession();
        navigate("/");
      } catch (err) {
        alertBox.innerHTML = renderAlert(err);
      }
    });

    loadOrders();
  }

  // ==================== 6. КАБИНЕТ КУРЬЕРА ====================
  async function renderCourierCabinet(root) {
    const user = Api.getCurrentUser();
    if (!user || user.role !== "COURIER") return navigate("/auth");

    root.innerHTML = `
      <div class="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
        <h2 class="h4 fw-bold mb-0">Личный кабинет курьера</h2>
        <div id="courier-meta" class="small text-muted">Загрузка профиля...</div>
      </div>
      <div id="courier-alert"></div>
      <div class="row g-4">
        <div class="col-lg-6">
          <div class="card shadow-sm border-0 h-100">
            <div class="card-body">
              <h5 class="fw-bold mb-3">Пул свободных заказов</h5>
              <div id="courier-pool">Загрузка...</div>
            </div>
          </div>
        </div>
        <div class="col-lg-6">
          <div class="card shadow-sm border-0 h-100">
            <div class="card-body">
              <h5 class="fw-bold mb-3">Мои доставки</h5>
              <div id="courier-my">Загрузка...</div>
            </div>
          </div>
        </div>
      </div>
    `;

    const alertBox = document.getElementById("courier-alert");

    async function loadCourier() {
      try {
        const [poolData, myData] = await Promise.all([
          Api.get("/api/courier/orders/available"),
          Api.get("/api/courier/orders/my"),
        ]);
        document.getElementById("courier-meta").innerHTML = `
          Рейтинг: <strong class="text-primary">${escapeHtml(myData.profile.rating)} ★</strong> •
          Выполнено доставок: <strong>${escapeHtml(myData.profile.completed_orders)}</strong>
        `;

        const poolEl = document.getElementById("courier-pool");
        if (!poolData.orders.length) {
          poolEl.innerHTML = `<p class="text-muted mb-0">Свободных заказов сейчас нет.</p>`;
        } else {
          poolEl.innerHTML = poolData.orders
            .map(
              (o) => `
            <div class="border rounded p-3 mb-2">
              <div class="d-flex justify-content-between align-items-center mb-1">
                <span class="track-badge">${escapeHtml(o.track_number)}</span>
                <strong class="text-primary">${escapeHtml(o.total_cost)} ₽</strong>
              </div>
              <div class="small mb-2">${escapeHtml(o.pickup_address)} → ${escapeHtml(o.delivery_address)} (${escapeHtml(o.distance_km)} км, ${escapeHtml(o.weight_kg)} кг)</div>
              <button class="btn btn-sm btn-primary btn-take" data-id="${o.id}">Взять в работу</button>
            </div>
          `
            )
            .join("");

          poolEl.querySelectorAll(".btn-take").forEach((btn) =>
            btn.addEventListener("click", async () => {
              alertBox.innerHTML = "";
              try {
                await Api.post(`/api/courier/orders/${btn.dataset.id}/take`, {});
                loadCourier();
              } catch (err) {
                alertBox.innerHTML = renderAlert(err);
              }
            })
          );
        }

        const myEl = document.getElementById("courier-my");
        if (!myData.orders.length) {
          myEl.innerHTML = `<p class="text-muted mb-0">У вас пока нет принятых доставок.</p>`;
        } else {
          myEl.innerHTML = myData.orders
            .map(
              (o) => `
            <div class="border rounded p-3 mb-2">
              <div class="d-flex justify-content-between align-items-center mb-1">
                <span class="track-badge">${escapeHtml(o.track_number)}</span>
                ${statusBadge(o.status)}
              </div>
              <div class="small mb-2">${escapeHtml(o.pickup_address)} → ${escapeHtml(o.delivery_address)}</div>
              <div class="d-flex gap-2">
                ${o.status === "ASSIGNED" ? `<button class="btn btn-sm btn-warning btn-st" data-id="${o.id}" data-st="IN_TRANSIT">Отметить «В пути»</button>` : ""}
                ${o.status === "IN_TRANSIT" ? `<button class="btn btn-sm btn-success btn-st" data-id="${o.id}" data-st="DELIVERED">Отметить «Доставлен»</button>` : ""}
              </div>
            </div>
          `
            )
            .join("");

          myEl.querySelectorAll(".btn-st").forEach((btn) =>
            btn.addEventListener("click", async () => {
              alertBox.innerHTML = "";
              try {
                await Api.patch(`/api/courier/orders/${btn.dataset.id}/status`, {
                  status: btn.dataset.st,
                });
                loadCourier();
              } catch (err) {
                alertBox.innerHTML = renderAlert(err);
              }
            })
          );
        }
      } catch (err) {
        alertBox.innerHTML = renderAlert(err);
      }
    }

    loadCourier();
  }

  // ==================== 7. ПАНЕЛЬ АДМИНИСТРАТОРА ====================
  async function renderAdminPanel(root) {
    const user = Api.getCurrentUser();
    if (!user || user.role !== "ADMIN") return navigate("/auth");

    root.innerHTML = `
      <h2 class="h4 fw-bold mb-3">Панель администратора и аналитика</h2>
      <div id="admin-alert"></div>
      <div id="admin-stats" class="row g-3 mb-4"></div>

      <div class="card shadow-sm border-0 mb-4">
        <div class="card-body">
          <h5 class="fw-bold mb-3">Заказы и назначение курьеров</h5>
          <div id="admin-orders">Загрузка...</div>
        </div>
      </div>

      <div class="row g-4 mb-4">
        <div class="col-lg-6">
          <div class="card shadow-sm border-0 h-100">
            <div class="card-body">
              <h5 class="fw-bold mb-3">Тарифы доставки</h5>
              <form id="tariff-form" class="row g-2 mb-3">
                <div class="col-12">
                  <input type="text" class="form-control form-control-sm" id="t-name" placeholder="Название тарифа" required>
                </div>
                <div class="col-4">
                  <input type="number" step="0.01" class="form-control form-control-sm" id="t-base" placeholder="База ₽" required>
                </div>
                <div class="col-4">
                  <input type="number" step="0.01" class="form-control form-control-sm" id="t-km" placeholder="₽/км" required>
                </div>
                <div class="col-4">
                  <input type="number" step="0.01" class="form-control form-control-sm" id="t-kg" placeholder="₽/кг" required>
                </div>
                <div class="col-12 d-grid">
                  <button type="submit" class="btn btn-primary btn-sm">Активировать новый тариф</button>
                </div>
              </form>
              <div id="admin-tariffs"></div>
            </div>
          </div>
        </div>
        <div class="col-lg-6">
          <div class="card shadow-sm border-0 h-100">
            <div class="card-body">
              <h5 class="fw-bold mb-3">Пользователи системы</h5>
              <div id="admin-users"></div>
            </div>
          </div>
        </div>
      </div>

      <div class="card shadow-sm border-0">
        <div class="card-body">
          <h5 class="fw-bold mb-3">Журнал действий и безопасности (audit_logs)</h5>
          <div id="admin-audit">Загрузка...</div>
        </div>
      </div>
    `;

    const alertBox = document.getElementById("admin-alert");

    async function loadAdmin() {
      try {
        const [stats, orders, users, tariffs, audit] = await Promise.all([
          Api.get("/api/admin/stats"),
          Api.get("/api/admin/orders"),
          Api.get("/api/admin/users"),
          Api.get("/api/admin/tariffs"),
          Api.get("/api/admin/audit"),
        ]);

        document.getElementById("admin-stats").innerHTML = `
          <div class="col-6 col-md-3"><div class="stat-card p-3"><div class="small text-muted">Всего заказов</div><div class="fs-4 fw-bold">${escapeHtml(stats.total_orders)}</div></div></div>
          <div class="col-6 col-md-3"><div class="stat-card p-3"><div class="small text-muted">Выручка (ЮKassa)</div><div class="fs-4 fw-bold text-success">${escapeHtml(stats.revenue)} ₽</div></div></div>
          <div class="col-6 col-md-3"><div class="stat-card p-3"><div class="small text-muted">Пользователей</div><div class="fs-4 fw-bold">${escapeHtml(stats.total_users)}</div></div></div>
          <div class="col-6 col-md-3"><div class="stat-card p-3"><div class="small text-muted">Курьеров</div><div class="fs-4 fw-bold">${escapeHtml(stats.couriers.length)}</div></div></div>
        `;

        document.getElementById("admin-orders").innerHTML = `
          <div class="table-responsive">
            <table class="table table-sm align-middle mb-0 small">
              <thead><tr><th>Трек</th><th>Маршрут</th><th>Сумма</th><th>Курьер</th><th>Статус</th></tr></thead>
              <tbody>
                ${orders.orders
                  .map(
                    (o) => `
                  <tr>
                    <td><span class="track-badge">${escapeHtml(o.track_number)}</span></td>
                    <td>${escapeHtml(o.pickup_address)} → ${escapeHtml(o.delivery_address)}</td>
                    <td>${escapeHtml(o.total_cost)} ₽</td>
                    <td>${escapeHtml(o.courier_name || "Не назначен")}</td>
                    <td>${statusBadge(o.status)}</td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        `;

        document.getElementById("admin-tariffs").innerHTML = tariffs.tariffs
          .map(
            (t) => `
          <div class="d-flex justify-content-between align-items-center border-bottom py-1 small">
            <span><strong>${escapeHtml(t.name)}</strong> (${escapeHtml(t.base_price)} + ${escapeHtml(t.price_per_km)}/км + ${escapeHtml(t.price_per_kg)}/кг)</span>
            ${t.is_active ? '<span class="badge bg-success">Активен</span>' : '<span class="badge bg-light text-muted">Архив</span>'}
          </div>
        `
          )
          .join("");

        const usersEl = document.getElementById("admin-users");
        usersEl.innerHTML = users.users
          .map(
            (u) => `
          <div class="d-flex justify-content-between align-items-center border-bottom py-2 small gap-2">
            <div>
              <div class="fw-semibold">${escapeHtml(u.full_name)} <span class="badge bg-secondary">${escapeHtml(u.role)}</span></div>
              <div class="text-muted">${escapeHtml(u.email)}</div>
            </div>
            <button class="btn btn-sm ${u.is_active ? "btn-outline-danger" : "btn-outline-success"} btn-toggle-user"
                    data-id="${u.id}" data-active="${u.is_active ? "1" : "0"}">
              ${u.is_active ? "Заблокировать" : "Разблокировать"}
            </button>
          </div>
        `
          )
          .join("");

        usersEl.querySelectorAll(".btn-toggle-user").forEach((b) =>
          b.addEventListener("click", async () => {
            try {
              await Api.patch(`/api/admin/users/${b.dataset.id}`, {
                is_active: b.dataset.active !== "1",
              });
              loadAdmin();
            } catch (err) {
              alertBox.innerHTML = renderAlert(err);
            }
          })
        );

        document.getElementById("admin-audit").innerHTML = `
          <div class="table-responsive">
            <table class="table table-sm mb-0 small">
              <thead><tr><th>Время</th><th>Исполнитель</th><th>Действие</th><th>Объект</th></tr></thead>
              <tbody>
                ${audit.audit_logs
                  .slice(0, 15)
                  .map(
                    (a) => `
                  <tr>
                    <td class="text-nowrap">${formatDate(a.created_at)}</td>
                    <td>${escapeHtml(a.actor_email)}</td>
                    <td><code>${escapeHtml(a.action)}</code></td>
                    <td>${escapeHtml(a.entity_type)} #${escapeHtml(a.entity_id ?? "—")}</td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        `;
      } catch (err) {
        alertBox.innerHTML = renderAlert(err);
      }
    }

    document.getElementById("tariff-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      alertBox.innerHTML = "";
      try {
        await Api.post("/api/admin/tariffs", {
          name: document.getElementById("t-name").value.trim(),
          base_price: document.getElementById("t-base").value,
          price_per_km: document.getElementById("t-km").value,
          price_per_kg: document.getElementById("t-kg").value,
        });
        e.target.reset();
        loadAdmin();
      } catch (err) {
        alertBox.innerHTML = renderAlert(err);
      }
    });

    loadAdmin();
  }

  function router() {
    renderNav();
    const root = document.getElementById("app-root");
    const { path, params } = getRoute();

    if (path === "/") return renderHome(root);
    if (path === "/order") return renderOrderForm(root);
    if (path === "/tracking") return renderTracking(root, params);
    if (path === "/auth") return renderAuth(root);
    if (path === "/cabinet") return renderClientCabinet(root);
    if (path === "/courier") return renderCourierCabinet(root);
    if (path === "/admin") return renderAdminPanel(root);

    root.innerHTML = `<div class="alert alert-warning">Страница не найдена. <a href="#/">На главную</a></div>`;
  }

  window.addEventListener("hashchange", router);
  window.addEventListener("DOMContentLoaded", router);
})();
