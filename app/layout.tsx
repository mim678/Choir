import type { Metadata, Viewport } from 'next';
import './globals.css';
export const metadata:Metadata={title:'Созвучие — учёт хора',description:'Спевки, состав хора и посещаемость. Просто и по делу.',manifest:'/manifest.webmanifest',icons:{icon:'/icon.svg',apple:'/icon-192.png'},appleWebApp:{capable:true,statusBarStyle:'default',title:'Созвучие'},robots:{index:false,follow:false}};
export const viewport:Viewport={width:'device-width',initialScale:1,themeColor:'#174d46'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="ru"><body>{children}</body></html>}
