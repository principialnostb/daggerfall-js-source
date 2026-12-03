import { getPref, setPref } from '../../systems/uiPrefs.js';

const EN = new Map([
  ["Локальный адрес", "Local address"],
  ["Активные профили", "Active profiles"],
  ["Проверяем локальный сервер…", "Checking local server…"],
  ["Режим хоста", "Hosting"],
  ["Внешность опубликована", "Appearance published"],
  ["Публикация внешности не удалась", "Could not publish appearance"],
  ["Активных профилей: ", "Active profiles: "],
  ["Локальный сервер запущен", "Local server running"],
  ["Публичный адрес не проверен", "Public address unchecked"],
  ["Проверяем публичный адрес…", "Checking public address…"],
  ["Публичный адрес доступен", "Public address reachable"],
  ["Публичный адрес ведёт на другой сервер", "Public address points to another server"],
  ["Публичный адрес недоступен", "Public address unavailable"],
  ["Сервер недоступен.","The server is unavailable."],
  ["Адрес не принадлежит серверу косметики.","This address does not point to a cosmetics server."],
  ["Запуск сервера доступен в настольной сборке.","Server hosting is available in the desktop build."],
  ["Укажите ваш публичный адрес для локального сервера","Enter the public address for your local server"],
  ["Укажите публичный адрес сервера для синхронизации внешнего вида","Enter the public address of the appearance sync server"],
  ["Порт локального сервера","Local server port"],
  ["Запустить публичный сервер","Start public server"],
  ["Остановить сервер","Stop server"],
  ["Направьте HTTPS-туннель или прокси на локальный адрес выше.","Point your HTTPS tunnel or proxy at the local address above."],
  ["Проверить публичный адрес","Check public address"],
  ["Укажите публичный HTTPS-адрес.","Enter a public HTTPS address."],
  ["Подключиться","Connect"],
  ["Укажите HTTPS-адрес или локальный HTTP-адрес.","Enter an HTTPS address or a local HTTP address."],
  ["Проверяем подключение…","Checking connection…"],
  ["Отключиться","Disconnect"],
  ["Запуск сервера","Host a server"],
  ["Подключение","Connect to a server"],
  ["Сервер синхронизации внешнего вида","Appearance Sync Server"],
  ["Укажите порт от 1 до 65535.","Enter a port from 1 to 65535."],
  ["Сервер запущен на ","Server running at "],
  ["Сервер остановлен.","Server stopped."],
  ["Синхронизация отключена.","Synchronization is off."],
  [" · Активных профилей: "," · Active profiles: "],
  ["Сервер доступен по публичному адресу ","Server available at public address "],
  ["Публичный адрес не ведёт к этому серверу.","The public address does not point to this server."],
  ["Локальный сервер не отвечает.","The local server is not responding."],
  ["Синхронизация работает","Synchronization is active"],
  ["Сервер доступен · ожидаем публикацию в онлайне","Server reachable · waiting for your online profile"],
  ["Связь с сервером потеряна.","Connection to the server was lost."],
  ["Запуск разрешён с локальной страницы игры.","Start the server from the local game page."],
  ["Выбранный порт уже занят.","The selected port is already in use."],
  [
    "Для модификаций на основе Morrowind обязательно подключите 3D-ресурсы в Mods & files.",
    "Connect your Morrowind 3D resources in Mods & files before using these modifications."
  ],
  [
    "Открыть Mods & files",
    "Open Mods & files"
  ],
  [
    "Изменения ресурсов применятся после перезапуска игры.",
    "Resource changes take full effect after restarting the game."
  ],
  [
    "Перезапустить",
    "Restart"
  ],
  [
    "Хранилище ресурсов: ",
    "Resource storage: "
  ],
  [
    "Отображение инвентаря",
    "Inventory appearance"
  ],
  [
    "Сохраняет 2D-персонажа и значки предметов в инвентаре. Модели Morrowind продолжают работать в игровом мире. Paperdoll Enhanced улучшает 2D-персонажа.",
    "Choose a 2D paperdoll or a 3D inventory view. World models stay enabled. Paperdoll Enhanced improves the 2D paperdoll."
  ],
  [
    "Инвентарь: 2D",
    "Inventory: 2D"
  ],
  [
    "Инвентарь: 3D",
    "Inventory: 3D"
  ],
  [
    "Отключить связку",
    "Disable group"
  ],
  [
    "Включить связку",
    "Enable group"
  ],
  [
    "Набор ресурсов неполный. Для отсутствующих компонентов сохраняется прежний резервный источник.",
    "Some resources are missing. The existing fallback remains in use."
  ],
  [
    "СВЯЗАННЫЕ РЕСУРСЫ",
    "LINKED RESOURCES"
  ],
  [
    "подключён",
    "connected"
  ],
  [
    "не подключён",
    "not connected"
  ],
  [
    "Редактор персонажа",
    "Character editor"
  ],
  [
    "Редактор персонажа и экипировки",
    "Character and equipment editor"
  ],
  [
    "Настройка внешности. Откройте «Внешность» в инвентаре.",
    "Customize your appearance from the Appearance button in the inventory."
  ],
  [
    "Настройка внешности и выбор доступных вариантов брони, оружия и плащей. Недоступный сохранённый вариант заменяется стандартным.",
    "Adjust character appearance and select available equipment looks. Missing saved variants fall back to standard models."
  ],
  [
    "Автор: ",
    "Author: "
  ],
  [
    "Авторы: ",
    "Authors: "
  ],
  [
    "Интеграция: ",
    "Integration: "
  ],
  [
    "Автор уточняется",
    "Author to be confirmed"
  ],
  [
    "Подключены пользователем",
    "User resources connected"
  ],
  [
    "Ресурсы текущей сборки",
    "Current build resources"
  ],
  [
    "файлов: ",
    "files: "
  ],
  [
    "Ресурсы не подключены",
    "No resources connected"
  ],
  [
    "Скачать с Nexus Mods",
    "Download on Nexus Mods"
  ],
  [
    "Выбрать источник заново",
    "Choose source again"
  ],
  [
    "Подключить ресурсы",
    "Connect resources"
  ],
  [
    "Удалить ресурсы",
    "Remove resources"
  ],
  [
    "Обновляет двумерное изображение персонажа и экипировки в инвентаре. Используется при включённом 2D-инвентаре.",
    "Replaces 2D character and equipment artwork in the inventory. Requires 2D inventory mode."
  ],
  [
    "Включён",
    "Enabled"
  ],
  [
    "Отключён",
    "Disabled"
  ],
  [
    "Отключить",
    "Disable"
  ],
  [
    "Включить",
    "Enable"
  ],
  [
    "Найти Paperdoll Enhanced на Nexus Mods",
    "Find Paperdoll Enhanced on Nexus Mods"
  ],
  [
    "Подключить ресурсы (.dfmod)",
    "Connect resources (.dfmod)"
  ],
  [
    "Paperdoll Enhanced и кастомизация работают только при включённом 2D-инвентаре.",
    "Paperdoll Enhanced and paperdoll customization require 2D inventory mode."
  ],
  [
    "Кастомизация paperdoll",
    "Paperdoll customization"
  ],
  [
    "Меняет 2D-облик предметов на карточке персонажа в инвентаре: лицо, броню в пределах её материала, одежду — любую того же типа: верх, полное облачение, низ, обувь, плащ (с учётом поднятого или опущенного капюшона), оружие и щиты в пределах их класса. Облик видите только вы: мир и другие игроки видят прежний. Работает с Paperdoll Enhanced и без него. Выберите предмет в инвентаре — вкладка «2D».",
    "Changes the 2D look of items on the inventory figure: the face, armor within its own material, clothing to any garment of its type: top, full outfit, legs, feet, cloak (matching a raised or lowered hood), weapons and shields within their class. Only you see it: the world and other players keep the original. Works with and without Paperdoll Enhanced. Pick an item in the inventory, tab \"2D\"."
  ],
  [
    "Отключить кастомизацию",
    "Disable customization"
  ],
  [
    "Включить кастомизацию",
    "Enable customization"
  ],
  [
    "Кастомизация 3D",
    "3D customization"
  ],
  [
    "Меняет 3D-модель предметов на вашем персонаже: броню — на любую модель Morrowind её весового класса, одежду и оружие — на модели того же типа. Облик видите только вы: другие игроки видят прежнюю модель. Выберите предмет в инвентаре — вкладка «3D».",
    "Changes the 3D model of items on your character: armor to any Morrowind model of its weight class, clothing and weapons to models of the same type, plus the additional looks in Items and equipment when connected. Only you see it: other players keep the original model. Pick an item in the inventory, tab \"3D\"."
  ],
  [
    "Отключить кастомизацию 3D",
    "Disable 3D customization"
  ],
  [
    "Включить кастомизацию 3D",
    "Enable 3D customization"
  ],
  [
    "Анимация плащей: включена",
    "Cloak animation: enabled"
  ],
  [
    "Анимация плащей: выключена",
    "Cloak animation: disabled"
  ],
  [
    "Анимация стандартного плаща: требуется кастомизация 3D. Замена тела не требуется.",
    "Animates the standard cloak. Requires 3D customization; replacement bodies are optional."
  ],
  [
    "Дополнительный внешний вид брони",
    "Additional armor appearances"
  ],
  [
    "Железная броня.",
    "Iron armor."
  ],
  [
    "Дополнительный внешний вид оружия",
    "Additional weapon appearances"
  ],
  [
    "Двуручная стальная секира.",
    "Two-handed steel battleaxe."
  ],
  [
    "Дополнительный внешний вид плащей",
    "Additional cloak appearances"
  ],
  [
    "Волчьи шкуры: коричневая, белая и чёрная. Требуется анимация плащей.",
    "Wolf pelts: brown, white and black. Requires cloak animation."
  ],
  [
    "Требуется группа «Тела и руки»: Better Bodies / Better Hands.",
    "Requires the Bodies and hands group: Better Bodies / Better Hands."
  ],
  [
    "Объёмные источники света",
    "3D Light Fixtures"
  ],
  [
    "Объёмный лут",
    "3D Loot"
  ],
  [
    "Улучшенные предметы декора",
    "Improved Decorative Props"
  ],
  [
    "Объёмные цепи, колонны и скелетный декор в подземельях.",
    "Adds 3D chains, columns and skeletal decor to dungeons."
  ],
  [
    "Заменяет спрайты куч лута в подземельях объёмными моделями.",
    "Replaces dungeon loot pile sprites with 3D models."
  ],
  [
    "Объёмные костры, факелы, жаровни, свечи, люстры и фонари.",
    "Adds 3D campfires, torches, braziers, candles, chandeliers and lanterns."
  ],
  [
    "Включение и отключение применяется после перезапуска игры.",
    "Enabling or disabling takes effect after restarting the game."
  ],
  [
    "Параметры текстур сохранены. Изменения этого раздела применяются по прежним правилам.",
    "Texture settings retain their existing behavior."
  ],
  [
    "Требуется включённая кастомизация 3D.",
    "Requires enabled 3D customization."
  ],
  [
    "Включите кастомизацию 3D.",
    "Enable 3D customization."
  ],
  [
    "Подключите все ресурсы и включите группу «Тела и руки» (Better Bodies / Better Hands).",
    "Connect all resources and enable Bodies and hands (Better Bodies / Better Hands)."
  ],
  [
    "Включите анимацию плащей.",
    "Enable cloak animation."
  ],
  [
    "Тела зверорас",
    "Beast bodies"
  ],
  [
    "Реакции на попадания",
    "Hit reactions"
  ],
  [
    "Анимации персонажа",
    "Character animations"
  ],
  [
    "Тела и руки",
    "Bodies and hands"
  ],
  [
    "Тела и анимации",
    "Bodies and animations"
  ],
  [
    "Окружение",
    "Environment"
  ],
  [
    "Текстуры",
    "Textures"
  ],
  [
    "Раздел",
    "Section"
  ],
  [
    "Перевод",
    "Language"
  ],
  [
    "Заменяет поддерживаемые реакции на попадания, пошатывания и смерть. Применение определяется сохранённым профилем сборки.",
    "Adds supported hit, stagger and death clips. Applied according to the saved build profile."
  ],
  [
    "Заменяет поддерживаемые движения, стойки и повороты. В этой сборке входит в профиль движения Vanilla.",
    "Provides movement clips used by this build: running, sneaking, turning and movement in a combat stance."
  ],
  [
    "Обновляет анимации оружия, стоек и прыжков от первого лица.",
    "Provides first-person weapon actions, stances and jumps. Directional movement from OpenMW is layered over it."
  ],
  [
    "Добавляет направленные движения от первого и третьего лица. Движения первого лица накладываются поверх ReAnimation.",
    "Adds directional walking, running and sneaking for compatible first- and third-person rigs. Original Lua scripts are not executed."
  ],
  [
    "Заменяет тела и соответствующие текстуры кожи. Также предоставляет геометрию большого пальца для кулака от первого лица.",
    "Replaces body meshes and matching skin textures. Also supplies fist-thumb geometry for the first-person hand integration."
  ],
  [
    "Предоставляет основу рук и текстуры кожи для связки Better Hands.",
    "Replaces first-person hands. This build combines them with Robert’s Bodies arms and Better Bodies fist geometry."
  ],
  [
    "Заменяет кисти от первого лица. В сборке работает совместно с Robert’s Bodies и Better Bodies.",
    "Provides replacement beast-race bodies. Unsupported or missing parts retain their existing fallback."
  ],
  [
    "Предоставляет тела зверорас для выбранного профиля тел.",
    "Optional beast-race resources. Missing resources keep the standard beast models."
  ],
  [
    "Заменяет железные перчатки от первого лица, подгоняя их к форме кистей.",
    "Imported hit reactions use a separate resource group. Existing clip fallback remains available."
  ],
  [
    "Дополнительные ресурсы зверорас. Отсутствие этого пакета сохраняет штатные модели зверорас.",
    "Combines movement and first-person action providers in a fixed order. All required resources must be connected."
  ],
  [
    "Ресурсы реакций применяются по сохранённому профилю. Профиль Vanilla сохраняет прежнее поведение.",
    "Connects body meshes, skin, first-person hands and gauntlets as one tested configuration."
  ]
]);
EN.set("Реакции на попадания, пошатывания и смерть для совместимых моделей. Неподдерживаемые клипы используют прежний источник.","Hit, stagger and death animations for compatible rigs. Unsupported clips retain their existing source.");
EN.set("Бег, скрытность, повороты и движение в боевой стойке. Входит в сохранённый профиль движения сборки.","Running, sneaking, turning and movement in a combat stance. Part of the saved build profile.");
EN.set("Движения оружия, стойки и прыжки от первого лица. Движения OpenMW накладываются поверх этого набора.","First-person weapon actions, stances and jumps. OpenMW movement is layered over this set.");
EN.set("Направленные ходьба, бег и скрытность от первого и третьего лица. Оригинальные Lua-скрипты не выполняются.","Directional walking, running and sneaking in first and third person. Original Lua scripts are not executed.");
EN.set("Модели тел и текстуры кожи. Также предоставляет геометрию большого пальца для кулака от первого лица.","Body meshes and skin textures. Also supplies thumb geometry for first-person fists.");
EN.set("Предплечья и текстуры кожи для рук от первого лица. К этой основе присоединяются кисти Better Hands.","First-person arms and skin textures. Better Hands meshes attach to this base.");
EN.set("Кисти от первого лица. Используются вместе с предплечьями Robert’s Bodies и геометрией кулака Better Bodies.","First-person hands. Uses Robert’s Bodies arms and Better Bodies fist geometry.");
EN.set("Модели тел зверорас. При отсутствии совместимых файлов сохраняются стандартные модели.","Beast-race bodies. Missing compatible files retain standard models.");
EN.set("Железные перчатки от первого лица, подогнанные к улучшенным кистям. Другие перчатки сохраняют прежний вид.","First-person iron gauntlets fitted to improved hands. Other gauntlets retain their existing appearance.");
EN.set("Требуется указать путь к файлам игры Skyrim SE.","Requires the path to your Skyrim SE game files.");
EN.set("Сейчас доступна железная броня.","Currently available: iron armor.");
EN.set("Сейчас доступна двуручная стальная секира.","Currently available: two-handed steel battleaxe.");
EN.set("Тела и руки — Better Bodies / Better Hands","Bodies and hands — Better Bodies / Better Hands");
EN.set("Анимация плащей","Cloak animation");
EN.set("Интеграция: BLOODBATH","Integration: BLOODBATH");
EN.set("Автор: BLOODBATH","Author: BLOODBATH");
EN.set("Заменяет поддерживаемые кучи сокровищ в подземельях объёмными моделями.", "Replaces supported dungeon treasure piles with 3D models.");
EN.set("3D-ассеты Morrowind подключены", "Morrowind 3D assets connected");
EN.set("Обновляет декор подземелий. Требуются 3D-ассеты Morrowind.", "Updates dungeon decor. Requires Morrowind 3D assets.");
EN.set("Чтобы увидеть все изменения, войдите в подземелье заново.", "Re-enter the dungeon to see all changes.");
EN.set("Заменяет поддерживаемые источники света объёмными моделями. У горящих источников видно анимированное пламя.", "Replaces supported light fixtures with 3D models. Lit fixtures show animated flames.");
EN.set("Заменяет поддерживаемые кучи сокровищ в подземельях объёмными моделями. Они размещаются на полу, мебели и других поверхностях.", "Shows dungeon caches and treasure piles as 3D models placed on floors, furniture, and other surfaces.");
EN.set("3D-модели выпавших предметов", "3D Dropped Items");
EN.set("Выпавшие и брошенные вещи видны в мире как 3D-предметы. Для вещей без подходящей модели используется завязанный мешочек.", "Dropped items appear as 3D objects in the world. Items without a suitable model appear in a tied pouch.");
EN.set("Выпадение отдельных вещей настраивается в Physical Items (demifiend000).", "Individual drops are configured in Physical Items by demifiend000.");
EN.set("Обновляет модели мебели, погребений и механизмов в подземельях. Чтобы увидеть все изменения, войдите в подземелье заново.", "Updates dungeon furniture, burial props, and mechanisms. Re-enter the dungeon to see all changes.");
EN.set("Тела зверорас","Beast bodies");
EN.set("Реакции на попадания","Hit reactions");
EN.set("Анимации персонажа","Character animations");
EN.set("Тела и руки","Bodies and hands");
EN.set("Тела и анимации","Bodies and animations");
EN.set("Окружение","Environment");
EN.set("Текстуры","Textures");
EN.set("Раздел","Section");
EN.set("Перевод","Language");
EN.set("Дополнительные ресурсы зверорас. Отсутствие этого пакета сохраняет штатные модели зверорас.","Optional beast-race resources. Missing files retain standard beast models.");
EN.set("Ресурсы реакций применяются по сохранённому профилю. Профиль Vanilla сохраняет прежнее поведение.","Reaction resources follow the saved build profile. Vanilla retains the existing behavior.");
EN.set("Единый профиль движения. ReAnimation и OpenMW дополняют друг друга; порядок применения сохраняется.","A fixed movement profile. ReAnimation and OpenMW complement each other in the existing overlay order.");
EN.set("Общая связка тел, кожи, рук и перчаток. Компоненты включаются вместе.","A combined set of bodies, skin, hands and gauntlets. Components are enabled together.");
EN.set("Меняет 2D-облик предметов на карточке персонажа в инвентаре: лицо, броню в пределах её материала, одежду — любую того же типа: верх, полное облачение, низ, обувь, плащ (с учётом поднятого или опущенного капюшона), оружие и щиты в пределах их класса. Облик видите только вы: мир и другие игроки видят прежний. Работает с Paperdoll Enhanced и без него. Выберите предмет в инвентаре — вкладка «2D».","Customize the 2D appearance of items on your inventory paperdoll: face, armor within its material, clothing to any garment of its type: top, full outfit, legs, feet, cloak (with separate hood-up and hood-down cloak looks), weapons and shields within their class. Only you see these changes; the world and other players keep the original appearance. Works with or without Paperdoll Enhanced. Select an inventory item and open the 2D tab.");
EN.set("Меняет 3D-модель предметов на вашем персонаже: броню — на любую модель Morrowind её весового класса, одежду и оружие — на модели того же типа, плюс дополнительные облики из раздела «Предметы и снаряжение», если они подключены. Облик видите только вы: другие игроки видят прежнюю модель. Выберите предмет в инвентаре — вкладка «3D».","Customize 3D equipment on your character: armor can use Morrowind models of the same weight class; clothing and weapons use models of the same type. Only you see these changes; other players keep seeing the original model. Select an inventory item and open the 3D tab.");
EN.set("Выберите 2D-карточку персонажа или 3D-инвентарь. В режиме 2D модели Morrowind продолжают работать в игровом мире, а персонаж и значки предметов в инвентаре остаются двумерными. Paperdoll Enhanced улучшает 2D-карточку.","Choose a 2D paperdoll or a 3D inventory. In 2D mode, Morrowind models remain active in the game world, while the inventory character and item icons stay two-dimensional. Paperdoll Enhanced improves the 2D paperdoll.");
EN.set("Работает без модов · улучшают:","Works without mods · enhanced by:");
EN.set("Перерисовывает 2D-облики в высоком разрешении (женские персонажи)","Repaints the 2D looks in high resolution (female characters)");
EN.set("Better Bodies и Better Hands: броня и одежда сидят на улучшенных телах","Better Bodies and Better Hands: armor and clothing fit the improved bodies");
EN.set("Дополнительные облики","Additional looks");
EN.set("Комплекты снаряжения добавляют варианты во вкладку 3D","Equipment sets add choices to the 3D tab");
EN.set("подключено","connected");
EN.set("не подключено","not connected");
EN.set("Работает и без этих дополнений.","Works with or without these enhancements.");
EN.set("Дополнительные улучшения","Optional enhancements");
EN.set("Используется","In use");
EN.set("Не используется","Not in use");
export const emcLanguage = () => getPref('emcLanguage') === 'ru' ? 'ru' : 'en';
export const setEmcLanguage = language => setPref('emcLanguage',language === 'en' ? 'en' : 'ru');
export function emcText(value) {
  if (emcLanguage() !== 'en' || typeof value !== 'string') return value;
  if (EN.has(value)) return EN.get(value);
  let text=value;
  for (const [ru,en] of [...EN].sort((a,b)=>b[0].length-a[0].length)) text=text.split(ru).join(en);
  return text;
}

EN.set("Предметы и снаряжение","Items and equipment");
EN.set('3D-модели мира', 'World 3D models');
EN.set('3D-ресурсы Morrowind подключены', 'Morrowind 3D assets connected');
EN.set('Растительность и грядки', 'Vegetation and crop beds');
EN.set('Живые пруды', 'Living ponds');
EN.set('У прудов есть объёмное дно, пологие берега и прибрежная растительность. У домов берег огибает стены. Требуется улучшенная вода.', 'Ponds have shaped beds, sloping banks and shoreline vegetation. Their banks curve around walls. Requires Enhanced Water.');
EN.set('Автор: SquidKamer (Low Poly Trees)', 'Author: SquidKamer (Low Poly Trees)');
EN.set('Ресурсы Morrowind: Bethesda Game Studios', 'Morrowind assets: Bethesda Game Studios');
EN.set('Обновлённые деревья, кусты и растения открытого мира используют настройку «Пикселизация ландшафта». Часть растительности и грядок использует модели DFO Online.', 'Updated outdoor trees, shrubs and plants use Landscape pixelation. Selected vegetation and crop beds use DFO Online models.');
EN.set('Заменяет кучки сокровищ и отдельные находки в подземельях объёмными моделями, включая монеты, украшения, книги и снаряжение.', 'Replaces dungeon treasure piles and individual finds with 3D models, including coins, jewelry, books and equipment.');
EN.set('Реквизит поселений и выпавшие предметы', 'Settlement props and dropped items');
EN.set('Переключатель также управляет расставленной мебелью, посудой, инструментами и другими предметами в поселениях. Часть моделей встроена, остальным нужны ресурсы Morrowind.', 'This toggle also controls placed furniture, tableware, tools and other settlement props. Some models are built in. Other models require Morrowind assets.');
EN.set('3D-декор подземелий', '3D dungeon decor');
EN.set('Заменяет спрайты мебели, инструментов, останков и растений в подземельях. Растения используют настройку «Пикселизация ландшафта», реквизит — «Предметы и декор».', 'Replaces dungeon sprites for furniture, tools, remains and plants. Plants use Landscape pixelation, while props use Objects and decor.');
EN.set("Комплекты снаряжения из TES 5","Equipment sets from TES 5");
EN.set("Улучшенные секиры","Improved battleaxes");
EN.set("Броня","Armor");
EN.set("Оружие","Weapons");

EN.set("Кастомизация 3D включена","3D customization enabled");
EN.set("Тела Better Bodies подключены и включены","Better Bodies connected and enabled");
EN.set("Железная броня","Iron armor");
EN.set("Двуручная стальная секира","Two-handed steel battleaxe");
EN.set("Волчьи шкуры: коричневая, белая и чёрная.","Wolf pelts: brown, white and black.");

EN.set("Стальная двуручная секира: длинная рукоять, кожаная обмотка и широкий хват.","Two-handed steel battleaxe: a long haft, leather wrapping and a wide grip.");

EN.set("Двуручные War Axe: длинные рукояти, исходные материалы и широкий хват.","Two-handed War Axes: long hafts, original materials and a wide grip.");

EN.set("Внешность", "Appearance");
EN.set("Общее", "General");
EN.set("Силуэт целиком и голова", "Overall silhouette and head");
EN.set("Грудь", "Chest");
EN.set("Объём, выступ, подъём и расстановка", "Size, projection, lift and spacing");
EN.set("Талия и живот", "Waist and abdomen");
EN.set("Ширина и глубина талии, живот", "Waist width and depth, abdomen");
EN.set("Бёдра и ягодицы", "Hips and glutes");
EN.set("Ширина таза, объём, выступ и подъём ягодиц", "Hip width, glute size, projection and lift");
EN.set("Бёдра, икры и постановка ног", "Thighs, calves and stance");
EN.set("Полнота бёдер и икр, расстановка ног", "Thigh and calf thickness, leg spacing");
EN.set("Плечи, грудная клетка и руки", "Shoulders, rib cage and arms");
EN.set("Плечевой пояс, грудная клетка, руки", "Shoulder girdle, rib cage and arms");
EN.set("Обычная", "Regular");
EN.set("Стройная", "Slender");
EN.set("Атлетичная", "Athletic");
EN.set("Худощавый", "Lean");
EN.set("Обычный", "Regular");
EN.set("Атлетичный", "Athletic");
EN.set("Редактор внешности", "Appearance Editor");
EN.set("Morrowind · персональная настройка персонажа", "Morrowind · Character customization");
EN.set("Отдельный предпросмотр · без экипировки", "Standalone preview · Unequipped");
EN.set("Закрыть редактор", "Close editor");
EN.set("Закрыть", "Close");
EN.set("Предпросмотр модели", "Model preview");
EN.set("Раса, пол, лицо и причёска сохраняются после нажатия «Готово»", "Race, sex, face and hairstyle are saved when you select Done.");
EN.set("Пикселизация превью", "Preview pixelation");
EN.set("Как в игре", "Match game");
EN.set("3D-предпросмотр персонажа", "3D character preview");
EN.set("Загрузка отдельной модели…", "Loading preview model…");
EN.set("Отдалить модель", "Zoom out");
EN.set("Приблизить модель", "Zoom in");
EN.set("Сбросить вид", "Reset view");
EN.set("Облик", "Appearance");
EN.set("Пол, раса, лицо и причёска.", "Sex, race, face and hairstyle.");
EN.set("Пол", "Sex");
EN.set("Пол персонажа", "Character sex");
EN.set("Мужской", "Male");
EN.set("Женский", "Female");
EN.set("Раса", "Race");
EN.set("Раса персонажа", "Character race");
EN.set("Бретон", "Breton");
EN.set("Тёмный эльф", "Dark Elf");
EN.set("Высокий эльф", "High Elf");
EN.set("Имперец", "Imperial");
EN.set("Норд", "Nord");
EN.set("Орк", "Orc");
EN.set("Редгард", "Redguard");
EN.set("Лесной эльф", "Wood Elf");
EN.set("Аргонианин", "Argonian");
EN.set("Каджит", "Khajiit");
EN.set("Лицо", "Face");
EN.set("Причёска", "Hairstyle");
EN.set("Нижнее бельё", "Underwear");
EN.set("В белье", "With underwear");
EN.set("Без белья", "Without underwear");
EN.set("Загрузка выбранных моделей лица и причёски…", "Loading selected face and hairstyle…");
EN.set("Без волос", "Bald");
EN.set("Список моделей лица и причёсок недоступен.", "The face and hairstyle list is unavailable.");
EN.set("Поиск доступных моделей…", "Finding available models…");
EN.set("Не удалось получить список моделей.", "Could not load the model list.");
EN.set("Нет доступных моделей лица", "No faces available");
EN.set("Нет доступных моделей причёсок", "No hairstyles available");
EN.set("Ошибка списка моделей", "Model list error");
EN.set("Пересборка модели…", "Rebuilding model…");
EN.set("Не удалось обновить модель персонажа в игре.", "Could not update the character model in game.");
EN.set("Пропорции тела учитываются при подгонке одежды и брони.", "Clothing and armor are fitted to the body proportions.");
EN.set("Выбор группы частей тела", "Choose a body part group");
EN.set("Пресеты фигуры", "Body presets");
EN.set("Пресет — отправная точка: доведите фигуру ползунками справа.", "Choose a preset, then fine-tune it with the sliders.");
EN.set("Изменения внешности применяются после нажатия «Готово»", "Select Done to apply appearance changes.");
EN.set("Сбросить", "Reset");
EN.set("Готово", "Done");
EN.set("Применение…", "Applying…");
EN.set("Не удалось применить внешность", "Could not apply appearance changes");
EN.set("Пропорции тела", "Body proportions");
EN.set("Обновление пропорций модели…", "Updating body proportions…");
EN.set("Отдельная 3D-сборка недоступна для этого игрового рига.", "A standalone 3D preview is unavailable for this rig.");
EN.set("Не удалось собрать отдельную модель.", "Could not build the preview model.");
EN.set("Собирается отдельная 3D-модель из игровых ресурсов…", "Building a 3D preview from game assets…");
EN.set("Предпросмотр недоступен", "Preview unavailable");
EN.set("Загрузка ресурсов", "Loading assets");
EN.set("Модель собрана, но изображение недоступно.", "The model is ready, but its preview image is unavailable.");
EN.set("Ошибка отображения", "Display error");
EN.set("Мышь: поворот и сдвиг · Колесо: масштаб", "Mouse: rotate and pan · Wheel: zoom");
EN.set("Ошибка предпросмотра", "Preview error");
EN.set("Цвет волос", "Hair color");
EN.set("назад", "previous");
EN.set("вперёд", "next");
EN.set("Объём груди", "Breast size");
EN.set("Выступ груди вперёд", "Breast projection");
EN.set("Высота груди", "Breast lift");
EN.set("Расстояние между грудями", "Breast spacing");
EN.set("Ширина талии спереди", "Waist width");
EN.set("Толщина талии сбоку", "Waist depth");
EN.set("Выступ живота вперёд", "Abdomen projection");
EN.set("Ширина таза", "Hip width");
EN.set("Объём ягодиц", "Glute size");
EN.set("Выступ ягодиц назад", "Glute projection");
EN.set("Подъём ягодиц", "Glute lift");
EN.set("Толщина бёдер", "Thigh thickness");
EN.set("Толщина икр", "Calf thickness");
EN.set("Расстояние между ногами", "Leg spacing");
EN.set("Ширина плеч", "Shoulder width");
EN.set("Ширина грудной клетки", "Rib cage width");
EN.set("Толщина рук", "Arm thickness");
EN.set("Ширина фигуры", "Body width");
EN.set("Толщина фигуры сбоку", "Body depth");
EN.set("Размер головы", "Head size");
EN.set("Исходный", "Original");
EN.set("Чёрный", "Black");
EN.set("Эспрессо", "Espresso");
EN.set("Тёмный каштан", "Dark chestnut");
EN.set("Каштан", "Chestnut");
EN.set("Светлый каштан", "Light chestnut");
EN.set("Тёмно-рыжий", "Dark auburn");
EN.set("Медный", "Copper");
EN.set("Рыжий", "Ginger");
EN.set("Медовый", "Honey");
EN.set("Золотистый", "Golden");
EN.set("Светло-русый", "Light blond");
EN.set("Тёмно-русый", "Dark blond");
EN.set("Пепельный", "Ash blond");
EN.set("Серебристый", "Silver");
EN.set("Седой белый", "White");
EN.set("Тела зверорас (WIP, не доступно на текущий момент)", "Beast Bodies (WIP, currently unavailable)");
EN.set("(WIP, не доступно на текущий момент)", "(WIP, currently unavailable)");
EN.set("Этот переключатель также включает 3D-модели для некоторых расставленных бочек, посуды, тары и инструментов. Некоторые предметы используют встроенные модели без ресурсов Morrowind.", "This setting also enables 3D models for selected placed barrels, tableware, containers and tools. Some props use built-in models without Morrowind assets.");
