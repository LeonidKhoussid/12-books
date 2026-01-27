#!/bin/bash
# Скрипт управления Telegram ботом через PM2

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

case "$1" in
  start)
    echo "Запуск бота..."
    pm2 start ecosystem.config.js
    pm2 save
    ;;
  stop)
    echo "Остановка бота..."
    pm2 stop iskatel-bot
    pm2 save
    ;;
  restart)
    echo "Перезапуск бота..."
    pm2 restart iskatel-bot
    ;;
  status)
    echo "Статус бота:"
    pm2 status iskatel-bot
    ;;
  logs)
    echo "Логи бота (последние 50 строк):"
    pm2 logs iskatel-bot --lines 50
    ;;
  monitor)
    echo "Мониторинг бота (Ctrl+C для выхода):"
    pm2 monit iskatel-bot
    ;;
  rebuild)
    echo "Пересборка и перезапуск бота..."
    npm run build
    pm2 restart iskatel-bot
    ;;
  *)
    echo "Использование: $0 {start|stop|restart|status|logs|monitor|rebuild}"
    echo ""
    echo "Команды:"
    echo "  start    - Запустить бота"
    echo "  stop     - Остановить бота"
    echo "  restart  - Перезапустить бота"
    echo "  status   - Показать статус"
    echo "  logs     - Показать логи"
    echo "  monitor  - Мониторинг в реальном времени"
    echo "  rebuild  - Пересобрать и перезапустить"
    exit 1
    ;;
esac

exit 0

