# Аудит ошибки `package-json-helper@6.2.1`

> **Статус: исправлено в `package-json-helper@6.2.5`.** Проект обновлён до этой версии. Прямой импорт в Node.js, сборка, линтер и все тесты проходят успешно.

## Краткое описание

`package-json-helper@6.2.1` не может быть импортирован в Node.js. Импорт завершается ошибкой:

```text
ReferenceError: Cannot access 'Info' before initialization
```

Причина — циклические зависимости между ESM-модулями пакета и небезопасный порядок их инициализации. Класс `Person` использует класс `Info` в выражении `extends` до того, как модуль `Info.js` завершил инициализацию.

Ошибка воспроизводится и в `package-json-helper@6.2.0`. Версия `6.0.1` в проверенном сценарии работает.

## Окружение проверки

- Node.js: `26.13.1`.
- Проблемные версии: `package-json-helper@6.2.0`, `package-json-helper@6.2.1`.
- Временно использованная рабочая версия: `package-json-helper@6.0.1`.
- Исправленная версия: `package-json-helper@6.2.5`.
- Тип модулей: ECMAScript modules, поскольку пакет содержит `"type": "module"`.

## Как обнаружена ошибка

После обновления зависимостей проекта упали тестовые наборы:

- `src/__tests__/core/Builder.test.ts`;
- `src/__tests__/core/Extractor.test.ts`.

Оба набора импортируют модули проекта, использующие `Package` из `package-json-helper`. Vitest сообщал:

```text
ReferenceError: Cannot access 'Info' before initialization
  at node_modules/package-json-helper/dist/fields/Person.js:2:29
```

Первоначально ошибка проявилась через Vitest, но затем была воспроизведена напрямую в Node.js без системы запуска тестов и без кода проекта.

## Минимальное воспроизведение

Достаточно импортировать `Package`:

```bash
node --input-type=module -e \
  "import { Package } from 'package-json-helper'; console.log(typeof Package)"
```

Фактический результат для `6.2.1`:

```text
file:///.../node_modules/package-json-helper/dist/fields/Person.js:2
export class Person extends Info {
                            ^

ReferenceError: Cannot access 'Info' before initialization
    at file:///.../node_modules/package-json-helper/dist/fields/Person.js:2:29
    at ModuleJob.run (node:internal/modules/esm/module_job:...)
    at async ModuleLoader.evaluate (node:internal/modules/esm/loader:...)
```

До выполнения `console.log` дело не доходит: ошибка возникает на этапе инициализации графа модулей.

Тот же импорт с версией `6.0.1` завершается успешно и выводит:

```text
function
```

## Цепочка зависимостей

В версии `6.2.1` основные файлы связаны следующим образом:

```text
dist/index.js
  └─ Package.js
     └─ core/PackageBase.js
        ├─ fields/Person.js
        │  └─ fields/Info.js
        │     └─ utils/parsers.js
        │        └─ fields/Person.js
        └─ utils/parsers.js
```

Минимальный замкнутый контур:

```text
Person.js → Info.js → parsers.js → Person.js
```

Соответствующие импорты в опубликованном `6.2.1`:

```js
// dist/fields/Person.js
import { Info } from './Info.js';

export class Person extends Info {
  // ...
}
```

```js
// dist/fields/Info.js
import { cast } from '../utils/parsers.js';
import { Link } from './Link.js';

export class Info extends Link {
  // ...
}
```

```js
// dist/utils/parsers.js
import { BugsLocation } from '../fields/BugsLocation.js';
import { Dependency } from '../fields/Dependency.js';
import { DependencyMeta } from '../fields/DependencyMeta.js';
import { ExportMap } from '../fields/ExportMap.js';
import { Funding } from '../fields/Funding.js';
import { ImportMap } from '../fields/ImportMap.js';
import { OverrideMap } from '../fields/OverrideMap.js';
import { Person } from '../fields/Person.js';
import { Repository } from '../fields/Repository.js';
```

Дополнительный контур образуется через `Link.js`:

```text
Info.js → Link.js → parsers.js → BugsLocation.js → Info.js
```

`Link.js` также импортирует `cast` из `parsers.js`, а `parsers.js` импортирует классы, которые прямо или косвенно наследуются от `Info` и `Link`.

## Почему возникает `Cannot access 'Info' before initialization`

ESM создаёт импортированные привязки до выполнения модулей, но значения этих привязок становятся доступны только после инициализации соответствующих объявлений.

Циклические импорты сами по себе допустимы. Например, функция может обратиться к импортированному значению позже, после завершения инициализации всего графа. Наследование класса работает иначе:

```js
export class Person extends Info {}
```

Выражение `extends Info` вычисляется **немедленно во время инициализации `Person.js`**. Если `Info.js` в этот момент ещё ждёт завершения другой ветви циклического графа, привязка `Info` находится во временной мёртвой зоне. Node.js поэтому выбрасывает `ReferenceError`.

Это ошибка времени выполнения, а не ошибка типов. Поэтому TypeScript может успешно собрать проект, но последующий запуск или импорт скомпилированного кода завершится ошибкой.

## Почему версия 6.0.1 работает

Версия `6.0.1` также содержит перекрёстные импорты между `Info`, `Link`, `Person` и `parsers`. Следовательно, корректнее считать регрессией не само появление любого цикла, а изменение структуры импортов и порядка инициализации.

В `6.0.1` файл `lib/core/PackageBase.js` импортирует только:

```js
import { Field } from '../fields/Field.js';
import { cast } from '../utils/parsers.js';
import AbstractPackage from './AbstractPackage.js';
```

В `6.2.1` `PackageBase.js` дополнительно импортирует конкретные классы полей напрямую:

```js
import { BugsLocation } from '../fields/BugsLocation.js';
import { Dependency } from '../fields/Dependency.js';
import { DependencyMeta } from '../fields/DependencyMeta.js';
import { ExportMap } from '../fields/ExportMap.js';
import { Field } from '../fields/Field.js';
import { Funding } from '../fields/Funding.js';
import { ImportMap } from '../fields/ImportMap.js';
import { OverrideMap } from '../fields/OverrideMap.js';
import { Person } from '../fields/Person.js';
import { Repository } from '../fields/Repository.js';
```

Из-за другого порядка обхода графа в `6.2.1` инициализация `Person.js` начинается, пока `Info` ещё не инициализирован. В `6.0.1` проверенный импорт через корневую точку входа проходит в порядке, который успевает инициализировать `Info` до вычисления `Person extends Info`.

Это означает, что работоспособность `6.0.1` зависит от порядка инициализации. Устойчивое исправление должно разорвать зависимость базовых классов от модуля, импортирующего их наследников.

## Влияние на проект

Проблема затрагивает любой код, который импортирует корневую точку входа пакета:

```ts
import { ExportMap, Package } from 'package-json-helper';
```

В текущем проекте это:

- `src/core/Builder.ts`;
- `src/core/Extractor.ts`.

Последствия:

1. Падает запуск собранного приложения или CLI, если загружаются эти модули.
2. Падают тестовые наборы, импортирующие `Builder` или `Extractor`.
3. TypeScript-сборка при этом может завершаться успешно, поскольку объявления типов доступны и компилятор не выполняет граф модулей.
4. Ошибка не связана с Jest, Vitest или настройками их загрузчиков: она воспроизводится напрямую в Node.js.

## Рекомендуемое исправление в `package-json-helper`

### Основной вариант: разделить базовые преобразования и фабрики классов

Из `utils/parsers.js` следует вынести операции, необходимые `Info` и `Link`, в отдельный модуль, который не импортирует классы полей:

```text
utils/scalars.js
  ├─ toString
  ├─ toUrl
  └─ toEmail
```

Тогда зависимости станут однонаправленными:

```text
Info.js ───────┐
               ├─→ utils/scalars.js
Link.js ───────┘

utils/parsers.js → Person.js → Info.js → utils/scalars.js
```

`utils/parsers.js` сможет импортировать `Person`, `Repository`, `BugsLocation` и другие классы, но `Info.js` и `Link.js` больше не будут зависеть от `parsers.js`.

Это устраняет причину ошибки и делает инициализацию независимой от порядка обхода остального графа.

### Дополнительная декомпозиция

Можно дополнительно разделить текущий `parsers.js` на:

- скалярные преобразования и валидаторы;
- преобразования контейнеров (`Map`, `Set`, массивы);
- фабрики конкретных классов полей.

Базовые классы должны зависеть только от нижних уровней этой структуры.

### Что не является устойчивым исправлением

Простое изменение порядка импортов или удаление нескольких прямых импортов из `PackageBase.js` может снова скрыть ошибку, но сохранит циклическую зависимость. Такой результат будет зависеть от выбранной точки входа и порядка обхода модулей.

## Регрессионные проверки для пакета

После исправления рекомендуется проверять опубликованную сборку в отдельном чистом проекте:

```bash
node --input-type=module -e \
  "import { Package, ExportMap, Info, Link, Person } from 'package-json-helper'; console.log('ok')"
```

Также нужны проверки:

1. Импорт каждой публичной точки входа в обычном Node.js.
2. Создание `Package`, чтение `package.json` и сохранение без потери полей.
3. Создание `Person`, `Info`, `Link`, `BugsLocation` и `Repository`.
4. Запуск тех же проверок на минимально поддерживаемой и актуальной версиях Node.js.
5. Проверка именно содержимого публикуемого npm-пакета, а не только исходников через инструмент преобразования кода в тестах.

## Исправление в версии 6.2.5

В `package-json-helper@6.2.5` скалярные преобразования вынесены из `utils/parsers.js` в независимый модуль `utils/scalars.js`.

Теперь `Info.js` импортирует только необходимую функцию:

```js
import { toEmail } from '../utils/scalars.js';
import { Link } from './Link.js';
```

А `parsers.js` импортирует скалярные функции и реэкспортирует `parsers` для сохранения совместимости:

```js
import { parsers, toArray, toEmail, toObject, toString, toUrl } from './scalars.js';

export { parsers } from './scalars.js';
```

В результате базовые классы больше не зависят от модуля, который импортирует их наследников. Цикл `Person.js → Info.js → parsers.js → Person.js` разорван.

Проект обновлён до версии:

```json
"package-json-helper": "6.2.5"
```

Проверка исправленной версии:

```bash
node --input-type=module -e \
  "import { Package, ExportMap, Info, Link, Person } from 'package-json-helper'; console.log(typeof Package, typeof ExportMap, typeof Info, typeof Link, typeof Person)"
```

Результат:

```text
function function function function function
```

Итоговые проверки проекта:

- прямой импорт всех проверенных экспортов в Node.js работает;
- `npm run build` проходит;
- `npm run lint` проходит;
- `npm test` проходит: 4 тестовых файла, 11 тестов.
