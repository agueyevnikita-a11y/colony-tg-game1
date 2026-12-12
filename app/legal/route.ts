// A standalone help page, reachable without a game session, Telegram SDK or database.
export function GET() {
  return new Response(`<!doctype html>
<html lang="ru"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Данные игрока и закрытие аккаунта — COLONY</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0b0e13;color:#eef3f8;font:17px/1.6 system-ui,sans-serif}
main{max-width:45rem;margin:auto;padding:clamp(22px,6vw,68px) 22px 60px}
header{color:#7ee5c9;font-weight:700;letter-spacing:.14em;font-size:.85rem}
h1,h2{line-height:1.2;text-wrap:balance}h1{font-size:clamp(1.9rem,6vw,2.7rem);margin:.6em 0}
h2{font-size:1.27rem;margin:1.7em 0 .45em}p{margin:.5em 0;color:#c6d1de}
a{color:#7ee5c9;overflow-wrap:anywhere;text-underline-offset:4px}a:focus-visible{outline:2px solid currentColor;outline-offset:4px}
footer{margin-top:2rem;padding-top:1rem;border-top:1px solid #49515c}
@media print{body,p,a,header{background:white;color:black}main{padding:0}h2{break-after:avoid}}
</style></head>
<body><main><header>COLONY</header><h1>Данные игрока и закрытие аккаунта</h1>
<p>Чтобы задать вопрос о своих данных, исправить их или сообщить о чужой информации в игре, напишите в поддержку. Для этого можно обойтись без входа в игру.</p>
<a href="mailto:colonygamehelpdesk@yandex.com">colonygamehelpdesk@yandex.com</a>
<h2>Что получает игра</h2>
<p>При запуске через Telegram игра получает подписанные данные для проверки входа. Они могут включать идентификатор Telegram, имя, имя пользователя, язык и параметр приглашения. Проверка начинается до ввода кода доступа. При ответе на команды бот использует идентификатор чата.</p>
<p>С игровым аккаунтом связаны прогресс, постройки, операции на рынке, участие в альянсах, настройки уведомлений, обращения и технические события. При сообщении об ошибке могут сохраняться версия игры, раздел и описание сбоя.</p>
<h2>Что видят другие игроки</h2>
<p>Участники игры могут видеть название и описание колонии, игровой идентификатор, постройки, достижения и часть показателей города. Не указывайте в названии и описании телефон, адрес, место учёбы или сведения о других людях.</p>
<h2>Как закрыть аккаунт</h2>
<p>В разделе поддержки откройте «Закрытие аккаунта и удаление данных». После подтверждения заявки доступ к игре прекращается. Статус обработки рабочей базы и копий показывается отдельно. До начала удаления заявку можно отозвать.</p>
<p>Если доступ к аккаунту утрачен, опишите ситуацию в письме. Для поиска аккаунта можно указать название колонии. Код для обращения из раздела поддержки служит для проверки доступа к аккаунту. Сам по себе он не запускает удаление.</p>
<footer>Не отправляйте пароли, коды входа в Telegram, паспорт или данные банковской карты. Обращайтесь напрямую в поддержку, не публикуйте личные данные в чате игроков.</footer>
</main></body></html>`, { headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  } });
}
