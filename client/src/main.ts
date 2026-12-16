import "bootstrap/dist/css/bootstrap.min.css";
import "bootstrap/dist/js/bootstrap.bundle.min.js";
import "bootstrap-icons/font/bootstrap-icons.css";
import "leaflet/dist/leaflet.css";
import "./styles/main.css";

import { api, authStore } from "./api";
import { renderAdmin } from "./pages/admin";
import { renderAuth } from "./pages/auth";
import { renderCabinet } from "./pages/cabinet";
import { renderCourier } from "./pages/courier";
import { renderHelp } from "./pages/help";
import { renderHome } from "./pages/home";
import { renderOrder } from "./pages/order";
import { renderPrivacy } from "./pages/privacy";
import { renderTracking } from "./pages/tracking";
import { escapeHtml } from "./ui/format";
import { showToast } from "./ui/toast";

let currentCleanup: (() => void) | null = null;

function currentPath(): string {
  const hash = window.location.hash || "#/";
  return hash.split("?")[0] || "#/";
}

function navigate(hash: string): void {
  if (window.location.hash === hash) {
    void renderRoute();
  } else {
    window.location.hash = hash;
  }
}

function renderNav(): void {
  const user = authStore.getUser();
  const path = currentPath();
  const navLinks = document.getElementById("nav-links");
  const navUser = document.getElementById("nav-user");
  if (!navLinks || !navUser) return;

  const links: { href: string; label: string; icon: string }[] = [
    { href: "#/", label: "Главная", icon: "bi-house" },
    { href: "#/order", label: "Оформить заказ", icon: "bi-box-seam" },
    { href: "#/tracking", label: "Отследить", icon: "bi-geo-alt" },
  ];

  if (user?.role === "CLIENT") {
    links.push({ href: "#/cabinet", label: "Мои заказы", icon: "bi-person-lines-fill" });
    links.push({ href: "#/help", label: "Помощь", icon: "bi-question-circle" });
  } else if (user?.role === "COURIER") {
    links.push({ href: "#/courier", label: "Кабинет курьера", icon: "bi-bicycle" });
  } else if (user?.role === "ADMIN") {
    links.push({ href: "#/admin", label: "Админ-панель", icon: "bi-speedometer2" });
  } else {
    links.push({ href: "#/help", label: "Помощь", icon: "bi-question-circle" });
  }

  navLinks.innerHTML = links
    .map(
      (l) => `
      <li class="nav-item">
        <a class="nav-link ft-nav-link ${path === l.href ? "active" : ""}" href="${l.href}">
          <i class="bi ${l.icon} me-1"></i>${l.label}
        </a>
      </li>`
    )
    .join("");

  if (user) {
    navUser.innerHTML = `
      <span class="badge text-bg-light border text-dark px-2 py-2 small">
        <i class="bi bi-person-circle text-primary me-1"></i>${escapeHtml(user.full_name)} (${escapeHtml(user.role)})
      </span>
      <button type="button" class="btn btn-outline-danger btn-sm" id="logout-btn">
        <i class="bi bi-box-arrow-right me-1"></i>Выход
      </button>
    `;
    document.getElementById("logout-btn")?.addEventListener("click", () => {
      authStore.clear();
      renderNav();
      showToast("Вы вышли из системы", "info");
      navigate("#/");
    });
  } else {
    navUser.innerHTML = `
      <a href="#/auth" class="btn btn-primary btn-sm px-3 fw-semibold">
        <i class="bi bi-box-arrow-in-right me-1"></i>Войти / Регистрация
      </a>
    `;
  }
}

async function renderRoute(): Promise<void> {
  if (currentCleanup) {
    currentCleanup();
    currentCleanup = null;
  }
  const modalHost = document.getElementById("modal-container");
  if (modalHost) modalHost.innerHTML = "";
  const navCollapse = document.getElementById("mainNav");
  navCollapse?.classList.remove("show");

  const root = document.getElementById("app-root");
  if (!root) return;

  renderNav();
  const path = currentPath();

  if (path === "#/") {
    await renderHome(root, navigate, renderNav);
  } else if (path === "#/order") {
    currentCleanup = await renderOrder(root, navigate);
  } else if (path === "#/tracking") {
    currentCleanup = await renderTracking(root, navigate);
  } else if (path === "#/auth") {
    renderAuth(root, navigate, renderNav);
  } else if (path === "#/cabinet") {
    await renderCabinet(root, navigate, renderNav);
  } else if (path === "#/courier") {
    await renderCourier(root, navigate);
  } else if (path === "#/admin") {
    currentCleanup = await renderAdmin(root, navigate);
  } else if (path === "#/help") {
    renderHelp(root);
  } else if (path === "#/privacy") {
    renderPrivacy(root);
  } else {
    navigate("#/");
  }
}

async function bootstrapApp(): Promise<void> {
  if (authStore.getAccess()) {
    try {
      const me = await api.getMe();
      authStore.updateUser(me.user);
    } catch {
      authStore.clear();
    }
  }
  window.addEventListener("hashchange", () => {
    void renderRoute();
  });
  await renderRoute();
}

void bootstrapApp();
