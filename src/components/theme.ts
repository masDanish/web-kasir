export const THEME_KEY = "ipos_theme"; // pilihan pribadi
export const THEME_DEFAULT_KEY = "ipos_theme_default"; // bawaan dari pengaturan Tema & Background

/** Dijalankan sebelum halaman tampil agar tema langsung terpasang tanpa kedip: pilihan pribadi, lalu bawaan, lalu tema perangkat. */
export const themeInitScript = `(function(){try{var ok=function(t){return t==="light"||t==="dark"};var t=localStorage.getItem("${THEME_KEY}");if(!ok(t))t=localStorage.getItem("${THEME_DEFAULT_KEY}");if(!ok(t))t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}})();`;
