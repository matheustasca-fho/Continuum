<?php

require_once __DIR__ . '/../config/Database.php';
require_once __DIR__ . '/Auth.php';
require_once __DIR__ . '/Lotes.php';
require_once __DIR__ . '/Designers.php';
require_once __DIR__ . '/Notificacoes.php';

class Projetos {

    public static function statusParaCodigoProjeto(string $status): int {
        $s = mb_strtoupper(trim($status), 'UTF-8');
        switch ($s) {
            case 'RESERVADO':
            case 'DISPONÍVEL':
            case 'DISPONIVEL':
                return 1; // Em Análise
            case 'EM TRANSPORTE PARA O DESIGNER':
            case 'EM TRANSPORTE':
                return 2; // Aprovado
            case 'EM PRODUÇÃO':
            case 'EM PRODUCAO':
            case 'EM AJUSTE':
            case 'ENVIADO PARA A LOJA':
                return 3; // Em Execução
            case 'INTERROMPIDO':
                return 4; // Pausado
            case 'FINALIZADO':
            case 'CONCLUÍDO':
            case 'CONCLUIDO':
                return 5; // Concluído
            case 'FINALIZADO — NÃO APROVEITADO':
            case 'CANCELADO':
                return 6; // Cancelado
            default:
                return 3;
        }
    }

    public static function codigoProjetoParaStatus(int $cdStatus, ?string $override = null): string {
        if ($override !== null && $override !== '') {
            return $override;
        }
        switch ($cdStatus) {
            case 1:
                return 'RESERVADO';
            case 2:
            case 3:
                return 'EM PRODUÇÃO';
            case 4:
                return 'INTERROMPIDO';
            case 5:
                return 'FINALIZADO';
            case 6:
                return 'FINALIZADO — NÃO APROVEITADO';
            default:
                return 'EM PRODUÇÃO';
        }
    }

    public static function extrairIdNumerico($idParam): ?int {
        $raw = trim((string)$idParam);
        if (ctype_digit($raw)) {
            return (int)$raw;
        }
        if (preg_match('/^PRJ-(\d+)$/i', $raw, $m)) {
            return (int)$m[1];
        }
        if (preg_match('/^CNT-QR-(\d+)$/i', $raw, $m)) {
            return (int)$m[1];
        }
        if (preg_match('/^TAG-(\d+)/i', $raw, $m)) {
            return (int)$m[1];
        }
        return null;
    }

    public static function ehCodigoPublicoQr(string $idParam): bool {
        $raw = trim($idParam);
        return (bool)preg_match('/^(CNT-QR-|TAG-)/i', $raw);
    }

    private static function montarHistoricoETimeline(int $cdProjeto, ?int $cdLote, string $nomeEmpresa, string $nomeDesigner, array $meta): array {
        $conn = Database::getConnection();
        $eventos = [];

        // 1. Eventos de RASTREAMENTO do lote vinculado
        if ($cdLote !== null && $cdLote > 0) {
            $sqlR = "SELECT ID_RASTREAMENTO, STATUS_LOTE, DESC_RASTREAMENTO,
                            TO_CHAR(DATA_HORA, 'YYYY-MM-DD\"T\"HH24:MI:SS') AS DT_ISO
                       FROM RASTREAMENTO
                      WHERE CD_LOTE = :cd
                      ORDER BY DATA_HORA ASC";
            $stmtR = @oci_parse($conn, $sqlR);
            if ($stmtR) {
                oci_bind_by_name($stmtR, ':cd', $cdLote);
                if (@oci_execute($stmtR)) {
                    while ($r = oci_fetch_assoc($stmtR)) {
                        $desc = $r['DESC_RASTREAMENTO'] ?? 'Atualização de lote';
                        $autor = (stripos($desc, 'loja') !== false || stripos($desc, 'empresa') !== false || stripos($desc, 'cadastrado') !== false)
                            ? $nomeEmpresa
                            : $nomeDesigner;
                        $eventos[] = [
                            'id'     => $r['ID_RASTREAMENTO'],
                            'status' => Lotes::codigoBancoParaStatus((int)($r['STATUS_LOTE'] ?? 3)),
                            'titulo' => $desc,
                            'evento' => $desc,
                            'autor'  => $autor,
                            'data'   => !empty($r['DT_ISO']) ? ($r['DT_ISO'] . 'Z') : date('c'),
                        ];
                    }
                }
                oci_free_statement($stmtR);
            }
        }

        // 2. Eventos de HISTORICO_PROJETOS
        $sqlH = "SELECT h.ID_HISTORICO, h.CD_STATUS, sp.DS_STATUS_PROJETO,
                        TO_CHAR(h.DT_HISTORICO, 'YYYY-MM-DD\"T\"HH24:MI:SS') AS DT_ISO
                   FROM HISTORICO_PROJETOS h
                   LEFT JOIN STATUS_PROJETO sp ON sp.CD_STATUS = h.CD_STATUS
                  WHERE h.ID_PROJETO = :idP
                  ORDER BY h.ID_HISTORICO ASC";
        $stmtH = @oci_parse($conn, $sqlH);
        if ($stmtH) {
            oci_bind_by_name($stmtH, ':idP', $cdProjeto);
            if (@oci_execute($stmtH)) {
                while ($h = oci_fetch_assoc($stmtH)) {
                    $stStr = self::codigoProjetoParaStatus((int)($h['CD_STATUS'] ?? 3));
                    $autor = in_array((int)($h['CD_STATUS'] ?? 3), [5, 6], true) ? $nomeEmpresa : $nomeDesigner;
                    $eventos[] = [
                        'id'     => 'HIST-' . $h['ID_HISTORICO'],
                        'status' => $stStr,
                        'titulo' => 'Status do projeto atualizado para ' . $stStr,
                        'evento' => 'Status do projeto atualizado para ' . $stStr,
                        'autor'  => $autor,
                        'data'   => !empty($h['DT_ISO']) ? ($h['DT_ISO'] . 'Z') : date('c'),
                    ];
                }
            }
            oci_free_statement($stmtH);
        }


        if (empty($eventos)) {
            $eventos[] = [
                'id'     => 'HIST-INIT-' . $cdProjeto,
                'status' => $meta['status'] ?? 'EM PRODUÇÃO',
                'titulo' => 'Projeto iniciado a partir do lote #' . ($cdLote ?: $cdProjeto),
                'evento' => 'Projeto iniciado a partir do lote #' . ($cdLote ?: $cdProjeto),
                'autor'  => $nomeDesigner,
                'data'   => date('c'),
            ];
        }

        return $eventos;
    }

    public static function formatar(array $row, array $lotesMap = [], bool $modoPublicoEstrito = false): array {
        $cdProjeto = (int)$row['CD_PROJETO'];
        $cdStatus  = (int)($row['ULTIMO_STATUS'] ?? 3);

        $state = Auth::getState();
        $meta  = $state['projetosMeta'][(string)$cdProjeto] ?? [];

        $idLote = $meta['idLote'] ?? null;
        $lote   = $idLote !== null ? ($lotesMap[$idLote] ?? null) : null;

        $docDesigner  = trim($row['CPF_CNPJ_CONFECCIONISTA'] ?? '') ?: ($meta['idDesigner'] ?? '');
        $nomeDesigner = $row['NM_CONFECCIONISTA'] ?: ($meta['nomeDesigner'] ?? '');

        $statusStr  = self::codigoProjetoParaStatus($cdStatus, $meta['status'] ?? null);
        $tituloPeca = $meta['tituloPeca'] ?? ($row['NM_PROJETO'] ?: ($lote['titulo'] ?? ('Projeto #' . $cdProjeto)));
        // o relato do designer só existe depois que ele escreve; a descrição do lote não conta como processo criativo
        $processo   = $meta['processoCriativo'] ?? ($row['DS_PROCESSO_CRIATIVO'] ?: '');
        $descricao  = $meta['descricao'] ?? ($row['DS_PROJETO'] ?: $processo);
        $nomeEmpresa = $lote['nomeEmpresa'] ?? '';
        $codigoQr   = 'CNT-QR-' . str_pad((string)$cdProjeto, 4, '0', STR_PAD_LEFT);

        $timeline = self::montarHistoricoETimeline($cdProjeto, $lote ? (int)$lote['cdLote'] : null, $nomeEmpresa, $nomeDesigner, $meta);

        // Cálculo de prazo e eventual atraso em dias úteis (BE-14.3)
        $dataBasePrazo = $meta['prazoBase'] ?? ($lote['reservadoEm'] ?? ($lote['criadoEm'] ?? date('c')));
        $dtLimiteObj   = Auth::adicionarDiasUteis($dataBasePrazo, 10);
        $dataLimiteYmd = $meta['dataLimite'] ?? $dtLimiteObj->format('Y-m-d');
        $diffSeg       = strtotime($dataLimiteYmd . ' 23:59:59') - time();
        $diasRestantes = (int)floor($diffSeg / 86400);
        $atrasado      = ($diasRestantes < 0) && !in_array($statusStr, ['FINALIZADO', 'ENVIADO PARA A LOJA', 'CONCLUÍDO'], true);
        $diasAtraso    = $atrasado ? abs($diasRestantes) : 0;

        $dadosInternosDesigner = Designers::obterDadosInternosParaEmpresa($docDesigner);
        $fotos = is_array($meta['fotos'] ?? null) ? $meta['fotos'] : [];
        $materiais = is_array($meta['materiais'] ?? null) ? $meta['materiais'] : [$lote['material'] ?? 'algodão'];

        $lotePublico = $lote ? [
            'id'              => $lote['id'],
            'cdLote'          => $lote['cdLote'],
            'codigo'          => $lote['codigo'],
            'titulo'          => $lote['titulo'],
            'descricao'       => $lote['descricao'],
            'material'        => $lote['material'],
            'pesoKg'          => $lote['pesoKg'],
            'peso'            => $lote['peso'],
            'empresaId'       => $lote['empresaId'],
            'nomeEmpresa'     => $lote['nomeEmpresa'],
            'empresaParceira' => $lote['nomeEmpresa'],
            'perfil_loja'     => $lote['perfil_loja'],
            'briefing'        => $lote['briefing'],
            'cartilhaPadrao'  => $lote['cartilhaPadrao'] ?? null,
        ] : null;

        if ($modoPublicoEstrito) {
            // Registros antigos podem ter CPF/CNPJ no texto do rastreamento: nada disso sai na resposta pública
            $timelinePublica = array_map(function ($ev) {
                foreach (['titulo', 'evento'] as $k) {
                    if (isset($ev[$k])) {
                        $ev[$k] = trim(preg_replace('/\(\s*\)/', '', preg_replace('/\b\d{11}(\d{3})?\b/', '', (string)$ev[$k])));
                    }
                }
                return $ev;
            }, $timeline);
            // Regra BE-13.1 e BE-13.2: Nenhum dado pessoal (CPF, e-mail, telefone, endereço) na resposta pública da peça
            return [
                'id'               => (string)$cdProjeto,
                'cd_projeto'       => (string)$cdProjeto,
                'codigoPublicoQr'  => $codigoQr,
                'cd_publico'       => $codigoQr,
                'status'           => $statusStr,
                'tituloPeca'       => $tituloPeca,
                'peca'             => $tituloPeca,
                'lote_nome'        => $lote['titulo'] ?? $tituloPeca,
                'designer_nome'    => $nomeDesigner,
                'confeccionista'   => $nomeDesigner,
                'material'         => $lote['descricao'] ?? ($lote['material'] ?? 'Material têxtil reaproveitado'),
                'materiais'        => $materiais,
                'codigoLote'       => $lote['codigo'] ?? ('L' . str_pad((string)$cdProjeto, 3, '0', STR_PAD_LEFT) . date('dmY')),
                'nomeEmpresa'      => $nomeEmpresa,
                'pesoKg'           => $lote['pesoKg'] ?? 0,
                'processoCriativo' => $processo,
                'ds_descricao'     => $descricao,
                'quantidadePecas'  => (int)($meta['quantidadePecas'] ?? ($lote['quantidadePecas'] ?? 0)),
                'fotos'            => $fotos,
                'lote'             => $lotePublico,
                'timeline'         => $timelinePublica,
                'historico'        => $timelinePublica,
            ];
        }

        return [
            'id'                    => (string)$cdProjeto,
            'cd_projeto'            => (string)$cdProjeto,
            'idLote'                => $lote ? $lote['id'] : $idLote,
            'cd_lote'               => $lote ? $lote['id'] : $idLote,
            'idDesigner'            => $docDesigner,
            'designer_id'           => $docDesigner,
            'designer_nome'         => $nomeDesigner,
            'designerNota'          => $dadosInternosDesigner['nota'],
            'designerRestricaoAtiva'=> $dadosInternosDesigner['restricaoAtiva'],
            'contatoConfeccionista' => [
                'nome'           => $nomeDesigner,
                'canalContato'   => 'Mensagem interna CONTINUUM',
                'nota'           => $dadosInternosDesigner['nota'],
                'restricaoAtiva' => $dadosInternosDesigner['restricaoAtiva'],
            ],
            'status'                => $statusStr,
            'tituloPeca'            => $tituloPeca,
            'lote_nome'             => $lote['titulo'] ?? $tituloPeca,
            'codigoLote'            => $lote['codigo'] ?? ('L' . str_pad((string)$cdProjeto, 3, '0', STR_PAD_LEFT) . date('dmY')),
            'pesoKg'                => $lote['pesoKg'] ?? 0,
            'briefing'              => $lote['briefing'] ?? ['ideiaMarca' => $descricao],
            'processoCriativo'      => $processo,
            'ds_descricao'          => $descricao,
            'quantidadePecas'       => (int)($meta['quantidadePecas'] ?? ($lote['quantidadePecas'] ?? 0)),
            'materiais'             => $materiais,
            'fotos'                 => $fotos,
            'checklistInspecao'     => $meta['checklistInspecao'] ?? null,
            'finalizadoEm'          => $meta['finalizadoEm'] ?? null,
            'motivoAjuste'          => $meta['motivoAjuste'] ?? null,
            'dataLimite'            => $dataLimiteYmd,
            'diasRestantes'         => $diasRestantes,
            'atrasado'              => $atrasado,
            'diasAtraso'            => $diasAtraso,
            'codigoPublicoQr'       => $codigoQr,
            'cd_publico'            => $codigoQr,
            'lote'                  => $lotePublico,
            'timeline'              => $timeline,
            'historico'             => $timeline,
            'acompanhamentos'       => $timeline,
        ];
    }

    private static function mapaLotes(): array {
        $todos = Lotes::listarTodos();
        $map = [];
        foreach ($todos as $l) {
            $map[$l['id']] = $l;
        }
        return $map;
    }

    /** Linhas cruas de PROJETOS (sem formatar); base de listarTodos e listarPorLotes. */
    private static function linhasProjetos(): array {
        $conn = Database::getConnection();
        $sql  = "
            SELECT p.CD_PROJETO,
                   p.DATA_PROJETO,
                   p.DS_PROCESSO_CRIATIVO,
                   p.NM_PROJETO,
                   p.DS_PROJETO,
                   p.CPF_CNPJ_CONFECCIONISTA,
                   c.NM_CONFECCIONISTA,
                   (
                       SELECT h.CD_STATUS
                         FROM HISTORICO_PROJETOS h
                        WHERE h.ID_PROJETO = p.CD_PROJETO
                        ORDER BY h.ID_HISTORICO DESC
                        FETCH FIRST 1 ROWS ONLY
                   ) AS ULTIMO_STATUS
              FROM PROJETOS p
              LEFT JOIN CONFECCIONISTA c ON TRIM(c.CPF_CNPJ) = TRIM(p.CPF_CNPJ_CONFECCIONISTA)
             ORDER BY p.CD_PROJETO
        ";
        $stmt = oci_parse($conn, $sql);
        oci_execute($stmt);
        $linhas = [];
        while ($row = oci_fetch_assoc($stmt)) {
            $linhas[] = $row;
        }
        oci_free_statement($stmt);
        return $linhas;
    }

    public static function listarTodos(bool $modoPublicoEstrito = false): array {
        $lotesMap = self::mapaLotes();
        $projetos = [];
        foreach (self::linhasProjetos() as $row) {
            $projetos[] = self::formatar($row, $lotesMap, $modoPublicoEstrito);
        }
        return $projetos;
    }

    /**
     * Projetos cujo lote está em $lotesEmpresa (lotes já formatados de uma empresa).
     * Filtra as linhas antes de formatar: formatar cada projeto custa consultas de timeline.
     */
    public static function listarPorLotes(array $lotesEmpresa): array {
        $lotesMap = [];
        foreach ($lotesEmpresa as $l) {
            $lotesMap[$l['id']] = $l;
        }
        if (!$lotesMap) {
            return [];
        }
        $state = Auth::getState();
        $projetos = [];
        foreach (self::linhasProjetos() as $row) {
            $meta   = $state['projetosMeta'][(string)(int)$row['CD_PROJETO']] ?? [];
            $idLote = $meta['idLote'] ?? null;
            if ($idLote === null || !isset($lotesMap[$idLote])) {
                continue;
            }
            $projetos[] = self::formatar($row, $lotesMap);
        }
        return $projetos;
    }

    public static function obterPorId($idParam, bool $modoPublicoEstrito = false): ?array {
        $alvo  = trim((string)$idParam);
        $idNum = self::extrairIdNumerico($alvo);
        // shortcut: formata só o projeto de mesmo CD_PROJETO antes da varredura completa (extrairIdNumerico aceita CNT-QR-n).
        // Código público customizado diferente do padrão cai na varredura.
        if ($idNum !== null) {
            foreach (self::linhasProjetos() as $row) {
                if ((int)$row['CD_PROJETO'] !== $idNum) {
                    continue;
                }
                $p = self::formatar($row, self::mapaLotes(), $modoPublicoEstrito);
                if (
                    strcasecmp($p['id'], $alvo) === 0 ||
                    strcasecmp($p['codigoPublicoQr'], $alvo) === 0 ||
                    ($idNum !== null && (int)$p['id'] === $idNum)
                ) {
                    return $p;
                }
                break;
            }
        }
        $todos = self::listarTodos($modoPublicoEstrito);
        foreach ($todos as $p) {
            if (
                strcasecmp($p['id'], $alvo) === 0 ||
                strcasecmp($p['codigoPublicoQr'], $alvo) === 0 ||
                ($idNum !== null && (int)$p['id'] === $idNum)
            ) {
                return $p;
            }
        }
        return null;
    }

    /**
     * BE-13.1 a BE-13.6: Consulta pública de peça finalizada por CD_PUBLICO ou ID
     */
    public static function obterPecaPublica(string $codigoOuId): ?array {
        $p = self::obterPorId($codigoOuId, true);
        if (!$p) {
            return null;
        }
        // Regra BE-13.3: Projeto não finalizado retorna null (404 no controller)
        if ($p['status'] !== 'FINALIZADO') {
            return null;
        }
        return $p;
    }

    /** Endereço do front onde a página pública da peça está publicada (QR impresso precisa apontar para ele, não para a API). */
    private static function urlDoFront(): string {
        $env = getenv('FRONTEND_URL');
        if ($env) {
            return rtrim($env, '/');
        }
        $ref = $_SERVER['HTTP_REFERER'] ?? '';
        $i = strpos($ref, '/pages/');
        if ($i !== false) {
            return substr($ref, 0, $i);
        }
        return 'http://127.0.0.1:5500/frontend';
    }

    /**
     * BE-13.5: URL pública da peça; a imagem do QR é gerada pelo front a partir dela.
     */
    public static function gerarQrCodePublico(string $codigoOuId): ?array {
        $p = self::obterPorId($codigoOuId, true);
        if (!$p) {
            return null;
        }
        $cdPub = $p['codigoPublicoQr'];
        $urlPublica = self::urlDoFront() . '/pages/empresa/peca-publica/index.html?codigo=' . rawurlencode($cdPub);

        return [
            'idProjeto'           => $p['id'],
            'codigoPublicoQr'     => $cdPub,
            'urlPublica'          => $urlPublica,
            'payloadDecodificado' => $urlPublica,
        ];
    }

    public static function listarPorDesigner(string $designerIdParam): array {
        $doc = Designers::extrairDocumento($designerIdParam);
        if ($doc === '') {
            return [];
        }

        $meus = [];
        foreach (self::listarTodos() as $p) {
            if ($p['idDesigner'] === $doc) {
                $meus[] = $p;
            }
        }
        return $meus;
    }

    public static function listarPorEmpresa(): array {
        $emp = Empresas::obterAtual();
        if (!$emp) {
            return [];
        }
        return self::listarPorLotes(Lotes::listarPorEmpresa($emp['cnpj']));
    }

    // Eventos textuais da timeline ficam em RASTREAMENTO (lido em montarHistoricoETimeline).
    private static function registrarEventoTimeline(array $projeto, int $cdStatusLote, string $descricao): void {
        if (!empty($projeto['idLote'])) {
            Lotes::registrarRastreamento((int)$projeto['idLote'], $cdStatusLote, $descricao);
        }
    }

    private const STATUS_PROJETO_ENCERRADO = ['INTERROMPIDO', 'CANCELADO', 'FINALIZADO', 'FINALIZADO — NÃO APROVEITADO', 'CONCLUÍDO'];

    // Projeto em andamento do lote para este designer (um lote pode ser reservado de novo por outro designer).
    public static function projetoAtivoDoLote(int $cdLote, string $docDesigner): ?string {
        foreach ((Auth::getState()['projetosMeta'] ?? []) as $cdProj => $pMeta) {
            if ((int)($pMeta['idLote'] ?? 0) === $cdLote
                && ($pMeta['idDesigner'] ?? '') === $docDesigner
                && !in_array($pMeta['status'] ?? '', self::STATUS_PROJETO_ENCERRADO, true)) {
                return (string)$cdProj;
            }
        }
        return null;
    }

    /**
     * Cria o projeto do lote reservado, se ainda não existir um ativo (R2 M3), ou avança o status do existente.
     * $status null mantém o status atual do projeto existente; na criação o padrão é RESERVADO.
     */
    public static function garantirProjetoParaLote(int $cdLote, string $docDesigner, string $titulo, string $descricao, ?string $status = null): array {
        $existente = self::projetoAtivoDoLote($cdLote, $docDesigner);
        if ($existente !== null) {
            $atual = self::obterPorId($existente);
            if ($status !== null && ($atual['status'] ?? '') !== $status) {
                return self::alterarStatus($existente, $status, [], true);
            }
            return $atual;
        }
        $status = $status ?? 'RESERVADO';
        $state = Auth::getState();

        $conn = Database::getConnection();
        $stmtMax = oci_parse($conn, "SELECT NVL(MAX(CD_PROJETO), 0) + 1 AS NEXT_ID FROM PROJETOS");
        oci_execute($stmtMax);
        $cdProjeto = (int)(oci_fetch_assoc($stmtMax)['NEXT_ID'] ?? 4);
        oci_free_statement($stmtMax);

        $nmProj = mb_substr($titulo ?: 'Projeto em criação', 0, 100);
        $dsProj = mb_substr($descricao ?: 'Transformação criativa de lote têxtil.', 0, 500);

        $ins = oci_parse($conn, "
            INSERT INTO PROJETOS (CD_PROJETO, DATA_PROJETO, DS_PROCESSO_CRIATIVO, NM_PROJETO, DS_PROJETO, CPF_CNPJ_CONFECCIONISTA)
            VALUES (:cd, SYSTIMESTAMP, :proc, :nm, :ds, :doc)
        ");
        oci_bind_by_name($ins, ':cd', $cdProjeto);
        $semProcesso = null;
        oci_bind_by_name($ins, ':proc', $semProcesso);
        oci_bind_by_name($ins, ':nm', $nmProj);
        oci_bind_by_name($ins, ':ds', $dsProj);
        oci_bind_by_name($ins, ':doc', $docDesigner);
        @oci_execute($ins, OCI_COMMIT_ON_SUCCESS);
        oci_free_statement($ins);

        $cdStatus = self::statusParaCodigoProjeto($status);
        $insH = oci_parse($conn, "INSERT INTO HISTORICO_PROJETOS (ID_PROJETO, CD_STATUS) VALUES (:idP, :st)");
        oci_bind_by_name($insH, ':idP', $cdProjeto);
        oci_bind_by_name($insH, ':st', $cdStatus);
        @oci_execute($insH, OCI_COMMIT_ON_SUCCESS);
        oci_free_statement($insH);

        // R3: SLA de 10 dias úteis contado da reserva (reservado_em), não do recebimento
        $prazoBase = $state['lotesMeta'][(string)$cdLote]['reservadoEm'] ?? date('c');
        $state['projetosMeta'][(string)$cdProjeto] = [
            'idLote'     => (string)$cdLote,
            'idDesigner' => $docDesigner,
            'status'     => $status,
            'prazoBase'  => $prazoBase,
            'dataLimite' => Auth::adicionarDiasUteis($prazoBase, 10)->format('Y-m-d'),
        ];
        Auth::saveState($state);

        return self::obterPorId($cdProjeto);
    }

    // Encerra o projeto da reserva sem tocar no lote (expiração ou cancelamento antes do recebimento).
    public static function encerrarProjetoDaReserva(int $cdLote, string $docDesigner, string $status = 'CANCELADO'): void {
        $cdProjeto = self::projetoAtivoDoLote($cdLote, $docDesigner);
        if ($cdProjeto === null) {
            return;
        }
        $conn = Database::getConnection();
        $cdStatus = self::statusParaCodigoProjeto($status);
        $idP = (int)$cdProjeto;
        $insH = oci_parse($conn, "INSERT INTO HISTORICO_PROJETOS (ID_PROJETO, CD_STATUS) VALUES (:idP, :st)");
        oci_bind_by_name($insH, ':idP', $idP);
        oci_bind_by_name($insH, ':st', $cdStatus);
        @oci_execute($insH, OCI_COMMIT_ON_SUCCESS);
        oci_free_statement($insH);

        $state = Auth::getState();
        $state['projetosMeta'][$cdProjeto]['status'] = $status;
        Auth::saveState($state);
    }

    public static function alterarStatus(string $idParam, string $novoStatus, array $dados = [], bool $transicaoInterna = false): array {
        $projeto = self::obterPorId($idParam);
        if (!$projeto) {
            throw new RuntimeException('Projeto não encontrado.');
        }

        $novoStatusNorm = mb_strtoupper(trim($novoStatus), 'UTF-8');
        if (!in_array($novoStatusNorm, Lotes::STATUS_OFICIAIS, true)) {
            throw new InvalidArgumentException("Status '{$novoStatus}' não pertence à lista oficial de status.");
        }

        if (!$transicaoInterna) {
            $sessao = Auth::obterSessaoRequisicao();
            // Regra BE-12.5: Outra empresa não pode aprovar ou alterar o projeto
            if ($sessao && ($sessao['perfil'] ?? '') === 'empresa') {
                $cnpjSessao = Empresas::extrairCnpj((string)($sessao['empresaId'] ?? ''));
                $cnpjProjeto = Empresas::extrairCnpj((string)($projeto['lote']['empresaId'] ?? ''));
                if (strlen($cnpjSessao) === 14 && strlen($cnpjProjeto) === 14 && $cnpjSessao !== $cnpjProjeto) {
                    throw new DomainException('Você não tem permissão para aprovar ou alterar um projeto pertencente a outra empresa.');
                }
                // Regra BE-18.3: OPERADOR não pode finalizar peça/QR
                $perfilEmp = strtoupper((string)($sessao['usuarioEmpresa']['perfil'] ?? $sessao['perfilEmpresa'] ?? 'ADMIN'));
                if ($novoStatusNorm === 'FINALIZADO' && $perfilEmp !== 'ADMIN') {
                    throw new DomainException('Apenas o administrador da empresa pode aprovar e finalizar peças.');
                }
            }

            // Regra BE-12.2: Projeto EM PRODUÇÃO (ou RESERVADO/DISPONÍVEL) não pode pular direto para FINALIZADO
            if ($novoStatusNorm === 'FINALIZADO') {
                if (!in_array($projeto['status'], ['ENVIADO PARA A LOJA', 'CONCLUÍDO', 'FINALIZADO'], true)) {
                    throw new InvalidArgumentException('Um projeto que ainda está EM PRODUÇÃO não pode ser finalizado antes de ser enviado para a loja pelo confeccionista.');
                }
                // Regra BE-12.1: o checklist de 4 itens é obrigatório e deve vir completo
                $chk = is_array($dados['checklist'] ?? null) ? $dados['checklist'] : [];
                $marcados = array_filter($chk, fn($v) => (bool)$v === true);
                if (count($marcados) < 4) {
                    throw new InvalidArgumentException('Todos os 4 itens do checklist de inspeção física devem estar marcados para aprovar e finalizar o projeto.');
                }
            }

            // Regra BE-03: a empresa só decide sobre peça já enviada pelo confeccionista; as demais etapas têm dono próprio
            $transicoesDaEmpresa = [
                'ENVIADO PARA A LOJA' => ['FINALIZADO', 'EM AJUSTE', 'FINALIZADO — NÃO APROVEITADO'],
            ];
            if ($novoStatusNorm === $projeto['status']) {
                return $projeto;
            }
            if (!in_array($novoStatusNorm, $transicoesDaEmpresa[$projeto['status']] ?? [], true)) {
                throw new InvalidArgumentException("Transição não permitida: de '{$projeto['status']}' para '{$novoStatusNorm}'.");
            }

            // Regra BE-12.3 e BE-12.4: Solicitar ajuste exige motivo obrigatório
            if ($novoStatusNorm === 'EM AJUSTE') {
                $motivoAjuste = trim((string)($dados['motivo'] ?? $dados['observacao'] ?? ''));
                if ($motivoAjuste === '') {
                    throw new InvalidArgumentException('O motivo da solicitação de ajuste é obrigatório.');
                }
            }
        }

        $cdProjeto = (int)$projeto['id'];
        $cdStatus  = self::statusParaCodigoProjeto($novoStatusNorm);
        $conn      = Database::getConnection();

        $insH = oci_parse($conn, "INSERT INTO HISTORICO_PROJETOS (ID_PROJETO, CD_STATUS) VALUES (:idP, :st)");
        oci_bind_by_name($insH, ':idP', $cdProjeto);
        oci_bind_by_name($insH, ':st', $cdStatus);
        @oci_execute($insH, OCI_COMMIT_ON_SUCCESS);
        oci_free_statement($insH);

        $state = Auth::getState();
        $pMeta = $state['projetosMeta'][(string)$cdProjeto] ?? [];
        $pMeta['status'] = $novoStatusNorm;

        if ($novoStatusNorm === 'FINALIZADO') {
            $pMeta['finalizadoEm']      = date('c');
            self::registrarEventoTimeline($projeto, 5, 'Inspeção física de 4 etapas concluída e peça aprovada pela loja.');
            Notificacoes::registrar(
                'PROJETO_FINALIZADO',
                'designer',
                (string)$projeto['idDesigner'],
                'Seu projeto foi aprovado e finalizado!',
                "A peça '{$projeto['tituloPeca']}' passou pela inspeção física e recebeu a Tag QR Code {$projeto['codigoPublicoQr']}.",
                (string)$cdProjeto
            );
        } elseif ($novoStatusNorm === 'EM AJUSTE') {
            $motivoAjuste = trim((string)($dados['motivo'] ?? $dados['observacao'] ?? ''));
            $pMeta['motivoAjuste'] = $motivoAjuste;
            self::registrarEventoTimeline($projeto, 4, 'Ajuste solicitado pela loja: ' . $motivoAjuste);
            Notificacoes::registrar(
                'AJUSTE_SOLICITADO',
                'designer',
                (string)$projeto['idDesigner'],
                'Ajuste solicitado no projeto',
                "A loja solicitou um ajuste na peça '{$projeto['tituloPeca']}': {$motivoAjuste}",
                'AJU-' . $cdProjeto . '-' . time()
            );
        }

        if (!empty($dados['liberarPrazo']) || !empty($dados['dataLimite'])) {
            $pMeta['dataLimite'] = !empty($dados['dataLimite'])
                ? (string)$dados['dataLimite']
                : Auth::adicionarDiasUteis(date('c'), 5)->format('Y-m-d');
        }

        $state['projetosMeta'][(string)$cdProjeto] = $pMeta;
        Auth::saveState($state);

        // Sincroniza o lote vinculado
        if (!empty($projeto['idLote'])) {
            try {
                Lotes::atualizar((string)$projeto['idLote'], ['status' => $novoStatusNorm], true);
            } catch (Throwable $e) {
                // Caso lote não exista, mantém atualização do projeto
            }
        }

        return self::obterPorId($cdProjeto);
    }

    /**
     * BE-11.1 a BE-11.5: Conclusão do projeto pelo confeccionista (muda para ENVIADO PARA A LOJA)
     */
    public static function finalizarDesigner(string $idParam, array $dados = []): array {
        $projeto = self::obterPorId($idParam);
        if (!$projeto) {
            throw new RuntimeException('Projeto não encontrado.');
        }

        // Regra BE-11.4: Valida fotos enviadas (formato JPG/PNG e tamanho <= 2MB) antes de qualquer outra verificação
        if (!empty($dados['fotos']) && is_array($dados['fotos'])) {
            Auth::validarListaFotos($dados['fotos']);
        }
        if (!empty($dados['foto'])) {
            Auth::validarFoto($dados['foto']);
        }

        // Regra BE-11.5: Apenas projetos EM PRODUÇÃO ou EM AJUSTE podem ser concluídos pelo confeccionista
        if (!in_array($projeto['status'], ['EM PRODUÇÃO', 'EM AJUSTE'], true)) {
            throw new InvalidArgumentException("Não é possível concluir um projeto com status '{$projeto['status']}'. O projeto deve estar EM PRODUÇÃO ou EM AJUSTE.");
        }

        // Regra BE-11.1: O relato do processo criativo é estritamente obrigatório
        $processoCriativo = trim((string)($dados['processoCriativo'] ?? $dados['ds_processo_criativo'] ?? ''));
        if ($processoCriativo === '') {
            throw new InvalidArgumentException('O preenchimento do processo criativo é obrigatório para concluir o projeto.');
        }

        $cdProjeto  = (int)$projeto['id'];
        $tituloPeca = mb_substr(trim((string)($dados['tituloPeca'] ?? $dados['nomePeca'] ?? $projeto['tituloPeca'])), 0, 100);
        $descricao  = mb_substr(trim((string)($dados['descricao'] ?? $processoCriativo)), 0, 500);
        $procTrunc  = mb_substr($processoCriativo, 0, 1000);
        $qtdPecas   = max(1, (int)($dados['quantidadePecas'] ?? $projeto['quantidadePecas'] ?? 1));
        $materiais  = is_array($dados['materiais'] ?? null) ? array_values($dados['materiais']) : $projeto['materiais'];
        $fotos      = is_array($dados['fotos'] ?? null) ? array_values($dados['fotos']) : (!empty($dados['foto']) ? [$dados['foto']] : $projeto['fotos']);

        $conn = Database::getConnection();
        $upd  = oci_parse($conn, "
            UPDATE PROJETOS
               SET NM_PROJETO           = :nm,
                   DS_PROJETO           = :ds,
                   DS_PROCESSO_CRIATIVO = :proc
             WHERE CD_PROJETO = :cd
        ");
        oci_bind_by_name($upd, ':nm', $tituloPeca);
        oci_bind_by_name($upd, ':ds', $descricao);
        oci_bind_by_name($upd, ':proc', $procTrunc);
        oci_bind_by_name($upd, ':cd', $cdProjeto);
        @oci_execute($upd, OCI_COMMIT_ON_SUCCESS);
        oci_free_statement($upd);

        $state = Auth::getState();
        $pMeta = $state['projetosMeta'][(string)$cdProjeto] ?? [];
        $pMeta['tituloPeca']       = $tituloPeca;
        $pMeta['descricao']        = $descricao;
        $pMeta['processoCriativo'] = $processoCriativo;
        $pMeta['quantidadePecas']  = $qtdPecas;
        $pMeta['materiais']        = $materiais;
        $pMeta['fotos']            = $fotos;
        self::registrarEventoTimeline($projeto, 4, "Confecção concluída pelo designer ({$tituloPeca}). Processo criativo documentado e peça pronta para revisão.");
        $state['projetosMeta'][(string)$cdProjeto] = $pMeta;
        Auth::saveState($state);

        Notificacoes::registrar(
            'PECA_ENVIADA_LOJA',
            'empresa',
            (string)($projeto['lote']['empresaId'] ?? ''),
            'Peça concluída e enviada para revisão',
            "O confeccionista concluiu o projeto '{$tituloPeca}' e enviou para revisão física da loja.",
            (string)$cdProjeto
        );

        // Regra BE-11.2 e BE-11.3: Status vira ENVIADO PARA A LOJA (nunca FINALIZADO nesta etapa)
        return self::alterarStatus((string)$cdProjeto, 'ENVIADO PARA A LOJA', [], true);
    }
}
