import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '@/app/chatgpt-auth';
import { handleApi } from '@/lib/api';
export const dynamic='force-dynamic';
const handler=(request:Request)=>handleApi(request,env.DB!,getChatGPTUser);
export const GET=handler;export const POST=handler;export const DELETE=handler;
