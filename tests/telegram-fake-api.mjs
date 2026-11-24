// Disposable test server only. Not included in the production Docker image.
import https from 'node:https';
import http from 'node:http';
import {PassThrough} from 'node:stream';
import {EventEmitter} from 'node:events';
if(process.env.TELEGRAM_BOT_TOKEN!=='test-only-token'||process.env.DATA_DIR!=='/data-test')throw Error('Fake API requires disposable runtime');
const messages=[];
const original=https.request;
https.request=function(options,callback){
 if(options.hostname!=='api.telegram.org')return original.apply(this,arguments);
 const req=new EventEmitter();req.destroy=()=>req.emit('close');req.end=body=>{
  messages.push({method:options.path.split('/').at(-1),...JSON.parse(body)});
  const response=new PassThrough();response.statusCode=200;
  queueMicrotask(()=>{callback(response);response.end(JSON.stringify({ok:true,result:true}));req.emit('close')});
 };
 return req;
};
http.createServer((req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(messages))}).listen(18611,'0.0.0.0');
