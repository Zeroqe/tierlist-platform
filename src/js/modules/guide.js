import { tr } from './shared.js';
import { openModal } from './modal.js';
import { modalContentEl } from './store.js';

export function openHowToUseModal() {
  const sections = [
    [
      tr(
        "Your first board",
        "Первая доска"
      ),
      tr(
        "Click <b>+ New Tier List</b> or <b>Rank Yourself</b> on a public list. Guests can rank and export PNGs without signing in. Your draft stays in this browser until you save it to your profile.",
        "Нажми <b>+ Создать тир-лист</b> или <b>Пройти самому</b> в открытом списке. Расставлять карточки и скачивать PNG можно без входа. До сохранения в профиль черновик хранится в этом браузере."
      ),
      tr(
        "Click <b>+ Add Item</b>, search for “Portal” and pick a result. The editor fills in the title, cover and available genres. Save the card.",
        "Нажми <b>+ Добавить карточку</b>, найди Portal и выбери результат. Редактор подставит название, обложку и доступные жанры. Сохрани карточку."
      ),
      tr(
        "Use <b>Quick Add to Pool</b> to collect several titles before ranking. The pool below the board holds everything you haven’t rated yet.",
        "Хочешь сначала собрать подборку? Нажми <b>Быстро накидать</b>. Карточки без оценки попадут в пул под доской."
      ),
      tr(
        "Move your favorite to <b>S</b>, the top row. Changes save automatically. To take back the last move, click <b>Undo</b> while the save notice is visible.",
        "Перетащи любимую игру в верхний ряд <b>S</b>. Ходы сохраняются автоматически. Передумал? Нажми <b>Отменить</b>, пока видно уведомление о сохранении."
      )
    ],
    [
      tr(
        "Covers, rows and PNG",
        "Обложки, ряды и PNG"
      ),
      tr(
        "In the card editor, paste an image with <kbd>Ctrl+V</kbd>, upload a file or paste an image URL.",
        "В редакторе карточки вставь картинку через <kbd>Ctrl+V</kbd>, выбери файл или укажи ссылку на изображение."
      ),
      tr(
        "Wide poster? Choose <b>Full (no crop)</b> or add <code>#contain</code> to the end of the URL, as in <code>https://example.com/art.jpg#contain</code>. The whole image fits over a blurred background.",
        "Постер обрезается? Выбери <b>Не обрезать</b> или допиши <code>#contain</code> в конце ссылки, например <code>https://example.com/art.jpg#contain</code>. Вся картинка поместится на размытом фоне."
      ),
      tr(
        "In <b>Settings</b>, add rows, rename them or change their colors. Try “Play again” instead of S. Removing a row sends its cards back to the pool.",
        "В <b>Настройках</b> добавь ряды, поменяй названия и цвета. Например, назови S «Пройду ещё раз». Если удалить ряд, карточки вернутся в пул."
      ),
      tr(
        "Choose a card size and click <b>PNG</b> to download the visible rows. The pool stays out of the picture. Clear filters first to include every ranked card.",
        "Выбери размер карточек и нажми <b>PNG</b>. В файл попадут видимые ряды без пула. Чтобы сохранить все оценки, сначала сбрось фильтры."
      )
    ],
    [
      tr(
        "Drag, duel or spin",
        "Перетаскивание, дуэли и рулетка"
      ),
      tr(
        "<b>Drag</b> with a mouse or hold a card briefly on your phone and slide it to a row. You can also tap the card and choose a row. If dragging is off, clear the search and genre filter.",
        "<b>Перетаскивай</b> мышью или ненадолго зажми карточку пальцем и сдвинь её в ряд. Можно просто нажать на карточку и выбрать ряд. Не двигается? Очисти поиск и фильтр жанра."
      ),
      tr(
        "<b>1v1 Duels</b> appear with two or more cards in the pool. Pick the winner with <kbd>←</kbd> or <kbd>→</kbd>, call a draw or skip a pair. Click <b>Finish & Rank Now</b> to sort the pool into rows by Elo rating.",
        "<b>Дуэли 1 на 1</b> появятся, когда в пуле будет хотя бы две карточки. Выбирай победителя стрелками <kbd>←</kbd> и <kbd>→</kbd>, объявляй ничью или пропускай пару. Нажми <b>Завершить и распределить</b>, чтобы разложить пул по рядам по рейтингу Elo."
      ),
      tr(
        "<b>Roulette</b> picks a random card from the pool. Choose its row or spin again. Turn on auto-spin to get the next card after each rating.",
        "<b>Рулетка</b> выберет случайную карточку из пула. Укажи ряд или крути ещё раз. Включи автопрокрутку, чтобы после каждой оценки сразу получать следующую карточку."
      )
    ],
    [
      tr(
        "Who can see your list?",
        "Кто видит список?"
      ),
      tr(
        "<b>Public</b> · Anyone can find it in the community feed and on your profile.",
        "<b>Открытый</b> · Все видят список в общей ленте и твоём профиле."
      ),
      tr(
        "<b>Link only</b> · Hidden from the feed. Anyone with the link can open it, even if someone forwards it.",
        "<b>Только по ссылке</b> · В ленте списка нет. Открыть его может любой, кому перешлют ссылку."
      ),
      tr(
        "<b>Friends only</b> · You and your confirmed friends can open it. A pending request doesn’t count.",
        "<b>Только для друзей</b> · Доступ есть у тебя и подтверждённых друзей. Одной заявки недостаточно."
      ),
      tr(
        "<b>Private</b> · Only you can open it. Change access later in Settings.",
        "<b>Закрытый</b> · Список видишь только ты. Доступ можно изменить в настройках."
      ),
      tr(
        "<b>Blind Link</b> hides your ratings without changing access. Your friend sees a pool and can choose <b>Start Ranking Mine</b> to rank a separate copy or <b>Show Author Ratings</b> to reveal your rows.",
        "<b>Без спойлеров</b> скрывает оценки, но сохраняет права доступа. Друг увидит пул и сможет нажать <b>Начать проходить</b>, чтобы заполнить свою копию, или <b>Показать оценки автора</b>, чтобы открыть твои ряды."
      )
    ],
    [
      tr(
        "Friends and taste match",
        "Друзья и совпадение вкусов"
      ),
      tr(
        "Open your profile → <b>Friends</b>. Search for a handle like <code>@alex</code> and click <b>+ Add friend</b>. You can accept incoming requests or cancel sent ones on the same tab.",
        "Открой свой профиль → <b>Друзья</b>. Введи ник, например <code>@alex</code>, и нажми <b>+ Добавить в друзья</b>. Здесь же можно принять входящую заявку или отменить свою."
      ),
      tr(
        "Once accepted, switch to <b>Friends feed</b> on the home page to see public and friends-only lists from your friends.",
        "После подтверждения открой <b>Ленту друзей</b> на главной. Там собраны открытые списки друзей и их публикации только для друзей."
      ),
      tr(
        "<b>Taste match</b> next to a friend’s name uses titles you both rated in public and friends-only lists. The top row scores 100, the bottom 0. Repeat ratings are averaged per person. Subtract the average gap from 100 to get your match.",
        "<b>Совпадение вкусов</b> рядом с ником друга учитывает общие названия, которые вы оба оценили в открытых и дружеских списках. Верхний ряд даёт 100 баллов, нижний — 0. Повторные оценки каждого игрока усредняются. Из 100 вычитается средняя разница ваших баллов."
      ),
      tr(
        "For example, if the only shared game is in S for you and A for Alex on a five-row board, you match <b>75%</b>. Unranked cards don’t count.",
        "Например, у тебя единственная общая игра в S, а у друга в A. При пяти рядах совпадение составит <b>75%</b>. Карточки из пула не учитываются."
      )
    ],
    [
      tr(
        "Compare two lists or merge up to five",
        "Сравнение и сводный тир-лист"
      ),
      tr(
        "Open a board and click <b>Compare</b>. Pick a friend, then click their list to see where you agree and which titles split your opinions. You can also paste a list link.",
        "Открой доску и нажми <b>Сравнить</b>. Выбери друга и одним нажатием на его список запусти сравнение. Увидишь, где вы сошлись, а где оценки разошлись. Можно и просто вставить ссылку."
      ),
      tr(
        "Open <b>Squad Merge</b> from a board or the home page. Add 2–5 lists using friends or links. The group board updates automatically using the average scores.",
        "Открой <b>Сводный</b> на доске или <b>Сводный тир-лист</b> на главной. Собери 2–5 списков через выбор друзей или по ссылкам. Общая доска пересчитается автоматически по средним оценкам."
      ),
      tr(
        "<b>Common Only</b> keeps titles rated in at least two lists. Switch to all titles for the full selection, then click <b>Save as My Tier List</b>. Use the same spelling across lists so titles match.",
        "<b>Только общие</b> оставит названия с оценками хотя бы в двух списках. Можно показать все тайтлы и нажать <b>Сохранить себе как тир-лист</b>. Чтобы игра совпала у всех, пишите её название одинаково."
      )
    ]
  ];

  openModal(`
    <div class="guide">
      <h2 class="modal__title">${tr('Your first tier list in a minute', 'Первый тир-лист за минуту')}</h2>
      <p>${tr('Start with three games. Rank them, then send a blind link to a friend.', 'Начни с трёх игр. Расставь их по местам и отправь другу ссылку без спойлеров.')}</p>
      ${sections.map(([title, ...steps], i) => `
        <details ${i === 0 ? 'open' : ''}>
          <summary><span>${i + 1}</span>${title}</summary>
          <ul>${steps.map(step => `<li>${step}</li>`).join('')}</ul>
        </details>
      `).join('')}
      <button type="button" class="btn-hud" data-close-modal>${tr('Got it!', 'Понятно, погнали')}</button>
    </div>
  `);
  modalContentEl.closest('.modal__dialog').scrollTop = 0;
}
