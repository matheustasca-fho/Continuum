import { api, STATUS_LOTE } from "../../../js/shared/api.js";

document.addEventListener("DOMContentLoaded", async () => {
  const $ = (id) => document.getElementById(id),
    designer = await api.getDesigner(),
    list = $("projectsList"),
    empty = $("projectsEmpty"),
    dialog = $("projectDialog"),
    consent = $("consentDialog");
  let all = await api.getMeusProjetos(designer.id),
    filter = "todos",
    selected = null;

  // Injeta campos de documentação da peça e processo criativo no modal de conclusão (BE-11.1 a BE-11.4)
  const consentBox = consent?.querySelector(".consent-dialog__card") || consent;
  if (consentBox && !$("pecaProcessoCriativo")) {
    const formFields = document.createElement("div");
    formFields.style.cssText = "display:flex;flex-direction:column;gap:0.6rem;margin:0.75rem 0;text-align:left;";
    formFields.innerHTML = `
      <label style="font-size:0.85rem;font-weight:600;">Nome da Peça *
        <input id="pecaTitulo" type="text" required placeholder="Ex: Jaqueta Patchwork Autoral" style="width:100%;padding:0.45rem;margin-top:0.2rem;border:1px solid var(--color-border);border-radius:6px;" />
      </label>
      <label style="font-size:0.85rem;font-weight:600;">Processo Criativo *
        <textarea id="pecaProcessoCriativo" rows="3" required placeholder="Relate como os materiais foram transformados..." style="width:100%;padding:0.45rem;margin-top:0.2rem;border:1px solid var(--color-border);border-radius:6px;"></textarea>
      </label>
      <label style="font-size:0.85rem;font-weight:600;">Quantidade Produzida *
        <input id="pecaQuantidade" type="number" min="1" value="1" required style="width:100%;padding:0.45rem;margin-top:0.2rem;border:1px solid var(--color-border);border-radius:6px;" />
      </label>
      <label style="font-size:0.85rem;font-weight:600;">Foto da Peça (JPG/PNG até 2MB)
        <input id="pecaFotoInput" type="file" accept="image/jpeg,image/png" style="width:100%;margin-top:0.2rem;" />
      </label>
    `;
    const actionsEl = consentBox.querySelector(".consent-dialog__actions") || $("consentConfirm")?.parentElement;
    if (actionsEl) {
      actionsEl.before(formFields);
    } else {
      consentBox.appendChild(formFields);
    }
  }

  const search = $("searchProjects"),
    filterBar = $("filters"),
    indicator = $("filterIndicator");

  const esc = (v) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);

  const classify = (p) =>
    p.status === STATUS_LOTE.ENVIADO_LOJA
      ? "enviado"
      : String(p.status).startsWith(STATUS_LOTE.FINALIZADO)
        ? "finalizado"
        : "andamento";
  const badgeMod = { andamento: "badge--aguardando", enviado: "badge--aguardando", finalizado: "badge--recebido" };

  const moveIndicator = () => {
    const active = filterBar.querySelector(".filter.is-active");
    if (!active) return;
    indicator.style.width = `${active.offsetWidth}px`;
    indicator.style.transform = `translateX(${active.offsetLeft}px)`;
  };

  filterBar.addEventListener("click", (e) => {
    const btn = e.target.closest(".filter");
    if (!btn) return;
    filterBar.querySelectorAll(".filter").forEach((b) => {
      b.classList.toggle("is-active", b === btn);
      b.setAttribute("aria-selected", String(b === btn));
    });
    filter = btn.dataset.filter;
    moveIndicator();
    render();
  });
  window.addEventListener("resize", moveIndicator);
  search.addEventListener("input", () => render());

  list.addEventListener("click", (e) => {
    const li = e.target.closest(".lote[data-id]");
    if (li && e.target.closest('[data-action="open"]')) open(all.find((p) => String(p.id) === li.dataset.id));
  });

  const render = () => {
    document.querySelectorAll("[data-count]").forEach((el) => {
      const k = el.dataset.count;
      el.textContent = all.filter((p) => k === "todos" || classify(p) === k).length;
    });
    $("totalKg").textContent = all
      .reduce((n, p) => n + (Number(p.pesoKg) || 0), 0)
      .toFixed(1)
      .replace(".", ",");
    $("totalSub").textContent = `${all.length} projeto(s)`;

    const q = search.value.trim().toLowerCase();
    const rows = all.filter(
      (p) =>
        (filter === "todos" || classify(p) === filter) &&
        `${p.tituloPeca || ""} ${p.lote_nome || ""} ${p.codigoLote || ""} ${p.lote?.nomeEmpresa || ""}`.toLowerCase().includes(q),
    );
    empty.hidden = rows.length > 0;
    list.innerHTML = rows
      .map((p) => {
        const img = p.lote?.image;
        return `
          <li class="lote" data-id="${esc(p.id)}">
            <div class="lote__row">
              <div class="${img ? "swatch" : "swatch swatch--stitch"}" ${img ? `style="background-image:url('${esc(img)}')"` : ""}></div>
              <div class="lote__info">
                <h3 class="lote__title">${esc(p.tituloPeca || p.lote_nome || "Projeto")}</h3>
                <p class="lote__meta">
                  <span>${esc(p.codigoLote || "—")}</span>
                  <span class="sep">·</span>
                  <span>${esc(String(p.pesoKg ?? "—").replace(".", ","))} kg</span>
                  ${p.lote?.nomeEmpresa ? `<span class="sep">·</span><span>${esc(p.lote.nomeEmpresa)}</span>` : ""}
                </p>
              </div>
              <div class="lote__aside">
                <span class="badge ${badgeMod[classify(p)]}">${esc(p.status)}</span>
                <button type="button" class="btn-pill" data-action="open">Detalhes</button>
              </div>
            </div>
          </li>`;
      })
      .join("");
  };

  const open = (p) => {
    selected = p;
    $("statusTitle").textContent = p.tituloPeca || p.lote_nome || "Projeto";
    $("projectOrigin").textContent =
      `Empresa Parceira · ${p.lote?.nomeEmpresa || p.lote?.empresaId || ""}`;
    $("projectDescription").textContent =
      p.processoCriativo || p.lote?.descricao || "";
    $("projectDeadline").textContent = p.status;
    $("projectLotCode").textContent = p.codigoLote || "—";
    $("finishProject").hidden = ![
      STATUS_LOTE.EM_PRODUCAO,
      "EM AJUSTE",
    ].includes(p.status);
    dialog.classList.add("project-dialog--visible");
    dialog.setAttribute("aria-hidden", "false");
  };

  $("closeProjectDialog").onclick = () => {
    dialog.classList.remove("project-dialog--visible");
    dialog.setAttribute("aria-hidden", "true");
  };

  $("finishProject").onclick = () => {
    if ($("pecaTitulo") && selected) {
      $("pecaTitulo").value = selected.tituloPeca || "";
    }
    if ($("pecaProcessoCriativo") && selected) {
      $("pecaProcessoCriativo").value = selected.processoCriativo || "";
    }
    consent.classList.add("consent-dialog--visible");
    consent.setAttribute("aria-hidden", "false");
  };

  const lerComoDataUrl = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Não foi possível ler a foto."));
      reader.readAsDataURL(file);
    });

  $("consentCancel").onclick = () => {
    consent.classList.remove("consent-dialog--visible");
    consent.setAttribute("aria-hidden", "true");
  };

  $("consentConfirm").onclick = async () => {
    const processoCriativo = $("pecaProcessoCriativo")?.value.trim() || "";
    const tituloPeca = $("pecaTitulo")?.value.trim() || selected?.tituloPeca || undefined;
    const quantidadePecas = Math.max(1, Number($("pecaQuantidade")?.value) || 1);

    if (!processoCriativo) {
      alert("Por favor, descreva o processo criativo para concluir o projeto.");
      return;
    }

    const file = $("pecaFotoInput")?.files?.[0];
    if (file) {
      if (!["image/jpeg", "image/png"].includes(file.type) || file.size > 2 * 1024 * 1024) {
        alert("Formato de foto inválido ou arquivo acima de 2MB (use apenas JPG/PNG).");
        return;
      }
    }

    try {
      const foto = file ? await lerComoDataUrl(file) : null;
      await api.finalizarProjetoDesigner(selected.id, {
        tituloPeca,
        descricao: processoCriativo,
        processoCriativo,
        quantidadePecas,
        materiais: selected.lote?.material ? [selected.lote.material] : undefined,
        ...(foto ? { fotos: [foto] } : {}),
      });
      all = await api.getMeusProjetos(designer.id);
      consent.classList.remove("consent-dialog--visible");
      consent.setAttribute("aria-hidden", "true");
      dialog.classList.remove("project-dialog--visible");
      dialog.setAttribute("aria-hidden", "true");
      render();
    } catch (error) {
      alert(error.message);
    }
  };

  render();
  requestAnimationFrame(moveIndicator);
});
