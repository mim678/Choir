import React from 'react';
import {createRoot} from 'react-dom/client';
import {setLanguage,getLanguage} from '../lib/i18n.mjs';
import App from '../app/choir-app';
import '../app/globals.css';
let language=getLanguage();try{if(!navigator.onLine){const account=localStorage.getItem('choir:last-user');if(account)language=(localStorage.getItem('choir:language:'+account)||'ru') as typeof language;}}catch{}
setLanguage(language);
createRoot(document.getElementById('root')!).render(<App/>);
