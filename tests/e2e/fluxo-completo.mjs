// E2E do fluxo completo do CONTINUUM contra a API real (docker compose up, porta 8000).
// Uso: node tests/e2e/fluxo-completo.mjs [baseUrl]
// Cria dados fictícios (CPF/CNPJ válidos gerados) no banco configurado no .env.
// Cobre: empresa -> doador/doações -> lote -> designer (reserva, R1, recebimento, finalização)
//        -> revisão com checklist -> QR/peça pública, além de cenários de concorrência.

import { BASE, req, gerarCpf, gerarCnpj } from "../lib/api.mjs";

const SENHA = "Senha1234";
const sufixo = Date.now().toString().slice(-6);

let falhas = 0;
let passos = 0;
const ok = (cond, msg, extra) => {
  passos++;
  if (cond) {
    console.log(`  ✔ ${msg}`);
  } else {
    falhas++;
    console.log(`  ✘ ${msg}`);
    if (extra !== undefined) console.log("    ->", JSON.stringify(extra).slice(0, 600));
  }
  return cond;
};
const etapa = (t) => console.log(`\n## ${t}`);

const endereco = {
  cep: "01001000",
  logradouro: "Praça da Sé",
  numero: "100",
  bairro: "Sé",
  cidade: "São Paulo",
  uf: "SP",
  complemento: "",
};

async function login(perfil, identificador) {
  const r = await req("POST", "/auth/login", { body: { perfil, identificador, senha: SENHA } });
  ok(r.ok && r.data?.token, `login ${perfil} (${identificador})`, r.json);
  return r.data?.token;
}

async function criarDesigner(cpf, nome) {
  const r = await req("POST", "/designers", {
    body: {
      tipoPessoa: "PF",
      documento: cpf,
      nome,
      nomeProfissional: nome,
      email: `designer${cpf}@e2e.test`,
      telefone: "11987654321",
      ...endereco,
      senha: SENHA,
      maioridadeConfirmada: true,
      termosAceitos: true,
      consentimentoPerfilPublico: true,
      consentimentoUsoImagem: true,
      especialidades: [],
    },
  });
  ok(r.ok, `cadastro designer ${nome}`, r.json);
  return login("designer", cpf);
}

async function main() {
  console.log(`API: ${BASE}`);
  const cnpj = gerarCnpj();
  const cpfDoador = gerarCpf();
  const cpfDesigner = gerarCpf();
  const cpfDesigner2 = gerarCpf();

  // ---------------------------------------------------------------- EMPRESA
  etapa("1. Empresa: cadastro e login");
  let r = await req("POST", "/empresas", {
    body: {
      empresa: {
        cnpj,
        razaoSocial: `E2E Têxtil ${sufixo} LTDA`,
        nomeFantasia: `E2E Têxtil ${sufixo}`,
        email: `empresa${sufixo}@e2e.test`,
        telefone: "1133334444",
        aceitaRetirada: true,
        ...endereco,
      },
      administrador: {
        nome: "Admin E2E",
        email: `admin${sufixo}@e2e.test`,
        telefone: "11999998888",
        senha: SENHA,
      },
      pagamento: { plano: "mensal", metodo: "pix" },
    },
  });
  ok(r.ok, "cadastro empresa com assinatura", r.json);
  const tokEmp = await login("empresa", cnpj);
  r = await req("GET", "/empresas/me", { token: tokEmp });
  ok(r.ok && r.data?.cnpj === cnpj, "GET /empresas/me retorna a empresa logada", r.json);

  // ---------------------------------------------------------------- DOADOR
  etapa("2. Doador: cadastro, login e doações (gamificação)");
  r = await req("POST", "/doadores", {
    body: {
      nome: "Doador E2E",
      cpf: cpfDoador,
      email: `doador${cpfDoador}@e2e.test`,
      telefone: "11988887777",
      ...endereco,
      termosAceitos: true,
      senha: SENHA,
    },
  });
  ok(r.ok, "cadastro doador", r.json);
  const tokDoador = await login("doador", cpfDoador);

  const idsDoacao = [];
  for (let i = 1; i <= 5; i++) {
    r = await req("POST", "/empresas/me/doacoes", {
      token: tokEmp,
      body: { cpfInformado: cpfDoador, tipoPeca: "Retalho de jeans", pecas: 2, pesoKg: 1.5, observacoes: `E2E ${i}` },
    });
    ok(r.ok, `doação ${i}/5 registrada`, r.json);
    const id = r.data?.id ?? r.data?.doacao?.id ?? r.data?.idDoacao;
    if (id) idsDoacao.push(String(id));
  }
  r = await req("GET", "/doadores/me/estatisticas", { token: tokDoador });
  ok(r.ok, "estatísticas do doador", r.json);
  const cupons = r.data?.cupons ?? [];
  ok(Array.isArray(cupons) && cupons.length >= 1, "5 doações geram ao menos 1 cupom", r.data);

  // cupom fica em DESCONTO: uso único
  const codCupom = cupons[0]?.codigo;
  const usos = await Promise.all([1, 2].map(() => req("POST", `/cupons/${codCupom}/utilizacao`, { token: tokEmp, body: { codigo: codCupom } })));
  ok(usos.filter((u) => u.ok).length === 1, "cupom usado 2x em paralelo: só 1 uso aceito", usos.map((u) => u.json));
  r = await req("GET", `/cupons/${codCupom}`, { token: tokEmp });
  ok(r.data?.status === "Utilizado", "cupom aparece como Utilizado", r.json);

  // cupom duplicado: dois painéis abertos ao mesmo tempo após a 5ª doação
  const paralelos = await Promise.all([1, 2, 3].map(() => req("GET", "/doadores/me/estatisticas", { token: tokDoador })));
  const qtd = paralelos.map((p) => (p.data?.cupons ?? []).length);
  ok(new Set(qtd).size === 1 && qtd[0] === cupons.length, "painel aberto em paralelo não duplica cupom", qtd);

  // ---------------------------------------------------------------- LOTES
  etapa("3. Empresa: criação de lotes");
  const lotes = [];
  for (let i = 1; i <= 3; i++) {
    r = await req("POST", "/lotes", {
      token: tokEmp,
      body: {
        titulo: `E2E Lote ${i} ${sufixo}`,
        descricao: "Retalhos de jeans para upcycling",
        pesoKg: 3,
        quantidadePecas: 10,
        briefing: { ideiaMarca: "Jaqueta patchwork", expectativa: "Peça única", liberdadeCriativa: "Alta", prazoProducaoDias: 30 },
        doacoesVinculadas: i === 1 ? idsDoacao.slice(0, 2) : [],
      },
    });
    ok(r.ok && r.data?.status === "DISPONÍVEL", `lote ${i} criado DISPONÍVEL (${r.data?.codigo})`, r.json);
    lotes.push(r.data);
  }
  ok(new Set(lotes.map((l) => l?.codigo)).size === 3, "códigos de lote únicos", lotes.map((l) => l?.codigo));
  ok(lotes.every((l) => /^L\d{3,}\d{8}$/.test(l?.codigo ?? "")), "código no formato L+seq+DDMMYYYY", lotes.map((l) => l?.codigo));

  // criação concorrente (duas abas da empresa)
  const conc = await Promise.all(
    [1, 2].map((i) =>
      req("POST", "/lotes", { token: tokEmp, body: { titulo: `E2E Conc ${i} ${sufixo}`, descricao: "x", pesoKg: 1 } }),
    ),
  );
  ok(conc.every((c) => c.ok), "2 lotes criados em paralelo sem colisão de ID", conc.map((c) => c.json));
  ok(new Set(conc.map((c) => c.data?.id)).size === 2, "lotes paralelos com IDs distintos", conc.map((c) => c.data?.id));

  // ---------------------------------------------------------------- DESIGNER
  etapa("4. Designer: cadastro, vitrine e reserva");
  const tokDes = await criarDesigner(cpfDesigner, "Designer E2E");
  const tokDes2 = await criarDesigner(cpfDesigner2, "Designer E2E Dois");
  r = await req("GET", "/designers/me", { token: tokDes });
  const designerId = r.data?.id ?? cpfDesigner;
  ok(r.ok, "GET /designers/me", r.json);

  r = await req("GET", "/lotes/vitrine?uf=SP", { token: tokDes });
  const vitrine = r.data ?? [];
  ok(lotes.every((l) => vitrine.some((v) => v.codigo === l.codigo)), "lotes novos aparecem na vitrine SP", r.json?.status);
  const naoDisp = vitrine.filter((v) => v.status !== "DISPONÍVEL");
  ok(naoDisp.length === 0, "vitrine só lista lotes DISPONÍVEL", naoDisp.map((v) => [v.codigo, v.status, v.STATUS_LOTE]));

  // os dois designers disputam o mesmo lote ao mesmo tempo
  const [ra, rb] = await Promise.all([
    req("POST", `/lotes/${lotes[0].codigo}/reservas`, { token: tokDes, body: { designerId, tipoLogistica: "RETIRADA", termoAceito: true } }),
    req("POST", `/lotes/${lotes[0].codigo}/reservas`, { token: tokDes2, body: { designerId: cpfDesigner2, tipoLogistica: "RETIRADA", termoAceito: true } }),
  ]);
  ok([ra, rb].filter((x) => x.ok).length === 1, "mesmo lote disputado: só 1 reserva vence", [ra.json, rb.json]);
  // garante que o designer 1 é o dono do lote 0 para seguir o fluxo
  let loteDoFluxo = lotes[0];
  let tokDono = tokDes;
  let docDono = designerId;
  if (!ra.ok && rb.ok) {
    tokDono = tokDes2;
    docDono = cpfDesigner2;
  }

  r = await req("GET", `/lotes/${loteDoFluxo.codigo}`, { token: tokEmp });
  ok(r.data?.status === "RESERVADO", "lote reservado fica RESERVADO", r.data?.status);

  // R2 M3: a reserva já cria o projeto do designer
  r = await req("GET", `/designers/${docDono}/projetos`, { token: tokDono });
  const projReserva = (r.data ?? []).find((p) => String(p.idLote) === String(loteDoFluxo.id));
  ok(projReserva?.status === "RESERVADO", "reserva cria projeto RESERVADO", (r.data ?? []).map((p) => [p.idLote, p.status]));
  ok(!!projReserva?.dataLimite, "projeto nasce com prazo de 10 dias úteis", projReserva?.dataLimite);

  // R1: dono tenta reservar outro lote
  r = await req("POST", `/lotes/${lotes[1].codigo}/reservas`, { token: tokDono, body: { designerId: docDono, tipoLogistica: "RETIRADA", termoAceito: true } });
  ok(!r.ok, "R1: segunda reserva simultânea bloqueada", r.json);

  // R2: sem termo aceito
  const tokOutro = tokDono === tokDes ? tokDes2 : tokDes;
  const docOutro = tokDono === tokDes ? cpfDesigner2 : designerId;
  r = await req("POST", `/lotes/${lotes[1].codigo}/reservas`, { token: tokOutro, body: { designerId: docOutro, tipoLogistica: "RETIRADA", termoAceito: false } });
  ok(!r.ok, "R2: reserva sem termo aceito é recusada", r.json);

  // R4: recebimento antes da retirada
  r = await req("PATCH", `/lotes/${loteDoFluxo.id}/recebimento`, { token: tokDono, body: { id: loteDoFluxo.id } });
  ok(!r.ok, "recebimento antes da loja confirmar retirada é recusado", r.json);

  // logout de um perfil não derruba os outros
  etapa("5. Sessões: logout isolado");
  const tokDoador2 = await login("doador", cpfDoador);
  await req("DELETE", "/auth/logout", { token: tokDoador2 });
  r = await req("GET", "/empresas/me", { token: tokEmp });
  ok(r.ok, "empresa continua logada após logout do doador", r.json);
  r = await req("GET", "/designers/me", { token: tokDono });
  ok(r.ok, "designer continua logado após logout do doador", r.json);
  // token é determinístico por usuário (token-doador-<cpf>): logout revoga em todas as abas; novo login reativa
  const tokDoadorNovo = await login("doador", cpfDoador);
  r = await req("GET", "/doadores/me/estatisticas", { token: tokDoadorNovo });
  ok(r.ok, "doador volta a acessar o painel após novo login", r.json);

  // ---------------------------------------------------------------- RETIRADA / RECEBIMENTO
  etapa("6. Retirada na loja (R4)");
  r = await req("PATCH", `/lotes/${loteDoFluxo.id}/recebimento`, { token: tokDono, body: { id: loteDoFluxo.id } });
  ok(!r.ok, "lote de retirada: designer não sinaliza recebimento", r.json);
  r = await req("PATCH", `/lotes/${loteDoFluxo.id}/retirada`, { token: tokEmp, body: { id: loteDoFluxo.id } });
  ok(r.ok && r.data?.status === "EM PRODUÇÃO", "empresa confirma retirada -> lote EM PRODUÇÃO", r.json);
  const prazo1 = r.data?.prazoProducao;
  r = await req("PATCH", `/lotes/${loteDoFluxo.id}/retirada`, { token: tokEmp, body: { id: loteDoFluxo.id } });
  ok(!r.ok, "confirmar retirada duas vezes é recusado", r.json);
  r = await req("PATCH", `/lotes/${loteDoFluxo.id}/recebimento`, { token: tokDono, body: { id: loteDoFluxo.id } });
  ok(!r.ok, "recebimento após retirada é recusado", r.json);
  r = await req("GET", `/lotes/${loteDoFluxo.codigo}`, { token: tokEmp });
  ok(r.data?.status === "EM PRODUÇÃO" && (prazo1 === undefined || r.data?.prazoProducao === prazo1), "status e prazo intactos", r.data?.status);

  // ---------------------------------------------------------------- PROJETO
  etapa("7. Projeto: finalização pelo designer (R5)");
  r = await req("GET", `/designers/${docDono}/projetos`, { token: tokDono });
  ok(r.ok, "lista projetos do designer", r.json);
  const projeto = (r.data ?? []).find((p) => String(p.idLote) === String(loteDoFluxo.id));
  ok(!!projeto, "projeto do lote recebido", (r.data ?? []).map((p) => p.idLote));
  ok(projeto?.id === projReserva?.id && projeto?.status === "EM PRODUÇÃO", "recebimento avança o mesmo projeto para EM PRODUÇÃO (sem duplicar)", [projReserva?.id, projeto?.id, projeto?.status]);
  ok(projeto?.dataLimite === projReserva?.dataLimite, "prazo continua contado da reserva", [projReserva?.dataLimite, projeto?.dataLimite]);
  ok((r.data ?? []).filter((p) => String(p.idLote) === String(loteDoFluxo.id)).length === 1, "um só projeto por lote reservado", r.data?.length);
  if (!projeto) throw new Error("sem projeto, fluxo interrompido");

  r = await req("PATCH", `/projetos/${projeto.id}/status`, { token: tokEmp, body: { id: projeto.id, status: "FINALIZADO", checklist: [true, true, true, true] } });
  ok(!r.ok, "empresa não finaliza projeto ainda EM PRODUÇÃO", r.json);

  r = await req("PATCH", `/projetos/${projeto.id}/finalizacao`, { token: tokDono, body: { id: projeto.id, processoCriativo: "" } });
  ok(!r.ok, "finalização sem processo criativo é recusada", r.json);

  r = await req("PATCH", `/projetos/${projeto.id}/finalizacao`, {
    token: tokDono,
    body: {
      id: projeto.id,
      tituloPeca: "Jaqueta Patchwork E2E",
      descricao: "Recortei os retalhos e montei uma jaqueta patchwork.",
      processoCriativo: "Recortei os retalhos e montei uma jaqueta patchwork.",
      quantidadePecas: 1,
    },
  });
  ok(r.ok && r.data?.status === "ENVIADO PARA A LOJA", "designer finaliza -> ENVIADO PARA A LOJA", r.json);

  // após entregar, R1 libera nova reserva
  r = await req("GET", "/designers/me", { token: tokDono });
  ok(!r.data?.reservaAtiva, "reserva ativa liberada após finalizar", r.data?.reservaAtiva);

  // ---------------------------------------------------------------- REVISÃO
  etapa("8. Revisão física (checklist) e Tag");
  r = await req("GET", "/empresas/projetos", { token: tokEmp });
  ok(r.ok && (r.data ?? []).some((p) => String(p.id) === String(projeto.id)), "projeto aparece para a empresa", r.json?.status);

  r = await req("PATCH", `/projetos/${projeto.id}/status`, { token: tokEmp, body: { id: projeto.id, status: "FINALIZADO", checklist: [true, true, true, false] } });
  ok(!r.ok, "checklist incompleto (3/4) bloqueia aprovação", r.json);

  r = await req("PATCH", `/projetos/${projeto.id}/status`, { token: tokEmp, body: { id: projeto.id, status: "FINALIZADO", checklist: [true, true, true, true] } });
  ok(r.ok && r.data?.status === "FINALIZADO", "checklist completo aprova -> FINALIZADO", r.json);
  const codigoQr = r.data?.codigoPublicoQr;

  r = await req("GET", `/projetos/${projeto.id}/qrcode`, { token: tokEmp });
  ok(r.ok, "QR Code do projeto", r.json);

  r = await req("GET", `/publico/pecas/${encodeURIComponent(codigoQr || projeto.id)}`);
  ok(r.ok && (r.data?.processoCriativo || r.data?.dsProcessoCriativo || JSON.stringify(r.data).includes("patchwork")), "página pública da peça mostra o processo criativo", r.json);

  r = await req("GET", `/lotes/${loteDoFluxo.codigo}`, { token: tokEmp });
  ok(r.data?.status === "FINALIZADO", "lote sincronizado como FINALIZADO", r.data?.status);

  r = await req("GET", `/notificacoes?perfil=empresa&destinatarioId=${cnpj}`, { token: tokEmp });
  const tipos = new Set((r.data ?? []).map((n) => n.tipo));
  ok(["RESERVA_CRIADA", "RECEBIMENTO_CONFIRMADO", "PECA_ENVIADA_LOJA"].every((t) => tipos.has(t)), "notificações da empresa gravadas no banco", [...tipos]);

  // ---------------------------------------------------------------- PAINÉIS
  etapa("9. Painéis após o fluxo");
  const paineis = await Promise.all([
    req("GET", "/empresas/me/dashboard", { token: tokEmp }),
    req("GET", `/designers/${docDono}/dashboard`, { token: tokDono }),
    req("GET", "/doadores/me/estatisticas", { token: tokDoador }),
    req("GET", `/designers/${docDono}/lotes`, { token: tokDono }),
    req("GET", "/empresas/me/doacoes", { token: tokEmp }),
  ]);
  ["dashboard empresa", "dashboard designer", "estatísticas doador", "meus lotes designer", "doações empresa"].forEach((n, i) =>
    ok(paineis[i].ok, `${n} (requisições em paralelo)`, paineis[i].json),
  );

  // estado JSON não perdeu a reserva de outro lote criada em paralelo com leituras
  etapa("10. Reserva concorrente com leituras (perda de estado)");
  const [rv] = await Promise.all([
    req("POST", `/lotes/${lotes[1].codigo}/reservas`, { token: tokDono, body: { designerId: docDono, tipoLogistica: "RETIRADA", termoAceito: true } }),
    req("GET", "/lotes/vitrine?uf=SP", { token: tokDono }),
    req("GET", "/doadores/me/estatisticas", { token: tokDoador }),
    req("POST", "/auth/login", { body: { perfil: "empresa", identificador: cnpj, senha: SENHA } }),
  ]);
  ok(rv.ok, "nova reserva após finalizar o projeto anterior", rv.json);
  r = await req("GET", "/designers/me", { token: tokDono });
  ok(String(r.data?.reservaAtiva ?? "") === String(lotes[1].id), "dono da reserva preservado após gravações paralelas", r.data?.reservaAtiva);

  etapa("11. Cancelamento antes do recebimento encerra o projeto");
  r = await req("GET", `/designers/${docDono}/projetos`, { token: tokDono });
  const proj2 = (r.data ?? []).find((p) => String(p.idLote) === String(lotes[1].id));
  ok(proj2?.status === "RESERVADO", "segunda reserva também cria projeto", proj2?.status);
  r = await req("POST", `/lotes/${lotes[1].id}/cancelamento`, { token: tokDono, body: { id: lotes[1].id, motivo: "Desisti", texto: "Teste E2E" } });
  ok(r.ok, "designer cancela reserva", r.json);
  r = await req("GET", `/projetos/${proj2?.id}`, { token: tokDono });
  ok(r.data?.status === "CANCELADO", "projeto da reserva cancelada fica CANCELADO", r.data?.status);
  r = await req("GET", `/lotes/${lotes[1].codigo}`, { token: tokEmp });
  ok(r.data?.status === "DISPONÍVEL", "lote volta para DISPONÍVEL", r.data?.status);
  r = await req("POST", `/lotes/${lotes[1].codigo}/reservas`, { token: tokOutro, body: { designerId: docOutro, tipoLogistica: "RETIRADA", termoAceito: true } });
  ok(r.ok, "outro designer reserva o lote liberado", r.json);
  r = await req("GET", `/designers/${docOutro}/projetos`, { token: tokOutro });
  const proj3 = (r.data ?? []).find((p) => String(p.idLote) === String(lotes[1].id));
  ok(proj3?.status === "RESERVADO" && proj3?.id !== proj2?.id, "nova reserva cria novo projeto (não reaproveita o cancelado)", [proj2?.id, proj3?.id, proj3?.status]);

  etapa("12. Envio pelos Correios: designer sinaliza recebimento");
  r = await req("POST", `/lotes/${lotes[2].codigo}/reservas`, { token: tokDono, body: { designerId: docDono, tipoLogistica: "ENVIO", termoAceito: true } });
  ok(r.ok, "reserva com envio", r.json);
  r = await req("PATCH", `/lotes/${lotes[2].id}/recebimento`, { token: tokDono, body: { id: lotes[2].id } });
  ok(!r.ok, "recebimento antes do envio é recusado", r.json);
  r = await req("PATCH", `/lotes/${lotes[2].id}/envio`, { token: tokEmp, body: { id: lotes[2].id, codigoRastreio: "BR123456789", dataEnvio: "2026-11-29" } });
  ok(r.ok && r.data?.status === "EM TRANSPORTE PARA O DESIGNER", "empresa registra envio", r.json);
  r = await req("PATCH", `/lotes/${lotes[2].id}/recebimento`, { token: tokDono, body: { id: lotes[2].id } });
  ok(r.ok && r.data?.status === "EM PRODUÇÃO", "designer sinaliza recebido -> EM PRODUÇÃO", r.json);

  console.log(`\n${passos - falhas}/${passos} verificações passaram.`);
  process.exit(falhas ? 1 : 0);
}

main().catch((e) => {
  console.error("ERRO FATAL:", e);
  process.exit(2);
});
