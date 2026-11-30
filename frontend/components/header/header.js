/**
 * CONTINUUM - componente Header (navbar lateral).
 *
 * Uso na página:
 *   <div id="appHeader" data-role="designer" data-active="painel"></div>
 *   <script src="../../../components/header/header.js"></script>
 *
 * data-role   : designer | doador | empresa (se omitido, usa o perfil da sessão)
 * data-active : chave do item ativo (ver ROLES abaixo)
 *
 * Dispara o evento "header:ready" no document quando a navbar é montada.
 */
(() => {
  "use strict";

  const script = document.currentScript;
  const host = document.getElementById("appHeader");
  if (!host || !script) return;

  const ROOT = new URL("../../", script.src); // raiz do frontend-final/
  const SESSION_KEY = "continuum_sessao";
  const DEFAULT_ROLE = "designer";

  const ICONS = {
    pattern:
      '<path d="M4 4h12c2.2 0 4 1.8 4 4v12H4V4Z"/><path d="M4 12h16M12 4v16" stroke-dasharray="3 2"/>',
    spool:
      '<rect x="5" y="3" width="14" height="3" rx="1"/><rect x="5" y="18" width="14" height="3" rx="1"/><path d="M7 6v12M17 6v12M7 9h10M7 12h10M7 15h10"/>',
    scissors:
      '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8.5 7.5 11.5 11.5M8.5 16.5 20 5"/>',
    needle:
      '<path d="M20 4 11 13"/><ellipse cx="20.5" cy="3.5" rx="1.5" ry="1.5" transform="rotate(-45 20.5 3.5)"/><path d="M11 13c-3 3-5 0-7 3s1 5 4 3"/>',
    mannequin:
      '<line x1="12" y1="17" x2="12" y2="22"/><path d="M9 22H15"/><path d="M8 4C8 3 9.5 2 12 2C14.5 2 16 3 16 4C16 7 18 9 17 12C16 14.5 14 17 12 17C10 17 8 14.5 7 12C6 9 8 7 8 4Z"/>',
  };

  const ROLES = {
    designer: {
      sublogo: "Designer / Confeccionista",
      links: [
        {
          key: "painel",
          label: "Painel",
          icon: "pattern",
          href: "pages/designer/painel/index.html",
        },
        {
          key: "lotes-disponiveis",
          label: "Lotes disponíveis",
          icon: "spool",
          href: "pages/designer/lotes-disponiveis/index.html",
        },
        {
          key: "meus-lotes",
          label: "Meus lotes",
          icon: "scissors",
          href: "pages/designer/meus-lotes/index.html",
          badgeId: "navBadge",
        },
        {
          key: "meus-projetos",
          label: "Meus projetos",
          icon: "needle",
          href: "pages/designer/meus-projetos/index.html",
        },
        {
          key: "perfil",
          label: "Meu perfil",
          icon: "mannequin",
          href: "pages/designer/perfil/index.html",
        },
      ],
    },
    doador: {
      sublogo: "Doador(a)",
      links: [
        {
          key: "painel",
          label: "Painel",
          icon: "pattern",
          href: "pages/doador/painel/index.html",
        },
        {
          key: "perfil",
          label: "Meu perfil",
          icon: "mannequin",
          href: "pages/doador/perfil/index.html",
        },
      ],
    },
    empresa: {
      sublogo: "Corporativo",
      links: [
        {
          key: "painel",
          label: "Painel",
          icon: "pattern",
          href: "pages/empresa/painel/index.html",
        },
        {
          key: "doacoes",
          label: "Doações",
          icon: "scissors",
          href: "pages/empresa/doacoes/index.html",
        },
        {
          key: "lotes",
          label: "Lotes",
          icon: "spool",
          href: "pages/empresa/lotes/index.html",
        },
        {
          key: "projetos",
          label: "Projetos",
          icon: "needle",
          href: "pages/empresa/projetos/index.html",
        },
        {
          key: "perfil",
          label: "Perfil da empresa",
          icon: "mannequin",
          href: "pages/empresa/perfil/index.html",
          managerOnly: true,
        },
        {
          key: "usuarios",
          label: "Equipe & Acessos",
          icon: "pattern",
          href: "pages/empresa/usuarios/index.html",
          managerOnly: true,
        },
      ],
    },
  };

  const readSession = () => {
    try {
      return JSON.parse(sessionStorage.getItem(SESSION_KEY)) || null;
    } catch (error) {
      return null;
    }
  };

  const session = readSession();
  const role = host.dataset.role || session?.perfil || DEFAULT_ROLE;
  const config = ROLES[role] || ROLES[DEFAULT_ROLE];
  const active = host.dataset.active || "";

  const createNavLink = (item) => {
    const link = document.createElement("a");
    link.className = "sidebar__link";
    link.href = new URL(item.href, ROOT).href;
    if (item.key === active) link.setAttribute("aria-current", "page");

    const badge = item.badgeId
      ? `<span class="sidebar__badge" id="${item.badgeId}" style="display:none">0</span>`
      : "";
    link.innerHTML =
      `<svg class="sidebar__icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[item.icon]}</svg>` +
      `<span>${item.label}</span>${badge}`;
    return link;
  };

  const normalizeEmpRole = (r) => {
    const v = String(r || "").toUpperCase();
    if (v === "DIRETOR") return "DIRETOR";
    if (v === "GERENCIADOR" || v === "ADMIN") return "GERENCIADOR";
    if (v === "REGISTRADOR" || v === "OPERADOR") return "REGISTRADOR";
    return v;
  };

  const ROLE_SUBLOGOS = {
    DIRETOR: "Corporativo · Diretor",
    GERENCIADOR: "Corporativo · Gerenciador",
    REGISTRADOR: "Corporativo · Registrador",
  };

  const buildNav = (nav) => {
    const empRole = normalizeEmpRole(session?.perfilEmpresa);
    config.links.forEach((item) => {
      if (item.managerOnly && empRole === "REGISTRADOR") return;
      nav.appendChild(createNavLink(item));
    });
  };

  const setupLogo = () => {
    const logo = host.querySelector("[data-header-logo]");
    if (!logo) return;
    logo.src = new URL("assets/images/logo-circular.png", ROOT).href;
    logo.style.display = "";
  };

  const setupLogout = () => {
    const logout = host.querySelector("[data-header-logout]");
    if (!logout) return;

    logout.href = new URL("pages/auth/login/index.html", ROOT).href;
    logout.addEventListener("click", async (event) => {
      event.preventDefault();
      try {
        sessionStorage.removeItem(SESSION_KEY);
      } catch (error) {
        /* ignore */
      }
      try {
        const { api } = await import(new URL("../../js/shared/api.js", script.src).href);
        api.logout();
      } catch (error) { /* ignore */ }
      window.location.href = logout.href;
    });
  };

  const setupSidebarToggle = () => {
    const layout = document.querySelector(".app-layout");
    const toggle = host.querySelector("#sidebarToggle");
    const restore = host.querySelector("#sidebarRestore");
    if (!layout || !toggle || !restore) return;

    toggle.addEventListener("click", () =>
      layout.classList.add("sidebar-collapsed"),
    );
    restore.addEventListener("click", () =>
      layout.classList.remove("sidebar-collapsed"),
    );
  };

  // Tema: aplicado e controlado por js/shared/theme.js (carregado aqui para todas as telas com sidebar).
  if (!globalThis.ContinuumTheme) {
    const themeScript = document.createElement("script");
    themeScript.src = new URL("../../js/shared/theme.js", script.src).href;
    document.head.appendChild(themeScript);
  }

  const setupTopbar = async () => {
    const main = document.querySelector("main.main-content");
    if (active !== "painel" || !main || !session?.token) return;

    const bar = document.createElement("div");
    bar.className = "topbar";
    bar.innerHTML = `
      <div class="topbar__actions">
        <button data-theme-switch></button>
        <div class="notif">
          <button class="topbar__btn topbar__btn--icon" type="button" aria-expanded="false" aria-controls="notifPanel" aria-label="Notificações" title="Notificações" data-notif-toggle>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
            <span class="notif__badge" data-notif-badge hidden>0</span>
          </button>
          <div class="notif__panel" id="notifPanel" role="dialog" aria-label="Notificações" hidden data-notif-panel>
            <div class="notif__head">
              <strong>Notificações</strong>
              <button class="notif__all" type="button" data-notif-all>Marcar todas como lidas</button>
            </div>
            <ul class="notif__list" data-notif-list></ul>
          </div>
        </div>
      </div>`;
    main.prepend(bar);

    globalThis.ContinuumTheme?.montarTodos();

    const { api } = await import(new URL("../../js/shared/api.js", script.src).href);
    const toggle = bar.querySelector("[data-notif-toggle]");
    const panel = bar.querySelector("[data-notif-panel]");
    const badge = bar.querySelector("[data-notif-badge]");
    const list = bar.querySelector("[data-notif-list]");

    const render = (itens) => {
      const naoLidas = itens.filter((n) => !n.lida).length;
      badge.textContent = naoLidas > 99 ? "99+" : String(naoLidas);
      badge.hidden = naoLidas === 0;
      list.replaceChildren();
      if (!itens.length) {
        const vazio = document.createElement("li");
        vazio.className = "notif__empty";
        vazio.textContent = "Nenhuma notificação.";
        list.appendChild(vazio);
        return;
      }
      itens.slice(0, 30).forEach((n) => {
        const li = document.createElement("li");
        li.className = "notif__item" + (n.lida ? "" : " notif__item--unread");
        li.tabIndex = 0;
        const titulo = document.createElement("strong");
        titulo.textContent = n.titulo || n.tipo;
        const msg = document.createElement("p");
        msg.textContent = n.mensagem || "";
        const data = document.createElement("time");
        data.textContent = n.criadoEm ? new Date(n.criadoEm).toLocaleString("pt-BR") : "";
        li.append(titulo, msg, data);
        if (!n.lida) {
          const ler = () => api.marcarNotificacaoLida(n.id).then(carregar).catch(() => {});
          li.addEventListener("click", ler);
          li.addEventListener("keydown", (e) => e.key === "Enter" && ler());
        }
        list.appendChild(li);
      });
    };

    const carregar = () =>
      api.listarNotificacoes().then((itens) => render(Array.isArray(itens) ? itens : [])).catch(() => {});

    const abrirPainel = (abrir) => {
      panel.hidden = !abrir;
      toggle.setAttribute("aria-expanded", String(abrir));
      if (abrir) carregar();
    };
    toggle.addEventListener("click", () => abrirPainel(panel.hidden));
    document.addEventListener("click", (e) => !bar.contains(e.target) && abrirPainel(false));
    document.addEventListener("keydown", (e) => e.key === "Escape" && !panel.hidden && (abrirPainel(false), toggle.focus()));
    bar.querySelector("[data-notif-all]").addEventListener("click", () =>
      api.marcarTodasNotificacoesLidas().then(carregar).catch(() => {}),
    );
    carregar();
    setInterval(() => document.hidden || carregar(), 60000);
  };

  const mount = (html) => {
    host.innerHTML = html;

    setupLogo();

    const sublogo = host.querySelector("[data-header-sublogo]");
    if (sublogo) {
      const empRole = normalizeEmpRole(session?.perfilEmpresa);
      sublogo.textContent =
        role === "empresa" && ROLE_SUBLOGOS[empRole]
          ? ROLE_SUBLOGOS[empRole]
          : config.sublogo;
    }

    const user = host.querySelector("[data-header-user]");
    if (user && session?.nome) user.textContent = session.nome;

    const nav = host.querySelector("[data-header-nav]");
    if (nav) buildNav(nav);

    setupLogout();
    setupSidebarToggle();
    setupTopbar();

    document.dispatchEvent(new CustomEvent("header:ready"));
  };

  fetch(new URL("header.html", script.src))
    .then((res) => res.text())
    .then(mount)
    .catch(() => mount("<p>Navegação indisponível.</p>"));
})();
