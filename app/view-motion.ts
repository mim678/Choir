import {useLayoutEffect,useRef} from 'react';

const motionPreference='(prefers-reduced-motion: no-preference)';

export function scrollBehavior():ScrollBehavior {
 return window.matchMedia(motionPreference).matches?'smooth':'auto';
}

// Fade the existing element so fixed dialogs, sticky tables, scroll and focus keep their positions.
export function useViewTransition<T extends HTMLElement>(view:string) {
 const ref=useRef<T>(null);
 const previous=useRef(view);
 useLayoutEffect(()=>{
  const changed=previous.current!==view;
  previous.current=view;
  const element=ref.current;
  if(!element||!changed||typeof element.animate!=='function')return;
  const preference=window.matchMedia(motionPreference);
  if(!preference.matches)return;
  const animation=element.animate([{opacity:.78},{opacity:1}],{duration:180,easing:'ease-out'});
  animation.id='choir-view';
  const cancel=()=>{if(!preference.matches)animation.cancel()};
  preference.addEventListener('change',cancel);
  return ()=>{
   preference.removeEventListener('change',cancel);
   animation.cancel();
  };
 },[view]);
 return ref;
}
