// Local-only maintenance. Password is read from stdin, never command-line args.
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,scrypt} from 'node:crypto';
import {promisify} from 'node:util';
import path from 'node:path';
process.umask(0o077);
const db=new DatabaseSync(path.join(process.env.DATA_DIR||'data','choir.sqlite'));
const [action,arg]=process.argv.slice(2);
if(action==='backup'){
 if(!arg||!arg.endsWith('.sqlite'))throw Error('Укажите новый путь .sqlite для резервной копии');
 db.prepare('VACUUM INTO ?').run(arg);console.log('Резервная копия создана');
}else if(action==='reset-password'){
 const user=db.prepare('SELECT id FROM accounts WHERE email=?').get(String(arg||'').toLowerCase());if(!user)throw Error('Аккаунт не найден');
 let input='';for await(const c of process.stdin)input+=c;const password=input.trimEnd();if(password.length<10||password.length>200)throw Error('Нужно от 10 до 200 символов');
 const salt=randomBytes(16).toString('hex'),key=await promisify(scrypt)(password,salt,64);
 db.exec('BEGIN IMMEDIATE');try{db.prepare('UPDATE accounts SET password=? WHERE id=?').run(salt+':'+key.toString('hex'),user.id);db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='auth_challenges'").get())db.prepare('UPDATE auth_challenges SET used=1 WHERE account_id=?').run(user.id);db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}console.log('Пароль изменён, прежние сессии завершены');
}else throw Error('Команды: backup <новый путь.sqlite> | reset-password <email> (пароль через stdin)');
