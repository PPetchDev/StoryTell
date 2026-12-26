/**
 * What the root layout (a Server Component) needs for the theme: the inline head script and its
 * constants, with no React import. lib/theme.ts is the client side.
 */
export type Theme = 'dark' | 'light';

export const THEME_KEY = 'storytell.theme';

/**
 * The browser chrome's colour in each theme: the page colour (PWA metadata, so literal; the
 * manifest's own colours stay dark, as they only colour the splash screen).
 */
export const THEME_COLOUR: Record<Theme, string> = { dark: '#1d1356', light: '#ffe6ec' };

/**
 * The drawings every page starts with (app/styles/ink.css), asked for in the theme's own set before the
 * stylesheet is read, so the ground and the first key are there with the words.
 */
const FIRST_DRAWINGS = ['ground-T', 'rule2-T', 'key-yellow-T', 'face-yellow-T'];

/**
 * What a slow line should not carry before the scripts: the type (app/styles/fonts.css), which counts once
 * <html> has `data-come`, and the paper's grain, once that is `all`. On a device's first opening
 * components/theme-sync.tsx sets them, the type when the scripts run and the grain after the first answers
 * of the API; later the browser has them kept, so the head script sets both, and asks for them at once,
 * before the first paint.
 */
export const COME_KEY = 'storytell.come';
export const COME_ATTRIBUTE = 'data-come';
const KEPT_TYPE = ['kanit-regular-latin', 'kanit-medium-latin', 'kanit-semibold-latin', 'kanit-extrabolditalic-latin', 'sarabun-regular-latin', 'sarabun-regular-thai', 'kanit-regular-thai', 'kanit-semibold-thai'];

export const LIGHT_QUERY = '(prefers-color-scheme: light)';

/**
 * The root layout's blocking head script: the same as resolvedTheme and applyTheme, inlined, so the
 * page has its theme before the first paint and before React hydrates. It reads storage safely and
 * falls back to Dark. It also asks for the first drawings, and makes the theme-color meta: one React rendered would be put back on the
 * client with the server's colour, as a second meta.
 */
export const THEME_SCRIPT = `(function(){var t='dark';try{var c=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(c==='light')t='light';else if(c==='system'&&window.matchMedia(${JSON.stringify(
    LIGHT_QUERY,
)}).matches)t='light'}catch(e){}document.documentElement.setAttribute('data-theme',t);var m=document.querySelector('meta[name="theme-color"]');if(!m){m=document.createElement('meta');m.setAttribute('name','theme-color');document.head.appendChild(m)}m.setAttribute('content',t==='light'?${JSON.stringify(
    THEME_COLOUR.light,
)}:${JSON.stringify(THEME_COLOUR.dark)});var p=function(a,h){var l=document.createElement('link');l.rel='preload';l.as=a;if(a==='font')l.crossOrigin='';l.href=h;document.head.appendChild(l)};${JSON.stringify(FIRST_DRAWINGS)}.forEach(function(n){p('image','/ink/1/'+n.replace('T',t)+'.webp')});try{if(localStorage.getItem(${JSON.stringify(COME_KEY)})){document.documentElement.setAttribute(${JSON.stringify(COME_ATTRIBUTE)},'all');p('image','/ink/1/grain.webp');${JSON.stringify(KEPT_TYPE)}.forEach(function(n){p('font','/fonts/1/'+n+'.woff2')})}}catch(e){}})()`;
