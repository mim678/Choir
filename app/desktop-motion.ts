import {useLayoutEffect,useRef} from 'react';

// Animate the existing DOM: navigation must not remount forms or reset scroll/focus.
export function useDesktopTransition<T extends HTMLElement>(view:string){
 const ref=useRef<T>(null);
 const previous=useRef(view);
 useLayoutEffect(()=>{
  const changed=previous.current!==view;
  previous.current=view;
  const element=ref.current;
  // A newly mounted child is already covered by its parent's navigation transition.
  if(!element||!changed)return;
  const media=window.matchMedia('(min-width: 761px) and (prefers-reduced-motion: no-preference)');
  let animation:Animation|undefined;
  if(media.matches){
   // Opacity only: transformed ancestors would reposition fixed dialogs and sticky tables.
   animation=element.animate([{opacity:.8},{opacity:1}],{duration:220,easing:'cubic-bezier(.2,.7,.2,1)'});
   animation.id='desktop-view';
  }
  const cancel=()=>{if(!media.matches)animation?.cancel()};
  media.addEventListener('change',cancel);
  return()=>{animation?.cancel();media.removeEventListener('change',cancel)};
 },[view]);
 return ref;
}
