// Seed de demonstração do CONTINUUM: popula o banco (via API) com contas fixas e lotes em cada etapa do fluxo.
// Uso: docker compose up -d && node tests/seed/seed-demo.mjs [baseUrl]
// Idempotente: contas já existentes são reaproveitadas e os lotes só são criados se a empresa ainda não tiver nenhum.
//
// Estado final:
//   Empresa "Ateliê Circular" com 3 lotes DISPONÍVEIS na vitrine e
//   - Lote "Jaqueta patchwork"    -> FINALIZADO com Tag/QR (designer Carla)
//   - Lote "Bolsa de retalhos"    -> ENVIADO PARA A LOJA, aguardando revisão física (designer Carla)
//   - Lote "Saia de malha"        -> EM PRODUÇÃO (designer Eva)
//   - Lote "Colete de alfaiataria"-> RESERVADO, aguardando retirada (designer Diego)
//   Doadora Ana com 4 doações (a 5ª, feita ao vivo, gera cupom) e doador Bruno com cupom já liberado.
//   Designer Fábio sem reserva, para fazer o fluxo ao vivo.

import { BASE, req, gerarCpf, gerarCnpj } from "../lib/api.mjs";

const SENHA = "Demo@2026"; // front limita senha a 10 caracteres
const CNPJ = gerarCnpj("52741963");
const EMAIL_ADMIN = "admin@ateliecircular.demo";

const endereco = {
  cep: "01310100",
  logradouro: "Avenida Paulista",
  numero: "100", // doador aceita no máximo 3 caracteres
  bairro: "Bela Vista",
  cidade: "São Paulo",
  uf: "SP",
  complemento: "",
};

const pessoas = {
  ana: { nome: "Ana Souza", cpf: gerarCpf("318204576") },
  bruno: { nome: "Bruno Lima", cpf: gerarCpf("427315689") },
  carla: { nome: "Carla Mendes", cpf: gerarCpf("536428791") },
  diego: { nome: "Diego Rocha", cpf: gerarCpf("645539812") },
  eva: { nome: "Eva Martins", cpf: gerarCpf("754641923") },
  fabio: { nome: "Fábio Alves", cpf: gerarCpf("863752134") },
};

async function passo(descricao, promessa, { aceitarExistente = false } = {}) {
  const r = await promessa;
  if (!r.ok && aceitarExistente && /já (existe|cadastrad)/i.test(JSON.stringify(r.json))) {
    console.log(`= ${descricao} (já existia)`);
    return null;
  }
  if (!r.ok) {
    console.error(`✘ ${descricao}\n  -> ${JSON.stringify(r.json).slice(0, 400)}`);
    process.exit(1);
  }
  console.log(`✔ ${descricao}`);
  return r.data;
}

const login = async (perfil, identificador) =>
  (await passo(`login ${perfil} ${identificador}`, req("POST", "/auth/login", { body: { perfil, identificador, senha: SENHA } }))).token;

function imprimirCredenciais() {
  console.log(`\nCredenciais (senha de todos: ${SENHA})`);
  console.log(`  Empresa  Ateliê Circular   CNPJ ${CNPJ}  ou  ${EMAIL_ADMIN}`);
  console.log(`  Doador   ${pessoas.ana.nome.padEnd(16)} CPF ${pessoas.ana.cpf}   (4 doações: a próxima gera cupom)`);
  console.log(`  Doador   ${pessoas.bruno.nome.padEnd(16)} CPF ${pessoas.bruno.cpf}   (cupom liberado)`);
  console.log(`  Designer ${pessoas.carla.nome.padEnd(16)} CPF ${pessoas.carla.cpf}   (1 peça finalizada, 1 em revisão)`);
  console.log(`  Designer ${pessoas.diego.nome.padEnd(16)} CPF ${pessoas.diego.cpf}   (lote aguardando retirada)`);
  console.log(`  Designer ${pessoas.eva.nome.padEnd(16)} CPF ${pessoas.eva.cpf}   (lote em produção)`);
  console.log(`  Designer ${pessoas.fabio.nome.padEnd(16)} CPF ${pessoas.fabio.cpf}   (livre para reservar ao vivo)`);
}

async function criarLote(tokEmp, titulo, descricao, pesoKg, briefing) {
  return passo(
    `lote "${titulo}"`,
    req("POST", "/lotes", {
      token: tokEmp,
      body: {
        titulo,
        descricao,
        pesoKg,
        quantidadePecas: Math.round(pesoKg * 4),
        briefing: { liberdadeCriativa: "Alta", prazoProducaoDias: 30, ...briefing },
      },
    }),
  );
}

async function reservarERetirar(tokEmp, tokDes, cpf, lote, { receber = true } = {}) {
  await passo(`reserva de ${lote.codigo}`, req("POST", `/lotes/${lote.codigo}/reservas`, { token: tokDes, body: { designerId: cpf, tipoLogistica: "RETIRADA", termoAceito: true } }));
  if (!receber) return null;
  // retirada na loja já coloca o lote em produção (designer não sinaliza recebimento)
  await passo(`retirada de ${lote.codigo}`, req("PATCH", `/lotes/${lote.id}/retirada`, { token: tokEmp, body: { id: lote.id } }));
  const projetos = await passo("projetos do designer", req("GET", `/designers/${cpf}/projetos`, { token: tokDes }));
  return projetos.find((p) => String(p.idLote) === String(lote.id));
}

async function finalizarPeca(tokDes, projeto, tituloPeca, processo, materiais) {
  await passo(
    `designer finaliza "${tituloPeca}"`,
    req("PATCH", `/projetos/${projeto.id}/finalizacao`, {
      token: tokDes,
      body: { id: projeto.id, tituloPeca, descricao: processo, processoCriativo: processo, quantidadePecas: 1, materiais },
    }),
  );
}

async function main() {
  console.log(`API: ${BASE}\n`);

  // Empresa
  await passo(
    "empresa Ateliê Circular",
    req("POST", "/empresas", {
      body: {
        empresa: {
          cnpj: CNPJ,
          razaoSocial: "Ateliê Circular Têxtil LTDA",
          nomeFantasia: "Ateliê Circular",
          email: "contato@ateliecircular.demo",
          telefone: "1132100000",
          segmento: "Moda sustentável",
          aceitaRetirada: true,
          horarioRetirada: "Seg a Sáb, 10h às 18h",
          horariosFuncionamento: [{ diaSemana: "Segunda a sábado", abertura: "10:00", fechamento: "18:00" }],
          ...endereco,
        },
        administrador: { nome: "Marina Costa", email: EMAIL_ADMIN, telefone: "11991110000", senha: SENHA },
        pagamento: { plano: "mensal", metodo: "pix" },
      },
    }),
    { aceitarExistente: true },
  );
  const tokEmp = await login("empresa", CNPJ);
  const lotesExistentes = await passo("lotes da empresa", req("GET", `/empresas/${CNPJ}/lotes`, { token: tokEmp }));
  if ((lotesExistentes ?? []).length > 0) {
    console.log("\nSeed já aplicado neste banco; nada novo foi criado.");
    imprimirCredenciais();
    return;
  }

  // Doadores e doações
  for (const p of [pessoas.ana, pessoas.bruno]) {
    await passo(
      `doador ${p.nome}`,
      req("POST", "/doadores", {
        body: { nome: p.nome, cpf: p.cpf, email: `${p.cpf}@doador.demo`, telefone: "11987650000", ...endereco, termosAceitos: true, senha: SENHA },
      }),
      { aceitarExistente: true },
    );
  }
  const doar = (cpf, tipoPeca, pesoKg) =>
    passo(`doação ${tipoPeca} (${cpf})`, req("POST", "/empresas/me/doacoes", { token: tokEmp, body: { cpfInformado: cpf, tipoPeca, pecas: 3, pesoKg } }));
  for (const [tipo, kg] of [["Retalhos de jeans", 2.5], ["Camisetas de algodão", 1.8], ["Sobras de malha", 1.2], ["Tecido de alfaiataria", 3]]) {
    await doar(pessoas.ana.cpf, tipo, kg);
  }
  for (const [tipo, kg] of [["Jeans", 2], ["Linho", 1.5], ["Malha", 1], ["Algodão", 2.2], ["Sarja", 1.7]]) {
    await doar(pessoas.bruno.cpf, tipo, kg);
  }
  const tokBruno = await login("doador", pessoas.bruno.cpf);
  await passo("cupom do Bruno gerado", req("GET", "/doadores/me/estatisticas", { token: tokBruno }));

  // Lotes
  const jaqueta = await criarLote(tokEmp, "Jaqueta patchwork", "Retalhos de jeans em tons de azul", 4, { ideiaMarca: "Jaqueta patchwork unissex", expectativa: "Peça única com costura aparente" });
  const bolsa = await criarLote(tokEmp, "Bolsa de retalhos", "Sobras de lona e algodão cru", 2, { ideiaMarca: "Bolsa tote resistente", expectativa: "Alça reforçada" });
  const saia = await criarLote(tokEmp, "Saia de malha", "Malha canelada em tons terrosos", 3, { ideiaMarca: "Saia midi confortável", expectativa: "Cós de elástico" });
  const colete = await criarLote(tokEmp, "Colete de alfaiataria", "Sobras de lã fria e forro", 2.5, { ideiaMarca: "Colete social", expectativa: "Acabamento fino" });
  await criarLote(tokEmp, "Camisas de linho", "Camisas de linho com pequenos defeitos", 5, { ideiaMarca: "Coleção verão", expectativa: "Tingimento natural" });
  await criarLote(tokEmp, "Retalhos de couro", "Aparas de couro legítimo", 1.5, { ideiaMarca: "Acessórios", expectativa: "Carteiras e chaveiros" });
  await criarLote(tokEmp, "Sarja colorida", "Sarja em 6 cores", 6, { ideiaMarca: "Calças cargo", expectativa: "Bolsos utilitários" });

  // Designers
  const tok = {};
  for (const key of ["carla", "diego", "eva", "fabio"]) {
    const p = pessoas[key];
    await passo(
      `designer ${p.nome}`,
      req("POST", "/designers", {
        body: {
          tipoPessoa: "PF",
          documento: p.cpf,
          nome: p.nome,
          nomeProfissional: `Ateliê ${p.nome.split(" ")[0]}`,
          email: `${p.cpf}@designer.demo`,
          telefone: "11976540000",
          ...endereco,
          senha: SENHA,
          maioridadeConfirmada: true,
          termosAceitos: true,
          consentimentoPerfilPublico: true,
          consentimentoUsoImagem: true,
          especialidades: ["upcycling", "patchwork"],
        },
      }),
      { aceitarExistente: true },
    );
    tok[key] = await login("designer", p.cpf);
  }

  // Carla: jaqueta até FINALIZADO com Tag; bolsa até ENVIADO PARA A LOJA
  const projJaqueta = await reservarERetirar(tokEmp, tok.carla, pessoas.carla.cpf, jaqueta);
  await finalizarPeca(tok.carla, projJaqueta, "Jaqueta Patchwork Índigo", "Separei os retalhos por tonalidade e montei painéis com costura aparente, reforçando ombros e punhos.", ["jeans"]);
  await passo(
    "empresa aprova a jaqueta (checklist 4/4)",
    req("PATCH", `/projetos/${projJaqueta.id}/status`, { token: tokEmp, body: { id: projJaqueta.id, status: "FINALIZADO", checklist: [true, true, true, true] } }),
  );
  const projBolsa = await reservarERetirar(tokEmp, tok.carla, pessoas.carla.cpf, bolsa);
  await finalizarPeca(tok.carla, projBolsa, "Tote Lona Crua", "Cortei a lona em módulos, forrei com algodão e reforcei as alças com dupla costura.", ["algodão"]);

  // Eva: saia em produção
  await reservarERetirar(tokEmp, tok.eva, pessoas.eva.cpf, saia);

  // Diego: colete reservado, aguardando retirada
  await reservarERetirar(tokEmp, tok.diego, pessoas.diego.cpf, colete, { receber: false });

  console.log("\nSeed concluído.");
  imprimirCredenciais();
}

main().catch((e) => {
  console.error("ERRO FATAL:", e);
  process.exit(2);
});
