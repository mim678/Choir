const healthCommand = /^\/health ([A-Za-z0-9_-]{6,64})$/;

export async function handleMonitorUpdate(update, health, send, monitorId = Number(process.env.TELEGRAM_MONITOR_BOT_ID)) {
  const message = update.message;
  const sender = update.callback_query?.from ?? message?.from;
  const text = typeof message?.text === 'string' ? message.text : '';
  if (sender?.id !== monitorId || sender?.is_bot !== true) {
    return sender?.is_bot === true || sender?.id === monitorId || /^\/health(?:\s|@|$)/.test(text);
  }
  if (update.callback_query || message?.chat?.type !== 'private' || message.chat.id !== monitorId) return true;
  const match = healthCommand.exec(text);
  if (!match) return true;

  let ok = false;
  try {
    ok = health({fresh: true}).ok === true;
  } catch {
    // Reply even if a component cannot run its check.
  }
  try {
    await send('sendMessage', {chat_id: monitorId, text: (ok ? 'HEALTH_OK ' : 'HEALTH_ERROR ') + match[1]});
  } catch {
    console.error('Telegram observer reply failed');
  }
  return true;
}
