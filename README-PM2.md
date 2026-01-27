# Управление Telegram ботом через PM2

## Статус

Бот настроен для работы через PM2 и автоматически запускается при перезагрузке сервера.

## Быстрые команды

### Использование скрипта управления:
```bash
cd /root/12-books
./pm2-manage.sh [команда]
```

Доступные команды:
- `start` - Запустить бота
- `stop` - Остановить бота
- `restart` - Перезапустить бота
- `status` - Показать статус
- `logs` - Показать логи (последние 50 строк)
- `monitor` - Мониторинг в реальном времени
- `rebuild` - Пересобрать и перезапустить

### Прямые команды PM2:

```bash
# Статус
pm2 status

# Логи
pm2 logs iskatel-bot

# Перезапуск
pm2 restart iskatel-bot

# Остановка
pm2 stop iskatel-bot

# Запуск
pm2 start ecosystem.config.js

# Сохранить текущий список процессов
pm2 save

# Мониторинг
pm2 monit
```

## Автозапуск

PM2 настроен для автоматического запуска при перезагрузке сервера через systemd.

Проверка автозапуска:
```bash
systemctl status pm2-root
```

Если нужно отключить автозапуск:
```bash
pm2 unstartup systemd
```

Если нужно включить автозапуск заново:
```bash
pm2 startup systemd -u root --hp /root
pm2 save
```

## Логи

Логи сохраняются в:
- `/root/12-books/logs/pm2-out.log` - стандартный вывод
- `/root/12-books/logs/pm2-error.log` - ошибки

Просмотр логов в реальном времени:
```bash
pm2 logs iskatel-bot
```

## Пересборка после изменений

После изменения кода:
```bash
cd /root/12-books
npm run build
pm2 restart iskatel-bot
```

Или используйте скрипт:
```bash
./pm2-manage.sh rebuild
```

## Конфигурация

Конфигурация PM2 находится в файле `ecosystem.config.js`.

Основные параметры:
- `name`: iskatel-bot
- `script`: ./dist/index.js
- `instances`: 1
- `autorestart`: true (автоматический перезапуск при падении)
- `max_memory_restart`: 500M (перезапуск при превышении памяти)

