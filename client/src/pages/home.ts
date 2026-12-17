import { api, authStore } from "../api";
import { escapeHtml, formatMoney } from "../ui/format";
import { showToast } from "../ui/toast";

export async function renderHome(
  root: HTMLElement,
  navigate: (hash: string) => void,
  onAuthChange: () => void
): Promise<void> {
  let tariffsHtml = `<div class="col-12 text-secondary small">Загрузка тарифов...</div>`;
  try {
    const res = await api.getTariffs();
    tariffsHtml = res.tariffs
      .map(
        (t) => `
      <div class="col-md-4">
        <div class="ft-card ft-card-hover p-3 h-100 d-flex flex-column justify-content-between">
          <div>
            <div class="d-flex justify-content-between align-items-center mb-2">
              <span class="fw-bold fs-5">${escapeHtml(t.name)}</span>
              <span class="badge text-bg-primary-subtle text-primary rounded-pill">Активный</span>
            </div>
            <div class="text-secondary small mb-3">
              Базовая подача: <strong>${formatMoney(t.base_price)}</strong><br>
              За каждый км: <strong>${formatMoney(t.price_per_km)}</strong> • За кг: <strong>${formatMoney(t.price_per_kg)}</strong>
            </div>
          </div>
          <a href="#/order?tariff=${t.id}" class="btn btn-outline-primary btn-sm w-100">
            Рассчитать по тарифу
          </a>
        </div>
      </div>`
      )
      .join("");
  } catch {
    tariffsHtml = `<div class="col-12"><div class="alert alert-warning mb-0">Не удалось загрузить тарифы. Попробуйте обновить страницу.</div></div>`;
  }

  root.innerHTML = `
    <section class="ft-hero p-4 p-lg-5 mb-4">
      <div class="row align-items-center g-4">
        <div class="col-lg-7">
          <span class="badge bg-white bg-opacity-25 text-white mb-3 px-3 py-2 rounded-pill">
            <i class="bi bi-geo-alt-fill me-1"></i> Экспресс-доставка по городу и регионам
          </span>
          <h1 class="display-5 fw-bold mb-3">Быстрая курьерская доставка по городу и области</h1>
          <p class="lead mb-4" style="color: rgba(255, 255, 255, 0.85);">
            Рассчитайте точную стоимость за секунду, оформите заявку без лишних формальностей и следите за курьером на карте до самого вручения.
          </p>
          <div class="d-flex flex-wrap gap-2">
            <a href="#/order" class="btn btn-light btn-lg fw-semibold text-primary px-4">
              <i class="bi bi-box-seam me-2"></i>Оформить заказ
            </a>
            <a href="#/tracking" class="btn btn-outline-light btn-lg px-4">
              <i class="bi bi-search me-2"></i>Отследить отправление
            </a>
          </div>
        </div>
        <div class="col-lg-5">
          <div class="bg-white text-dark rounded-4 p-4 shadow">
            <h5 class="fw-bold mb-3"><i class="bi bi-upc-scan text-primary me-2"></i>Быстрый трекинг</h5>
            <form id="home-track-form" class="mb-3">
              <label for="home-track-input" class="form-label small text-secondary">Введите трек-номер отправления</label>
              <div class="input-group">
                <input type="text" id="home-track-input" class="form-control" placeholder="Например: FT-20261215-DEMO02" required>
                <button class="btn btn-primary fw-semibold" type="submit">Найти</button>
              </div>
            </form>
            <div class="small text-secondary mb-2">Демо-отправления для проверки:</div>
            <div class="d-flex flex-wrap gap-2 mb-3">
              <a href="#/tracking?track=FT-20261215-DEMO01" class="ft-track-code text-decoration-none">DEMO01 (Доставлен)</a>
              <a href="#/tracking?track=FT-20261215-DEMO02" class="ft-track-code text-decoration-none">DEMO02 (В пути)</a>
              <a href="#/tracking?track=FT-20261215-DEMO03" class="ft-track-code text-decoration-none">DEMO03 (Создан)</a>
            </div>
            <hr class="my-3">
            <div class="small text-secondary mb-2 fw-semibold">Быстрый демо-вход по ролям:</div>
            <div class="d-flex flex-wrap gap-2">
              <button type="button" class="btn btn-sm btn-outline-secondary demo-login-btn" data-email="client1@fasttrack.local" data-pass="Client123!" data-next="#/cabinet">Клиент</button>
              <button type="button" class="btn btn-sm btn-outline-secondary demo-login-btn" data-email="courier1@fasttrack.local" data-pass="Courier123!" data-next="#/courier">Курьер</button>
              <button type="button" class="btn btn-sm btn-outline-dark demo-login-btn" data-email="admin@fasttrack.local" data-pass="Admin123!" data-next="#/admin">Администратор</button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="mb-4">
      <div class="d-flex justify-content-between align-items-center mb-3">
        <h4 class="fw-bold mb-0">Тарифы доставки</h4>
        <a href="#/order" class="text-decoration-none small fw-semibold">Перейти в калькулятор <i class="bi bi-arrow-right"></i></a>
      </div>
      <div class="row g-3">${tariffsHtml}</div>
    </section>

    <section class="row g-3 mb-2">
      <div class="col-md-3 col-6">
        <div class="ft-card p-3 h-100">
          <div class="text-primary fs-3 mb-2"><i class="bi bi-map"></i></div>
          <h6 class="fw-bold">Точный расчёт по карте</h6>
          <p class="small text-secondary mb-0">Укажите адреса или отметьте точки на карте — стоимость и время доставки рассчитаются автоматически.</p>
        </div>
      </div>
      <div class="col-md-3 col-6">
        <div class="ft-card p-3 h-100">
          <div class="text-success fs-3 mb-2"><i class="bi bi-shield-check"></i></div>
          <h6 class="fw-bold">Надёжность и сохранность</h6>
          <p class="small text-secondary mb-0">Бережная доставка, контроль на каждом этапе и конфиденциальность ваших данных.</p>
        </div>
      </div>
      <div class="col-md-3 col-6">
        <div class="ft-card p-3 h-100">
          <div class="text-warning fs-3 mb-2"><i class="bi bi-bell"></i></div>
          <h6 class="fw-bold">Уведомления о доставке</h6>
          <p class="small text-secondary mb-0">Сообщим по SMS и почте, когда курьер примет заказ, выедет к вам и вручит посылку.</p>
        </div>
      </div>
      <div class="col-md-3 col-6">
        <div class="ft-card p-3 h-100">
          <div class="text-info fs-3 mb-2"><i class="bi bi-qr-code"></i></div>
          <h6 class="fw-bold">Накладная и фотоотчёт</h6>
          <p class="small text-secondary mb-0">Печатная накладная с QR-кодом и фото-подтверждение вручения в личном кабинете.</p>
        </div>
      </div>
    </section>
  `;

  document.getElementById("home-track-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = (document.getElementById("home-track-input") as HTMLInputElement).value.trim();
    if (val) navigate(`#/tracking?track=${encodeURIComponent(val)}`);
  });

  root.querySelectorAll<HTMLButtonElement>(".demo-login-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const email = btn.dataset.email || "";
      const pass = btn.dataset.pass || "";
      const next = btn.dataset.next || "#/";
      btn.disabled = true;
      try {
        const res = await api.login(email, pass);
        authStore.setSession(res.user, res.access_token, res.refresh_token);
        onAuthChange();
        showToast(`Выполнен вход: ${res.user.full_name}`, "success");
        navigate(next);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Ошибка входа", "danger");
      } finally {
        btn.disabled = false;
      }
    });
  });
}
