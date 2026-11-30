/**
 * CONTINUUM — Utilitário compartilhado de Loading Dinâmico e Força de Senha
 * Usa a paleta oficial CONTINUUM Craft (#782736, #5e1e2a, #fdf2f4, #f5f2eb, #2d3748)
 */

// Logo revelada em varredura circular (máscara cônica), como se a fita fosse desenhada aos poucos.
const LOGO_URL = new URL("../../assets/images/logo-circular.png", import.meta.url).href;
const MOBIUS_SVG = `<span class="continuum-mobius" aria-hidden="true"><img class="continuum-mobius__trilha" src="${LOGO_URL}" alt="" /><img class="continuum-mobius__fita" src="${LOGO_URL}" alt="" /></span>`;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Ativa/desativa o círculo de loading dinâmico em um botão de submit.
 * @param {HTMLButtonElement|null} btn
 * @param {boolean} active
 * @param {string} [loadingLabel]
 */
// CSS mínimo do spinner, injetado uma vez: páginas como revisão, tag e perfil do doador não carregam global.css.
function garantirEstiloSpinner() {
  if (!globalThis.document || document.getElementById("continuum-btn-spinner-style")) return;
  const style = document.createElement("style");
  style.id = "continuum-btn-spinner-style";
  style.textContent = `
    .btn--loading{display:inline-flex;align-items:center;justify-content:center;gap:.6rem;pointer-events:none;opacity:.96}
    .continuum-btn-spinner{width:1.15rem;height:1.15rem;flex-shrink:0;animation:continuumBtnSpin .85s linear infinite}
    .continuum-btn-spinner__track{stroke:currentColor;opacity:.28;fill:none}
    .continuum-btn-spinner__arc{stroke:currentColor;fill:none;stroke-linecap:round;stroke-dasharray:44 100}
    @keyframes continuumBtnSpin{to{transform:rotate(360deg)}}
    .continuum-tela-loading{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:rgba(245,242,235,.72);backdrop-filter:blur(3px)}
    @property --continuum-ang{syntax:"<angle>";inherits:false;initial-value:0deg}
    .continuum-mobius{position:relative;display:block;width:110px;height:110px}
    .continuum-mobius img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;mix-blend-mode:multiply}
    .continuum-mobius__trilha{opacity:.12}
    .continuum-mobius__fita{-webkit-mask:conic-gradient(from 300deg,#000 var(--continuum-ang),transparent 0);mask:conic-gradient(from 300deg,#000 var(--continuum-ang),transparent 0);animation:continuumMobius 2.2s ease-in-out infinite}
    @keyframes continuumMobius{0%{--continuum-ang:0deg}70%,100%{--continuum-ang:360deg}}
    @media (prefers-reduced-motion:reduce){.continuum-mobius__fita{animation-duration:4s}}`;
  document.head.appendChild(style);
}

// Logo girando no centro da tela enquanto houver alguma ação em andamento (contador cobre botões simultâneos).
// Fica visível ao menos um ciclo da animação: na API local a resposta chega antes do primeiro frame.
const TELA_LOADING_MIN_MS = 1600;
let telaLoadingAtivos = 0;
let telaLoadingDesde = 0;
let telaLoadingTimer = null;
function telaLoading(active) {
  if (!globalThis.document) return;
  telaLoadingAtivos = Math.max(0, telaLoadingAtivos + (active ? 1 : -1));
  let el = document.getElementById("continuumTelaLoading");
  if (telaLoadingAtivos === 0) {
    const resta = TELA_LOADING_MIN_MS - (Date.now() - telaLoadingDesde);
    telaLoadingTimer = setTimeout(() => {
      if (telaLoadingAtivos === 0) document.getElementById("continuumTelaLoading")?.remove();
    }, Math.max(0, resta));
    return;
  }
  clearTimeout(telaLoadingTimer);
  if (el) return;
  telaLoadingDesde = Date.now();
  el = document.createElement("div");
  el.id = "continuumTelaLoading";
  el.className = "continuum-tela-loading";
  el.setAttribute("role", "status");
  el.setAttribute("aria-label", "Carregando");
  el.innerHTML = MOBIUS_SVG;
  document.body.appendChild(el);
}

export function setButtonLoading(btn, active, loadingLabel = "Processando…", comTela = true) {
  if (!btn) return;
  if (active) {
    garantirEstiloSpinner();
    if (comTela && !btn.classList.contains("btn--loading")) {
      btn.dataset.telaLoading = "1";
      telaLoading(true);
    }
    if (!btn.dataset.originalHtml) {
      btn.dataset.originalHtml = btn.innerHTML;
    }
    btn.disabled = true;
    btn.classList.add("btn--loading");
    btn.setAttribute("aria-busy", "true");
    btn.innerHTML = `
      <svg class="continuum-btn-spinner" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle class="continuum-btn-spinner__track" cx="12" cy="12" r="9" stroke-width="2.6"></circle>
        <circle class="continuum-btn-spinner__arc" cx="12" cy="12" r="9" stroke-width="2.6"></circle>
      </svg>
      <span>${loadingLabel}</span>
    `;
  } else {
    if (btn.dataset.telaLoading) {
      delete btn.dataset.telaLoading;
      telaLoading(false);
    }
    btn.disabled = false;
    btn.classList.remove("btn--loading");
    btn.removeAttribute("aria-busy");
    if (btn.dataset.originalHtml) {
      btn.innerHTML = btn.dataset.originalHtml;
      delete btn.dataset.originalHtml;
    }
  }
}

/**
 * Executa uma ação assíncrona exibindo o círculo de loading dinâmico CONTINUUM
 * no botão e sobre o card/container informado, com etapas dinâmicas.
 *
 * @param {Object} opts
 * @param {HTMLButtonElement|null} [opts.button] - Botão acionado
 * @param {HTMLElement|null} [opts.container] - Card onde o overlay circular aparece
 * @param {string} [opts.title] - Título principal do overlay
 * @param {string[]} [opts.steps] - Mensagens dinâmicas de progresso
 * @param {string} [opts.buttonLabel] - Rótulo temporário no botão
 * @param {string} [opts.successText] - Mensagem breve de conclusão antes de fechar/redirecionar
 * @param {number} [opts.minDuration] - Tempo mínimo (ms) para percepção fluida da animação
 * @param {Function} opts.task - Função assíncrona da operação de cadastro
 */
export async function runWithDynamicLoading({
  button = null,
  container = null,
  title = "Processando cadastro",
  steps = [
    "Validando informações…",
    "Sincronizando com a rede circular…",
    "Preparando seu acesso…",
  ],
  buttonLabel = "Cadastrando…",
  successText = "Cadastro confirmado!",
  minDuration = 920,
  task,
}) {
  const isAutomated = typeof window === "undefined" || !window.requestAnimationFrame;
  const effectiveMin = isAutomated ? 0 : minDuration;

  setButtonLoading(button, true, buttonLabel, false);

  let overlay = null;
  let stepEl = null;
  let fillEl = null;
  let coreEl = null;
  let titleEl = null;
  let timer1 = null;
  let timer2 = null;

  if (container && typeof document !== "undefined") {
    garantirEstiloSpinner();
    container.classList.add("continuum-loader-host");
    container.setAttribute("aria-busy", "true");

    overlay = document.createElement("div");
    overlay.className = "continuum-loader-overlay";
    overlay.setAttribute("role", "status");
    overlay.setAttribute("aria-live", "polite");
    overlay.innerHTML = `
      <div class="continuum-loader-ring" aria-hidden="true">
        ${MOBIUS_SVG}
        <span class="continuum-loader-ring__core"></span>
      </div>
      <span class="continuum-loader__kicker">CONTINUUM · ECOSSISTEMA CIRCULAR</span>
      <p class="continuum-loader__title">${title}</p>
      <p class="continuum-loader__step">${steps[0] || "Processando…"}</p>
      <div class="continuum-loader__bar" aria-hidden="true">
        <div class="continuum-loader__bar-fill"></div>
      </div>
    `;

    stepEl = overlay.querySelector(".continuum-loader__step");
    fillEl = overlay.querySelector(".continuum-loader__bar-fill");
    coreEl = overlay.querySelector(".continuum-loader-ring__core");
    titleEl = overlay.querySelector(".continuum-loader__title");

    container.appendChild(overlay);
    requestAnimationFrame(() => overlay?.classList.add("is-visible"));

    if (effectiveMin > 0 && steps.length > 1) {
      timer1 = setTimeout(() => {
        if (stepEl && steps[1]) stepEl.textContent = steps[1];
        if (fillEl) fillEl.style.width = "68%";
      }, Math.round(effectiveMin * 0.36));

      timer2 = setTimeout(() => {
        if (stepEl && steps[2]) stepEl.textContent = steps[2];
        if (fillEl) fillEl.style.width = "90%";
      }, Math.round(effectiveMin * 0.72));
    }
  }

  const startedAt = Date.now();
  try {
    const result = await task();
    const elapsed = Date.now() - startedAt;
    if (elapsed < effectiveMin) {
      await wait(effectiveMin - elapsed);
    }

    if (overlay) {
      overlay.classList.add("is-success");
      if (coreEl) coreEl.textContent = "✓";
      if (titleEl) titleEl.textContent = successText;
      if (stepEl) stepEl.textContent = "Tudo pronto!";
      if (fillEl) fillEl.style.width = "100%";
      if (effectiveMin > 0) await wait(260);
    }

    return result;
  } finally {
    clearTimeout(timer1);
    clearTimeout(timer2);
    if (overlay) {
      overlay.classList.remove("is-visible");
      setTimeout(() => overlay?.remove(), 180);
    }
    if (container) {
      container.removeAttribute("aria-busy");
    }
    setButtonLoading(button, false);
  }
}

/**
 * Avalia rapidamente a força de uma senha (0 a 4) para feedback dinâmico nos cadastros.
 * @param {string} raw
 */
export function evaluatePasswordStrength(raw) {
  const val = String(raw || "");
  if (!val) return { score: 0, label: "Mín. 8 caracteres", tone: "idle" };
  if (val.length < 8) {
    return {
      score: 1,
      label: `Faltam ${8 - val.length} caractere(s)`,
      tone: "weak",
    };
  }
  let score = 2;
  if (/[A-Z]/.test(val) && /[a-z]/.test(val)) score += 1;
  if (/\d/.test(val) || /[^A-Za-z0-9]/.test(val)) score += 1;
  if (score === 2) return { score: 2, label: "Senha válida · Boa", tone: "fair" };
  if (score === 3) return { score: 3, label: "Senha forte", tone: "good" };
  return { score: 4, label: "Senha excelente", tone: "strong" };
}
