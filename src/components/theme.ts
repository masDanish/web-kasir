export const THEME_KEY = "ipos_theme";

/** Dijalankan sebelum halaman tampil agar tema tersimpan (atau tema sistem) langsung terpasang tanpa kedip. */
export const themeInitScript = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.dataset.theme=t}catch(e){}})();`;
