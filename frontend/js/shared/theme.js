/*
 * Tema claro/escuro do CONTINUUM.
 * - Aplica o tema salvo assim que carrega (vale para todas as telas que incluem este script).
 * - Transforma todo <button data-theme-switch> em seletor sol/lua.
 * A escolha fica em localStorage (por navegador), então segue do login para as demais páginas.
 */
(() => {
  const KEY = "continuum.theme";
  const root = document.documentElement;

  const ler = () => {
    try { return localStorage.getItem(KEY); } catch { return null; }
  };
  const aplicar = (tema) => {
    root.dataset.theme = tema;
    try { localStorage.setItem(KEY, tema); } catch { /* ignore */ }
    document.querySelectorAll("[data-theme-switch]").forEach((b) =>
      b.setAttribute("aria-checked", String(tema === "dark")),
    );
  };

  const salvo = ler();
  if (salvo) root.dataset.theme = salvo;

  const ICONE_SOL =
    '<svg class="theme-switch__sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const ICONE_LUA =
    '<svg class="theme-switch__moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';

  const montar = (btn) => {
    if (btn.dataset.themeSwitchReady) return;
    btn.dataset.themeSwitchReady = "1";
    btn.type = "button";
    btn.classList.add("theme-switch");
    btn.setAttribute("role", "switch");
    btn.setAttribute("aria-label", "Modo escuro");
    btn.title = "Modo escuro";
    btn.setAttribute("aria-checked", String(root.dataset.theme === "dark"));
    btn.innerHTML = `${ICONE_SOL}<span class="theme-switch__knob"></span>${ICONE_LUA}`;
    btn.addEventListener("click", () =>
      aplicar(root.dataset.theme === "dark" ? "light" : "dark"),
    );
  };

  const montarTodos = () => document.querySelectorAll("[data-theme-switch]").forEach(montar);
  globalThis.ContinuumTheme = { montarTodos };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", montarTodos);
  } else {
    montarTodos();
  }
})();
