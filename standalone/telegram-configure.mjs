// Run inside the configured app container. No tokens or webhook secrets are printed.
import {telegramApi} from './telegram-api.mjs';
const {TELEGRAM_BOT_TOKEN:token, TELEGRAM_BOT_USERNAME:username, TELEGRAM_PROXY:proxy,
 TELEGRAM_WEBHOOK_SECRET:secret, APP_ORIGIN:origin} = process.env;
if(!token||!username||!secret||!origin)throw Error('Telegram server configuration is incomplete');
const call=telegramApi(token,proxy),me=await call('getMe'),before=await call('getWebhookInfo');
if(me.username.toLowerCase()!==username.toLowerCase())throw Error('Telegram bot identity mismatch');
const url=new URL('/telegram/webhook',origin).href;
if(process.argv.includes('--apply')){
 if(before.url&&before.url!==url)throw Error('Bot already has a different webhook; review its owner before changing it');
 await call('setMyCommands',{commands:[{command:'start',description:'Открыть Созвучие и привязать аккаунт'},{command:'help',description:'Как получать коды входа и сброса пароля'}]});
 if(process.env.TELEGRAM_DELIVERY==='polling'){if(before.url)await call('deleteWebhook',{drop_pending_updates:false});}
 else await call('setWebhook',{url,secret_token:secret,allowed_updates:['message','callback_query'],max_connections:10,drop_pending_updates:false,...(process.env.TELEGRAM_WEBHOOK_IP?{ip_address:process.env.TELEGRAM_WEBHOOK_IP}:{})});
}
const webhook=await call('getWebhookInfo');
console.log(JSON.stringify({delivery:process.env.TELEGRAM_DELIVERY||'webhook',bot:me.username,id:me.id,webhook:webhook.url,pendingUpdates:webhook.pending_update_count,ipAddress:webhook.ip_address,
 lastError:webhook.last_error_message||null,lastErrorAt:webhook.last_error_date||null,allowedUpdates:webhook.allowed_updates},null,2));
