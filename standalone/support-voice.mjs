import {spawn} from 'node:child_process';
// MediaRecorder in Chromium produces WebM; Telegram voice messages require Ogg/Opus.
// Pipes, a fixed command and a restricted protocol list avoid executable filenames/URLs.
export function voiceToOgg(bytes){
 return new Promise((resolve,reject)=>{
  const child=spawn('ffmpeg',['-hide_banner','-loglevel','error','-protocol_whitelist','pipe','-i','pipe:0','-vn','-t','300','-c:a','libopus','-b:a','32k','-f','ogg','pipe:1'],{stdio:['pipe','pipe','pipe']});
  const chunks=[];let size=0;let failed=false;
  const finishError=()=>{if(!failed){failed=true;reject(new Error('Voice conversion unavailable'));}child.kill('SIGKILL');};
  const timer=setTimeout(finishError,60000);child.on('error',finishError);
  child.stdout.on('data',c=>{size+=c.length;if(size>20*1024*1024)finishError();else chunks.push(c)});
  child.stderr.resume();child.stdin.on('error',()=>{});
  child.on('close',code=>{clearTimeout(timer);if(code!==0||!size||failed)finishError();else resolve(Buffer.concat(chunks));});
  child.stdin.end(bytes);
 });
}
