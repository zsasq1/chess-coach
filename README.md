# Личный шахматный тренер

Сайт, где тренер играет с тобой, объясняет каждый ход, на серьёзную ошибку сразу отвечает на доске и предлагает вернуть ход, а потом делает из ошибок задачи.

**Играть: https://zsasq1.github.io/chess-coach/**

## Две версии сайта

| | На GitHub Pages | Со своим сервером |
|---|---|---|
| Партии, задачи, настройки | В браузере, на каждом устройстве свои | В базе, общие на всех устройствах |
| Вход | Открыт всем, но у каждого свои партии | По паролю |
| Ключ DeepSeek | Вводится в «Настройках», хранится в браузере | Лежит на сервере |

Код один. Версия без сервера отвечает на те же запросы прямо в браузере: `lib/local/backend.ts`.

## Запуск на своём компьютере

Нужен Node.js 24.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Открой http://localhost:3000. Без настроек всё уже работает: вход открыт, данные лежат в папке `.data`, тренер говорит готовыми фразами.

Чтобы тренер заговорил живым языком и заработал чат, создай ключ на [platform.deepseek.com](https://platform.deepseek.com), пополни счёт и впиши ключ в `.env.local` в строку `DEEPSEEK_API_KEY`. Затем перезапусти сайт.

## Публикация на GitHub Pages

```bash
npm run publish:pages
```

Команда собирает сайт и отправляет его в ветку `gh-pages`. Через минуту-две он обновится по ссылке выше.

## Публикация со своим сервером

1. Создай базу на [neon.com](https://neon.com) и скопируй строку подключения. Таблицы сайт создаст сам.
2. Создай проект на [vercel.com](https://vercel.com) из этой папки: `npx vercel`.
3. В настройках проекта на Vercel добавь переменные `DATABASE_URL`, `APP_PASSWORD`, `SESSION_SECRET`, `DEEPSEEK_API_KEY`.
   Секрет можно получить командой `openssl rand -hex 32`.
4. Опубликуй: `npx vercel --prod`.

Без `APP_PASSWORD` и `SESSION_SECRET` опубликованный сайт закрыт полностью. Если сменить пароль, все старые входы перестанут действовать.

## Игра с друзьями

Друзья, вызовы и партии живут на отдельном маленьком сервере из папки `server/`: это один Cloudflare Worker и один Durable Object на всех. Сайт держит с ним одно соединение WebSocket, а сообщения описаны в `lib/friends/protocol.ts`. Сервер проверяет ходы, ведёт часы и рейтинг, хранит всё в своей базе SQLite. Между ходами он спит и помещается в бесплатный тариф Cloudflare.

```bash
npm run server:dev      # сервер на своём компьютере: ws://localhost:8787, данные в .data/friends
npm run server:types    # проверка типов сервера
npm run server:deploy   # публикация, один раз перед этим нужен npx wrangler login
```

Адрес сервера сайт берёт при сборке из переменной `FRIENDS_URL`, например `FRIENDS_URL=ws://localhost:8787 npm run dev`. Без неё игра с друзьями выключена. `npm run publish:pages` сам подставляет адрес опубликованного сервера: он записан в `scripts/publish-pages.sh`.

Порт, папку данных и сроки для проверок задают `FRIENDS_PORT`, `FRIENDS_DATA` и `FRIENDS_VARS`: например, `FRIENDS_VARS="CLAIM_AFTER_MS:3000 MIN_BASE:1"`. Список сроков и ограничений — в `server/src/config.ts`. С каких сайтов можно подключаться, указано в `server/wrangler.jsonc`.

Пароля нет: ключ входа лежит в браузере, на сервере — только его хэш. Адреса игроков не сохраняются.

## Как устроено

- Stockfish работает в браузере и решает, какой ход хороший. DeepSeek только пересказывает проверенные факты.
- Каждое упоминание фигуры и поля в реплике сверяется с позицией (`lib/coach/validate.ts`). Реплика, которая не прошла проверку, заменяется готовой фразой.
- Сила соперника задаётся в `lib/engine/opponent.ts`. Числа уровней приблизительные.
- Характер тренера (обычный, атакующий, жадный, гамбитёр) добавляет к ценности хода прибавку из `lib/engine/style.ts`. Слова характеров лежат в `lib/game/styles.ts`.

## Проверки

```bash
npm run typecheck && npm run lint && npm test
npm run build:e2e && npm run test:e2e   # сценарии в браузере, DeepSeek имитируется
npm run build:pages && npm run test:pages  # версия для GitHub Pages
npm run build:pages && npm run test:duo    # двое играют друг с другом через свой сервер
npm run calibrate                       # сила соперника, около 40 секунд
npm run calibrate:styles                # сила и повадки характеров, долго
npm run check:coach                     # настоящий DeepSeek, нужен ключ, стоит несколько центов
```

Для сценариев в браузере один раз поставь браузеры: `npx playwright install chromium webkit`.

## Чужие материалы

| Что | Откуда | Лицензия |
|---|---|---|
| Stockfish 19 (`public/engine`) | [stockfish.js](https://github.com/nmrugg/stockfish.js) | GPL-3.0, текст в `COPYING.txt` |
| Задачи и позиции (`data/lessons`, `data/puzzles`, `data/threats`) | [Lichess](https://database.lichess.org/) | CC0 |
| Живой голос (скачивается игроком, в проект не входит) | [Supertonic 3](https://huggingface.co/Supertone/supertonic-3), сжатая версия из [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | OpenRAIL-M |
| Ударения для голоса (скачиваются игроком) | [RUAccent](https://github.com/Den4ikAI/ruaccent) | MIT |
| ONNX Runtime (`public/voice`, копируется при сборке) | [onnxruntime](https://github.com/microsoft/onnxruntime) | MIT |
| Названия дебютов (`data/openings-book.json`) | [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) | CC0 |

Обновить данные: `npx tsx scripts/build-puzzles.mts` и `npx tsx scripts/build-openings.mts`. Ходы для «Тренажёра доски» (`data/board-moves.json`) собирает из них `npx tsx scripts/build-board-moves.mts`.

Тренажёр «Что задумал соперник?» берёт позиции из живых партий: там человек не заметил угрозу. Их отбирает и долго проверяет движком `npx tsx scripts/build-threats.mts`; с `--check` он перепроверяет уже выбранные. Реплики к ним собирает `lib/training/threatWords.ts`.

Отчёт о партии (`lib/game/report.ts`) считается движком в браузере. «Рейтинг партии» (`lib/game/rating.ts`) приблизительный: качество ходов сравнивается с тем, как играют люди с рейтингом от 100 до 1900 на chess.com, а отсчёт идёт от уровня соперника. Отменённые ошибки считаются, ходы по подсказке — нет. Шкалу тренера и ботов подбирает `npx tsx scripts/calibrate-rating.mts`. Образцы партий для тестов создаёт `npx tsx scripts/build-report-game.mts`.

Тренер Виктор: анимации из папки GIF превращает в кадры `npx tsx scripts/build-coach.mts <папка>`. Какая эмоция когда появляется, описано в `lib/coach/emotions.ts`.

Доска и фигуры (`public/board`) и портреты ботов (`public/bots`) нарисованы для этого проекта, их создают `npx tsx scripts/build-board.mts` и `npx tsx scripts/build-bots.mts`.

В «Настройках» можно поставить другие доску и фигуры. Готовый список лежит в `lib/look-source.ts`: в нём только названия и ссылка на репозиторий GitHub. Можно указать и свой репозиторий. Картинки загружаются только в браузер игрока. Чужие картинки в этот проект не добавлять: права на них у авторов.
