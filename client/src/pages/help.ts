export function renderHelp(root: HTMLElement): void {
  root.innerHTML = `
    <div class="ft-card p-4 mb-4">
      <h2 class="fw-bold mb-2">Помощь и справочная информация</h2>
      <p class="text-secondary mb-4">Ответы на частые вопросы по оформлению и отслеживанию доставки в FastTrack.</p>

      <div class="row g-4">
        <div class="col-md-6">
          <h5 class="fw-bold mb-3">Как оформить и отследить доставку?</h5>
          <ol class="small text-secondary ps-3 mb-0">
            <li class="mb-2">Перейдите в раздел <a href="#/order">Оформить заказ</a>, выберите адреса из подсказок или отметьте точки отправления и доставки прямо на карте.</li>
            <li class="mb-2">Сравните тарифы («Эконом», «Стандарт», «Экспресс») и выберите удобный способ оплаты — сразу онлайн или позже в личном кабинете.</li>
            <li class="mb-2">Сохраните выданный трек-номер — по нему статус и маршрут посылки видны на странице <a href="#/tracking">Отследить</a> даже без регистрации.</li>
            <li>Если вы оформляли заказ без входа в аккаунт, его можно привязать позже в личном кабинете во вкладке «Привязать заказ».</li>
          </ol>
        </div>

        <div class="col-md-6">
          <h5 class="fw-bold mb-3">Служба поддержки</h5>
          <div class="bg-light rounded-3 p-3 border small">
            <div class="mb-2"><i class="bi bi-envelope text-primary me-2"></i>Email поддержки: <strong>support@fasttrack.local</strong></div>
            <div class="mb-2"><i class="bi bi-telephone text-primary me-2"></i>Горячая линия: <strong>+7 (8332) 00-00-00</strong> (ежедневно 08:00–22:00 МСК)</div>
            <div><i class="bi bi-shield-check text-success me-2"></i>Вопросы конфиденциальности: <a href="#/privacy">Политика конфиденциальности</a></div>
          </div>
        </div>
      </div>
    </div>
  `;
}
