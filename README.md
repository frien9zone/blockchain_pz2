# FreightEscrow — практична робота №2, варіант B
Навчальний dApp для ескроу-оплати логістичної послуги. Замовник блокує тестові ERC-20 токени FTT, виконавець підтверджує виконання, замовник приймає роботу. При спорі рішення приймає призначений арбітр. Токени FTT не мають грошової вартості.

## Архітектура
- **PaymentToken** — ERC-20, контрольований мінтинг.
- **UserRegistry** — реєстрація клієнтів/виконавців, ролі арбітра та реєстратора, репутація, сторінки профілів.
- **Escrow** — угоди, дедлайни, спори, pull payments, пауза, EIP-712 meta-delivery, сторінки угод.
- **frontend/** — Vite та ethers.js, EIP-1193 (MetaMask), контроль мережі, транзакції та історія.
- **scripts/indexer.js** — HTTP API подій, локальний кеш, обмежені сторінки, повторне читання останніх 12 блоків.
- **contracts/test/** — лише тестові реалізації (вразливий контракт, експлойт та газові baseline).

## Встановлення й перевірка
Потрібні Node.js (22 LTS рекомендовано), npm, Git.
```bash
npm ci
npm run compile
npm test
npm run coverage
npm run gas
npm run gas:compare
npm run demo
```
Фактичні результати в `results/`: 40 успішних тестів; 100% рядків і 95,16% гілок основних контрактів. Порівняння gas (receipts): createDeal 207713 → 183439; resolveDispute 120912 → 102060. Уразлива копія дозволяє сторонньому контракту перенаправити 100 FTT; виправлена — відхиляє виклик. Докладніше: [SECURITY.md](results/SECURITY.md).

## Локальне розгортання та сценарій
У трьох окремих терміналах:
```bash
# 1 (не закривати)
npm run node
# 2
npm run deploy:local
npm run frontend
# 3
npm run indexer
```
Відкрити http://127.0.0.1:5173/. У MetaMask додати локальну мережу RPC http://127.0.0.1:8545, chain ID 31337, символ ETH. Імпортувати два **локальні тестові** акаунти №1 (client) та №2 (provider) з власного виводу Hardhat node. Не використовувати їх у публічних мережах. Адреси ролей та ABI генеруються deploy-скриптом у frontend/deployments.json і frontend/abis.json. Після перезапуску вузла виконати deploy повторно.

1. Підключити client, зареєструватися замовником.
2. Перемкнутися на provider, зареєструватися виконавцем.
3. Client створює угоду на 100 FTT (approve + createDeal), задає майбутню дату.
4. Provider підтверджує виконання.
5. Client приймає послугу; 100 FTT зараховані до доступних виплат виконавця.
6. Provider натискає «Отримати кошти». Історія оновлюється через індексер або пряме читання журналів.
7. Альтернативи: спір і рішення арбітра; після дедлайну без виконання — повернення; після двох днів від виконання — право виконавця забрати оплату.

Додаткове завдання: виконавець може підписати EIP-712 повідомлення доставки, інший акаунт надсилає підпис і оплачує газ. Скрипт demo та тест перевіряють повний сценарій з окремим relayer. Номер nonce, строк дії та домен захищають від повторів/іншої мережі. Індексер: http://127.0.0.1:8787/events?chainId=31337&limit=50.

## Sepolia — розгорнуто та верифіковано
Контракти розгорнуто 26.12.2026 в Ethereum Sepolia, chain ID 11155111. Усі три вихідні коди підтверджено Sourcify v2 з **exact_match** для створення та runtime.

| Контракт | Адреса / explorer | Верифікований код (Sourcify) |
|---|---|---|
| PaymentToken | [0x5ee2D7d4eb5D5455cF925a0d8bcc58F290Be57d7](https://sepolia.etherscan.io/address/0x5ee2D7d4eb5D5455cF925a0d8bcc58F290Be57d7) | [Exact match](https://repo.sourcify.dev/11155111/0x5ee2D7d4eb5D5455cF925a0d8bcc58F290Be57d7) |
| UserRegistry | [0xDC0b2f7047004Cf0C309e28901a5008a8be740a9](https://sepolia.etherscan.io/address/0xDC0b2f7047004Cf0C309e28901a5008a8be740a9) | [Exact match](https://repo.sourcify.dev/11155111/0xDC0b2f7047004Cf0C309e28901a5008a8be740a9) |
| Escrow | [0xbF0B7C870417da84C54D154F7811C203EcC3CeB5](https://sepolia.etherscan.io/address/0xbF0B7C870417da84C54D154F7811C203EcC3CeB5) | [Exact match](https://repo.sourcify.dev/11155111/0xbF0B7C870417da84C54D154F7811C203EcC3CeB5) |

Результати: results/deployment-sepolia.json, results/sepolia-verification.json. Etherscan використано для огляду транзакцій/адрес, Sourcify — для перевірки вихідного коду (не верифікація Etherscan). Frontend має конфігурацію обох мереж. Для запуску з наявними Sepolia-адресами після npm ci достатньо npm run frontend та вибору Sepolia в MetaMask. Щоб взаємодіяти з уже створеними угодами, потрібні відповідні ролі; для нового повного сценарію розгорніть власну копію.

### Відтворення розгортання
Створити окремі тестові акаунти, отримати тестові ETH для deployer та користувачів. Не використовувати реальні кошти або seed-фразу. Скопіювати .env.example до .env **локально**, вказати SEPOLIA_RPC_URL, DEPLOYER_PRIVATE_KEY (лише окремий тестовий гаманець), публічні CLIENT_ADDRESS, PROVIDER_ADDRESS, ARBITER_ADDRESS. .env і приватні ключі не комітити.
```bash
npm run deploy:sepolia
node scripts/verifySourcify.js
npm run frontend
```
Скрипт розгортає три контракти, призначає ролі, мінтить клієнту 1000 FTT. Опційний ETHERSCAN_API_KEY дає змогу верифікувати код також в Etherscan; verifySourcify.js працює без API-ключа, використовує точний JSON компілятора і потребує curl. Перемкнути MetaMask на Sepolia, chain ID 11155111, повторити кроки 1–6. Особи й адреси у демонстрації навчальні; локальні адреси не є адресами Sepolia.

### Результат реальної угоди
Два окремі тестові акаунти зареєстровано у Sepolia; угоду №1 на 100 FTT створено, виконано, прийнято і оплачено. Стан Released (4), баланс замовника 900 FTT, виконавця 100 FTT, lockedTotal і creditTotal 0. Повні підтверджені receipts та посилання на транзакції: results/sepolia-demo.json; вимірювання розгортання – results/sepolia-deployment-receipts.json. Перші перекази тестового ETH з фіксованим лімітом 21000 gas не виконалися; gas estimate поточної мережі для нових акаунтів був вищим. Повторено з eth_estimateGas + запасом 25%, після чого всі 9 транзакцій демонстрації підтверджено. Скрипт scripts/sepoliaDemo.js використовує локальний файл SEPOLIA_WALLETS_FILE з окремими тестовими ключами, не комітити його. Цей сценарій виконано через RPC; браузерний сценарій з EIP-1193 тестовим адаптером виконано локально.

## Slither
Після npm ci й компіляції в окремому Python venv:
```bash
python -m pip install slither-analyzer==0.11.3
npx hardhat compile --force
slither . --compile-force-framework hardhat --hardhat-ignore-compile --filter-paths 'contracts/test|node_modules' --json results/slither.json
```
Знайдено сім зауважень (одне Medium, шість Low); Slither може повернути ненульовий код через детектори. Відповіді на всі зауваження наведені в results/SECURITY.md. Це не незалежний аудит для використання реальних коштів.

## Автоматична браузерна перевірка
Після локальних запусків встановити Python Playwright і Chromium (`pip install playwright; playwright install chromium`), запустити `python scripts/ui_smoke.py`. Перевірка використовує **тестовий EIP-1193 адаптер до локального Hardhat RPC**, а не встановлене розширення MetaMask. Реальні транзакції в локальному EVM, два акаунти, без ключів у коді. Для тесту потрібна чиста локальна мережа з щойно розгорнутими контрактами. Скріншоти пишуться у results/ui.

## Межі
Це навчальний прототип: арбітр і адміністратор довірені, реєстрація без KYC, спір вимагає рішення арбітра, RPC та індексер не забезпечують production-доступність. Для реальних активів потрібен окремий аудит і механізм вирішення затяжних спорів.
