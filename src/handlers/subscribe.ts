import { Context } from 'grammy';
import { getBackToMenuKeyboard } from '../utils/keyboards';
import { config } from '../config';

export async function handleSubscribeMenu(ctx: Context) {
  const channelUrl = config.telegramChannelUrl;
  
  if (!channelUrl) {
    await ctx.reply(
      '🔔 Подписка на новинки\n\n' +
      'К сожалению, ссылка на канал не настроена. Обратитесь к администратору.',
      { reply_markup: getBackToMenuKeyboard() }
    );
    return;
  }

  await ctx.reply(
    '🔔 Подписка на новинки\n\n' +
    'Подпишитесь на наш Telegram канал, чтобы быть в курсе новых поступлений книг!',
    { 
      reply_markup: {
        inline_keyboard: [
          [{ text: '📢 Перейти в канал', url: channelUrl }],
        ],
      },
    }
  );
  
  await ctx.reply(
    'Нажмите на кнопку выше, чтобы перейти в канал и подписаться.',
    { reply_markup: getBackToMenuKeyboard() }
  );
}

export async function handleSubscribeConfirm(ctx: Context) {
  // This function is no longer needed, but kept for compatibility
  await handleSubscribeMenu(ctx);
}


