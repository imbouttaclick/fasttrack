import { api, authStore } from "../api";
import type { UserRole } from "../types";
import { showToast } from "../ui/toast";

function homeByRole(role: UserRole): string {
  if (role === "COURIER") return "#/courier";
  if (role === "ADMIN") return "#/admin";
  return "#/cabinet";
}

export function renderAuth(
  root: HTMLElement,
  navigate: (hash: string) => void,
  onAuthChange: () => void
): void {
  root.innerHTML = `
    <div class="row justify-content-center">
      <div class="col-md-7 col-lg-5">
        <div class="ft-card p-4">
          <ul class="nav nav-pills nav-fill mb-4" id="auth-tabs" role="tablist">
            <li class="nav-item"><button class="nav-link active" data-tab="login" type="button">Вход</button></li>
            <li class="nav-item"><button class="nav-link" data-tab="register" type="button">Регистрация</button></li>
            <li class="nav-item"><button class="nav-link" data-tab="reset" type="button">Сброс пароля</button></li>
          </ul>

          <div id="auth-alert" class="alert d-none mb-3"></div>

          <form id="login-form">
            <div class="mb-3">
              <label for="login-email" class="form-label fw-semibold">Email</label>
              <input type="email" id="login-email" class="form-control" required placeholder="user@fasttrack.local">
            </div>
            <div class="mb-3">
              <label for="login-password" class="form-label fw-semibold">Пароль</label>
              <input type="password" id="login-password" class="form-control" required>
            </div>
            <button type="submit" class="btn btn-primary w-100 fw-semibold mb-3">Войти</button>
            <div class="small text-secondary mb-2">Быстрая подстановка демо-учёток:</div>
            <div class="d-flex flex-wrap gap-1">
              <button type="button" class="btn btn-sm btn-outline-secondary fill-demo" data-e="client1@fasttrack.local" data-p="Client123!">client1</button>
              <button type="button" class="btn btn-sm btn-outline-secondary fill-demo" data-e="client2@fasttrack.local" data-p="Client123!">client2</button>
              <button type="button" class="btn btn-sm btn-outline-secondary fill-demo" data-e="courier1@fasttrack.local" data-p="Courier123!">courier1</button>
              <button type="button" class="btn btn-sm btn-outline-dark fill-demo" data-e="admin@fasttrack.local" data-p="Admin123!">admin</button>
            </div>
          </form>

          <form id="register-form" class="d-none">
            <div class="mb-3">
              <label for="reg-name" class="form-label fw-semibold">ФИО *</label>
              <input type="text" id="reg-name" class="form-control" required placeholder="Иванов Иван Иванович">
            </div>
            <div class="mb-3">
              <label for="reg-email" class="form-label fw-semibold">Email *</label>
              <input type="email" id="reg-email" class="form-control" required placeholder="mail@example.ru">
            </div>
            <div class="mb-3">
              <label for="reg-phone" class="form-label fw-semibold">Телефон</label>
              <input type="text" id="reg-phone" class="form-control" placeholder="+79001234567">
            </div>
            <div class="mb-3">
              <label for="reg-password" class="form-label fw-semibold">Пароль (от 8 символов) *</label>
              <input type="password" id="reg-password" class="form-control" minlength="8" required>
            </div>
            <div class="form-check mb-3">
              <input class="form-check-input" type="checkbox" id="reg-pdn" required>
              <label class="form-check-label small text-secondary" for="reg-pdn">
                Согласен(а) на обработку персональных данных в соответствии с <a href="#/privacy" target="_blank">Политикой конфиденциальности (152-ФЗ)</a>.
              </label>
            </div>
            <button type="submit" class="btn btn-primary w-100 fw-semibold">Создать аккаунт клиента</button>
          </form>

          <div id="reset-pane" class="d-none">
            <form id="reset-req-form" class="mb-3">
              <label for="reset-email" class="form-label fw-semibold">Email аккаунта</label>
              <div class="input-group">
                <input type="email" id="reset-email" class="form-control" required placeholder="client1@fasttrack.local">
                <button type="submit" class="btn btn-outline-primary">Запросить токен</button>
              </div>
              <div class="form-text">В демонстрационном режиме токен восстановления отобразится прямо здесь.</div>
            </form>
            <form id="reset-confirm-form">
              <div class="mb-2">
                <label for="reset-token" class="form-label fw-semibold">Токен восстановления</label>
                <input type="text" id="reset-token" class="form-control" required>
              </div>
              <div class="mb-3">
                <label for="reset-new-pw" class="form-label fw-semibold">Новый пароль (от 8 символов)</label>
                <input type="password" id="reset-new-pw" class="form-control" minlength="8" required>
              </div>
              <button type="submit" class="btn btn-primary w-100 fw-semibold">Установить новый пароль</button>
            </form>
          </div>
        </div>
      </div>
    </div>
  `;

  const alertBox = document.getElementById("auth-alert")!;
  const showAlert = (msg: string, kind: "danger" | "success" | "info") => {
    alertBox.className = `alert alert-${kind} mb-3`;
    alertBox.textContent = msg;
  };

  const tabs = root.querySelectorAll<HTMLButtonElement>("#auth-tabs button");
  const panes = {
    login: document.getElementById("login-form")!,
    register: document.getElementById("register-form")!,
    reset: document.getElementById("reset-pane")!,
  };

  tabs.forEach((t) => {
    t.addEventListener("click", () => {
      const target = t.dataset.tab as keyof typeof panes;
      tabs.forEach((b) => b.classList.toggle("active", b === t));
      Object.entries(panes).forEach(([k, el]) => el.classList.toggle("d-none", k !== target));
      alertBox.classList.add("d-none");
    });
  });

  root.querySelectorAll<HTMLButtonElement>(".fill-demo").forEach((btn) => {
    btn.addEventListener("click", () => {
      (document.getElementById("login-email") as HTMLInputElement).value = btn.dataset.e || "";
      (document.getElementById("login-password") as HTMLInputElement).value = btn.dataset.p || "";
    });
  });

  panes.login.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const email = (document.getElementById("login-email") as HTMLInputElement).value.trim();
      const pass = (document.getElementById("login-password") as HTMLInputElement).value;
      const res = await api.login(email, pass);
      authStore.setSession(res.user, res.access_token, res.refresh_token);
      onAuthChange();
      showToast(`Добро пожаловать, ${res.user.full_name}`, "success");
      navigate(homeByRole(res.user.role));
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Ошибка входа", "danger");
    }
  });

  panes.register.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const res = await api.register({
        full_name: (document.getElementById("reg-name") as HTMLInputElement).value.trim(),
        email: (document.getElementById("reg-email") as HTMLInputElement).value.trim(),
        phone: (document.getElementById("reg-phone") as HTMLInputElement).value.trim(),
        password: (document.getElementById("reg-password") as HTMLInputElement).value,
      });
      authStore.setSession(res.user, res.access_token, res.refresh_token);
      onAuthChange();
      showToast("Регистрация выполнена успешно", "success");
      navigate("#/cabinet");
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Ошибка регистрации", "danger");
    }
  });

  document.getElementById("reset-req-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const email = (document.getElementById("reset-email") as HTMLInputElement).value.trim();
      const res = await api.requestPasswordReset(email);
      if (res.demo_reset_token) {
        (document.getElementById("reset-token") as HTMLInputElement).value = res.demo_reset_token;
      }
      showAlert(res.message, "info");
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Ошибка запроса сброса", "danger");
    }
  });

  document.getElementById("reset-confirm-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const token = (document.getElementById("reset-token") as HTMLInputElement).value.trim();
      const newPw = (document.getElementById("reset-new-pw") as HTMLInputElement).value;
      const res = await api.confirmPasswordReset(token, newPw);
      showAlert(res.message, "success");
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Ошибка подтверждения сброса", "danger");
    }
  });
}
