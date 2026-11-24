import https from 'node:https';
import {PassThrough} from 'node:stream';
import {EventEmitter} from 'node:events';
import {appendFileSync,readFileSync} from 'node:fs';
if(process.env.TELEGRAM_BOT_TOKEN!=='support-disposable-token'||process.env.DATA_DIR!=='/data')throw Error('Disposable runtime only');
https.request=(options,callback)=>{
 if(options.hostname!=='api.telegram.org')throw Error('Unexpected HTTPS');
 const req=new EventEmitter();req.destroy=()=>req.emit('close');
 req.end=async body=>{
  let data,file;
  if(options.headers['Content-Type'].startsWith('multipart/')){
   const fields=await new Request('https://example.test',{method:'POST',headers:{'Content-Type':options.headers['Content-Type']},body}).formData();data={};
   for(const [key,value]of fields){if(typeof value==='string')data[key]=value;else file={key,name:value.name,size:value.size,head:Buffer.from(await value.arrayBuffer()).subarray(0,8).toString('hex')};}
  }else data=JSON.parse(body);
  const method=options.path.split('/').at(-1),number=Number((data.text||data.caption||'').match(/обращение №(\d+)/i)?.[1]||0);
  appendFileSync('/data/support-transport.jsonl',JSON.stringify({method,data,file})+'\n');
  const response=new PassThrough();response.statusCode=200;
  const result=method==='getFile'?{file_path:'voice/voice.ogg'}:{message_id:(file?200000:100000)+number+(number?0:Math.floor(Math.random()*90000))};
  queueMicrotask(()=>{callback(response);response.end(JSON.stringify({ok:true,result}));req.emit('close');});
 };
 return req;
};
https.get=(options,callback)=>{
 if(options.hostname!=='api.telegram.org'||!options.path.startsWith('/file/botsupport-disposable-token/'))throw Error('Unexpected download');
 const req=new EventEmitter();req.destroy=()=>req.emit('close');
 queueMicrotask(()=>{const response=new PassThrough();response.statusCode=200;callback(response);response.end(readFileSync('/data/voice.ogg'));req.emit('close');});return req;
};
