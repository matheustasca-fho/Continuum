// E2E das regras de negócio do AGENTS.md (seções 3 e 4) que o fluxo-completo.mjs não cobre.
// Uso: node tests/e2e/regras-negocio.mjs [baseUrl]   (API real: docker compose up, porta 8000)
// Cria dados fictícios no banco do docker compose. Cada bloco indica a regra testada.

import { req, gerarCpf, gerarCnpj, BASE } from "../lib/api.mjs";

const SENHA = "Senha1234";
const sufixo = Date.now().toString().slice(-6);
let falhas = 0;
let passos = 0;
const ok = (cond, msg, extra) => {
  passos++;
  if (!cond) falhas++;
  console.log(`  ${cond ? "✔" : "✘"} ${msg}`);
  if (!cond && extra !== undefined) console.log("    ->", JSON.stringify(extra).slice(0, 600));
  return cond;
};
const etapa = (t) => console.log(`\n## ${t}`);
const endereco = { cep: "01001000", logradouro: "Praça da Sé", numero: "100", bairro: "Sé", cidade: "São Paulo", uf: "SP", complemento: "" };

async function login(perfil, identificador) {
  const r = await req("POST", "/auth/login", { body: { perfil, identificador, senha: SENHA } });
  ok(r.ok && r.data?.token, `login ${perfil}`, r.json);
  return r.data?.token;
}

// R3: soma 10 dias úteis ignorando sábado e domingo (mesma regra de dates.js / Auth::adicionarDiasUteis)
function maisDiasUteis(data, n) {
  const d = new Date(data);
  while (n > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) n--;
  }
  return d;
}
const diffDias = (a, b) => Math.round((new Date(a) - new Date(b)) / 86400000);

async function main() {
  console.log(`API: ${BASE}`);
  const cnpj = gerarCnpj();
  const cpfDoador = gerarCpf();
  const cpfDes = gerarCpf();

  etapa("Setup: empresa, doador e designer");
  let r = await req("POST", "/empresas", {
    body: {
      empresa: { cnpj, razaoSocial: `RN Têxtil ${sufixo} LTDA`, nomeFantasia: `RN ${sufixo}`, email: `rn${sufixo}@e2e.test`, telefone: "1133334444", aceitaRetirada: true, ...endereco },
      administrador: { nome: "Admin RN", email: `adminrn${sufixo}@e2e.test`, telefone: "11999998888", senha: SENHA },
      pagamento: { plano: "mensal", metodo: "pix" },
    },
  });
  ok(r.ok, "cadastro empresa", r.json);
  const tokEmp = await login("empresa", cnpj);

  // ------------------------------------------------------------ Autenticação / perfis
  etapa("Acesso: rotas protegidas por perfil");
  r = await req("GET", "/empresas/me");
  ok(r.status === 401, "sem token -> 401", r.status);
  r = await req("POST", "/lotes", { token: "token-invalido", body: { titulo: "x", pesoKg: 1 } });
  ok(r.status === 401, "token inválido -> 401", r.status);

  // ------------------------------------------------------------ 3.1 Doador
  etapa("3.1 Doador: validação de cadastro e CPF imutável");
  const doador = (cpf) => ({ nome: "Doador RN", cpf, email: `rn${cpf}@e2e.test`, telefone: "11988887777", ...endereco, termosAceitos: true, senha: SENHA });
  const cpfInvalido = cpfDoador.slice(0, 9) + ((Number(cpfDoador.slice(9)) + 1) % 100).toString().padStart(2, "0");
  r = await req("POST", "/doadores", { body: doador(cpfInvalido) });
  ok(!r.ok, "CPF com dígito verificador inválido é recusado", r.json);
  r = await req("POST", "/doadores", { body: doador("11111111111") });
  ok(!r.ok, "CPF com dígitos repetidos é recusado", r.json);
  r = await req("POST", "/doadores", { body: doador(cpfDoador) });
  ok(r.ok, "cadastro doador com CPF válido", r.json);
  r = await req("POST", "/doadores", { body: { ...doador(cpfDoador), email: `outro${cpfDoador}@e2e.test` } });
  ok(!r.ok, "CPF duplicado é recusado", r.json);
  const tokDoador = await login("doador", cpfDoador);
  r = await req("PATCH", `/doadores/${cpfDoador}`, { token: tokDoador, body: { cpf: gerarCpf() } });
  ok(!r.ok, "CPF não pode ser alterado após o cadastro", r.json);

  r = await req("POST", "/lotes", { token: tokDoador, body: { titulo: "x", pesoKg: 1 } });
  ok(r.status === 403, "doador não cria lote (403)", r.status);

  // ------------------------------------------------------------ 3.3 Empresa: lotes
  etapa("3.3 Empresa: código, batch, senha admin e edição");
  r = await req("POST", "/empresas/sessao/validar-admin", { token: tokEmp, body: { senha: "errada" } });
  ok(r.ok && r.data?.valido === false, "senha de autorização errada é rejeitada", r.json);
  r = await req("POST", "/empresas/sessao/validar-admin", { token: tokEmp, body: { senha: "AdminEmpresa" } });
  ok(r.ok && r.data?.valido === true, "senha AdminEmpresa autoriza criação", r.json);

  for (const q of [0, 101]) {
    r = await req("POST", "/lotes", { token: tokEmp, body: { titulo: "Batch", pesoKg: 1, quantidadeLotes: q } });
    ok(!r.ok, `batch com ${q} lotes é recusado (limite 1..100)`, r.json);
  }

  const hoje = new Date();
  const ddmmyyyy = [hoje.getDate(), hoje.getMonth() + 1].map((n) => String(n).padStart(2, "0")).join("") + hoje.getFullYear();
  const criarLote = async (titulo) => {
    const x = await req("POST", "/lotes", {
      token: tokEmp,
      body: { titulo, descricao: "Retalhos", pesoKg: 2, quantidadePecas: 5, briefing: { ideiaMarca: "Bolsa", expectativa: "Peça única", liberdadeCriativa: "Alta" } },
    });
    ok(x.ok && x.data?.status === "DISPONÍVEL", `lote "${titulo}" criado DISPONÍVEL`, x.json);
    return x.data;
  };
  const loteA = await criarLote(`RN A ${sufixo}`);
  const loteB = await criarLote(`RN B ${sufixo}`);
  ok(/^L\d{3,}\d{8}$/.test(loteA?.codigo ?? "") && loteA.codigo.endsWith(ddmmyyyy), "código L + sequencial + data de hoje (DDMMYYYY)", loteA?.codigo);

  r = await req("PATCH", `/lotes/${loteA.id}`, { token: tokEmp, body: { status: "FINALIZADO" } });
  ok(!r.ok, "status do lote não muda pelo endpoint de edição", r.json);

  // ------------------------------------------------------------ 3.2 Designer / R1-R3
  etapa("R2/R3: reserva, prazo de 10 dias úteis e permissões");
  r = await req("POST", "/designers", {
    body: {
      tipoPessoa: "PF", documento: cpfDes, nome: "Designer RN", nomeProfissional: "Ateliê RN", email: `des${cpfDes}@e2e.test`,
      telefone: "11987654321", ...endereco, senha: SENHA, maioridadeConfirmada: true, termosAceitos: true,
      consentimentoPerfilPublico: true, consentimentoUsoImagem: true, especialidades: [],
    },
  });
  ok(r.ok, "cadastro designer", r.json);
  const tokDes = await login("designer", cpfDes);

  r = await req("POST", "/lotes", { token: tokDes, body: { titulo: "x", pesoKg: 1 } });
  ok(r.status === 403, "designer não cria lote (403)", r.status);
  r = await req("POST", `/lotes/${loteA.codigo}/reservas`, { token: tokDes, body: { designerId: gerarCpf(), tipoLogistica: "RETIRADA", termoAceito: true } });
  ok(r.status === 403, "designer não reserva em nome de outro (403)", r.json);

  r = await req("POST", `/lotes/${loteA.codigo}/reservas`, { token: tokDes, body: { designerId: cpfDes, tipoLogistica: "RETIRADA", termoAceito: true } });
  ok(r.ok, "reserva com termo aceito", r.json);
  r = await req("GET", "/designers/me", { token: tokDes });
  ok(String(r.data?.reservaAtiva ?? "") === String(loteA.id), "R1: designer.reservaAtiva aponta para o lote", r.data?.reservaAtiva);

  r = await req("GET", `/designers/${cpfDes}/projetos`, { token: tokDes });
  const proj = (r.data ?? []).find((p) => String(p.idLote) === String(loteA.id));
  const esperado = maisDiasUteis(hoje, 10);
  ok(proj?.dataLimite && Math.abs(diffDias(proj.dataLimite, esperado.toISOString().slice(0, 10))) <= 1, "R3: dataLimite = reserva + 10 dias úteis", [proj?.dataLimite, esperado.toISOString().slice(0, 10)]);

  r = await req("GET", "/lotes/vitrine?uf=SP", { token: tokDes });
  ok(!(r.data ?? []).some((v) => v.codigo === loteA.codigo), "lote reservado sai da vitrine", r.status);

  r = await req("PATCH", `/lotes/${loteA.id}`, { token: tokEmp, body: { titulo: "Editado" } });
  ok(!r.ok, "lote reservado não pode ser editado", r.json);
  r = await req("DELETE", `/lotes/${loteA.id}`, { token: tokEmp });
  ok(!r.ok, "lote reservado não pode ser excluído", r.json);

  r = await req("POST", `/lotes/${loteA.id}/cancelamento`, { token: tokDes, body: { id: loteA.id } });
  ok(!r.ok, "cancelamento sem motivo/justificativa é recusado", r.json);

  r = await req("POST", "/jobs/expirar-reservas", { token: tokEmp });
  ok(r.ok, "R3: job de expiração (7 dias) executa", r.json);
  r = await req("GET", `/lotes/${loteA.codigo}`, { token: tokEmp });
  ok(r.data?.status === "RESERVADO", "R3: reserva de hoje não expira", r.data?.status);

  // ------------------------------------------------------------ R4 / R5
  etapa("R4/R5: produção, ajuste e aprovação");
  r = await req("PATCH", `/lotes/${loteA.id}/retirada`, { token: tokDes, body: { id: loteA.id } });
  ok(r.status === 403, "designer não confirma retirada (só a loja)", r.status);
  r = await req("PATCH", `/lotes/${loteA.id}/retirada`, { token: tokEmp, body: { id: loteA.id } });
  ok(r.ok && r.data?.status === "EM PRODUÇÃO", "R4: retirada -> EM PRODUÇÃO", r.json);

  r = await req("PATCH", `/projetos/${proj.id}/finalizacao`, {
    token: tokDes,
    body: { id: proj.id, tituloPeca: "Bolsa RN", descricao: "Bolsa de retalhos", processoCriativo: "Costurei os retalhos em painéis.", quantidadePecas: 1 },
  });
  ok(r.ok && r.data?.status === "ENVIADO PARA A LOJA", "R5: designer finaliza -> ENVIADO PARA A LOJA", r.json);

  r = await req("PATCH", `/projetos/${proj.id}/status`, { token: tokDes, body: { id: proj.id, status: "FINALIZADO", checklist: [true, true, true, true] } });
  ok(!r.ok, "R5: designer não aprova o próprio projeto", r.json);
  r = await req("PATCH", `/projetos/${proj.id}/status`, { token: tokEmp, body: { id: proj.id, status: "EM AJUSTE" } });
  ok(!r.ok, "pedido de ajuste sem motivo é recusado", r.json);
  r = await req("PATCH", `/projetos/${proj.id}/status`, { token: tokEmp, body: { id: proj.id, status: "FINALIZADO", checklist: [true, true, true, true] } });
  ok(r.ok && r.data?.status === "FINALIZADO", "R5: checklist 4/4 -> FINALIZADO", r.json);
  const codigoQr = r.data?.codigoPublicoQr || proj.id;
  r = await req("PATCH", `/projetos/${proj.id}/status`, { token: tokEmp, body: { id: proj.id, status: "EM PRODUÇÃO" } });
  ok(!r.ok, "projeto FINALIZADO não volta para EM PRODUÇÃO", r.json);

  r = await req("GET", `/publico/pecas/${encodeURIComponent(codigoQr)}`);
  ok(r.ok, "página pública da peça acessível sem login", r.status);

  // lote B segue disponível e intocado
  r = await req("GET", `/lotes/${loteB.codigo}`, { token: tokEmp });
  ok(r.data?.status === "DISPONÍVEL", "lote não reservado continua DISPONÍVEL", r.data?.status);

  console.log(`\n${passos - falhas}/${passos} verificações passaram.`);
  process.exit(falhas ? 1 : 0);
}

main().catch((e) => {
  console.error("ERRO FATAL:", e);
  process.exit(2);
});
