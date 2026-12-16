export function renderHelp(root: HTMLElement): void {
  root.innerHTML = `
    <div class="ft-card p-4 mb-4">
      <h2 class="fw-bold mb-2">Помощь и справочная информация</h2>
      <p class="text-secondary mb-4">Ответы на частые вопросы по работе с курьерской службой FastTrack.</p>

      <div class="row g-4">
        <div class="col-md-6">
          <h5 class="fw-bold mb-3">Как оформить и отследить доставку?</h5>
          <ol class="small text-secondary ps-3 mb-0">
            <li class="mb-2">Перейдите в раздел <a href="#/order">Оформить заказ</a>, выберите адреса из подсказок или отметьте точки А и Б прямо на карте.</li>
            <li class="mb-2">Сравните тарифы («Эконом», «Стандарт», «Экспресс») и выберите удобный способ оплаты (онлайн ЮKassa демо или позже в кабинете).</li>
            <li class="mb-2">Сохраните выданный трек-номер (формата <code>FT-YYYYMMDD-XXXXXX</code>) — по нему любой получатель может видеть статус без регистрации на странице <a href="#/tracking">Отследить</a>.</li>
            <li>Если вы оформляли заказ как гость, его можно привязать к аккаунту в личном кабинете (вкладка «Привязать заказ»).</li>
          </ol>
        </div>

        <div class="col-md-6">
          <h5 class="fw-bold mb-3">Служба поддержки и инциденты</h5>
          <div class="bg-light rounded-3 p-3 border small">
            <div class="mb-2"><i class="bi bi-envelope text-primary me-2"></i>Email поддержки: <strong>support@fasttrack.local</strong></div>
            <div class="mb-2"><i class="bi bi-telephone text-primary me-2"></i>Горячая линия: <strong>+7 (8332) 00-00-00</strong> (ежедневно 08:00–22:00 МСК)</div>
            <div class="mb-2"><i class="bi bi-file-earmark-code text-primary me-2"></i>Техническая документация API: <a href="/api/docs" target="_blank">OpenAPI / Swagger UI</a></div>
            <div><i class="bi bi-shield-check text-success me-2"></i>Вопросы по персональным данным (152-ФЗ): <a href="#/privacy">Политика обработки ПДн</a></div>
          </div>
        </div>
      </div>
    </div>
  `;
}
