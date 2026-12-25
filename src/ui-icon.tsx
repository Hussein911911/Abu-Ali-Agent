import React from 'react';

/** Decorative, currentColor icons for the React chrome; no new controls or handlers. */
const shapes = {
  chat: <path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7A8.4 8.4 0 0 1 4 11.5 8.5 8.5 0 0 1 12.5 3h.5a8.5 8.5 0 0 1 8 8v.5z"/>,
  code: <path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>,
  image: <><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  search: <><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></>,
  panel: <><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M14 3v18"/></>,
  down: <path d="m6 9 6 6 6-6"/>,
  back: <path d="M4 4v16M19 6l-6 6 6 6M13 12H4"/>,
  settings: <><path d="m9 3-.6 2.4-2.1 1.2L4 6l-2 3.5 1.7 1.8v1.4L2 14.5 4 18l2.3-.6 2.1 1.2L9 21h6l.6-2.4 2.1-1.2 2.3.6 2-3.5-1.7-1.8v-1.4L22 9.5 20 6l-2.3.6-2.1-1.2L15 3Z"/><circle cx="12" cy="12" r="3"/></>,
  link: <><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7L12 5M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7L12 19"/></>,
};
export function UiIcon({name}:{name:keyof typeof shapes}) {
  return <svg className="ic ui-cue" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{shapes[name]}</svg>;
}
