// Server-safe: the inline script that applies the saved theme before first paint (so there is no flash of the wrong theme).
// Day is the default across the Kuna Learn paths; night is opt-in.
export const THEME_KEY = "rag30-theme";

export const THEME_SCRIPT = `(function(){try{var d=localStorage.getItem('${THEME_KEY}')==='dark';var r=document.documentElement;r.dataset.theme=d?'dark':'light';r.style.colorScheme=d?'dark':'light'}catch(e){document.documentElement.dataset.theme='light'}})()`;
