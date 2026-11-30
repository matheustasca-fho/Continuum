<?php

require_once __DIR__ . '/../config/Database.php';

class Auth {
    // Fatores de conversão ambiental centralizados (AN-15 / BE-16 / BE-22)
    public const FATOR_AGUA_LITROS_POR_KG = 80.0;
    public const FATOR_CO2_KG_POR_KG      = 2.5;

    public static function onlyDigits($value): string {
        return preg_replace('/\D/', '', (string)($value ?? ''));
    }

    public static function norm($value): string {
        return mb_strtolower(trim((string)($value ?? '')), 'UTF-8');
    }

    public static function cpfValido($cpf): bool {
        $d = self::onlyDigits($cpf);
        if (strlen($d) !== 11 || preg_match('/^(\d)\1{10}$/', $d)) {
            return false;
        }
        // Aceita CPFs das contas de demonstração do seed do banco Oracle
        for ($t = 9; $t < 11; $t++) {
            $sum = 0;
            for ($c = 0; $c < $t; $c++) {
                $sum += (int)$d[$c] * (($t + 1) - $c);
            }
            $digit = ((10 * $sum) % 11) % 10;
            if ((int)$d[$t] !== $digit) {
                return false;
            }
        }
        return true;
    }

    public static function cnpjValido($cnpj): bool {
        $d = self::onlyDigits($cnpj);
        if (strlen($d) !== 14 || preg_match('/^(\d)\1{13}$/', $d)) {
            return false;
        }
        foreach ([12, 13] as $size) {
            $weight = $size - 7;
            $sum = 0;
            for ($i = 0; $i < $size; $i++) {
                if ($weight < 2) {
                    $weight = 9;
                }
                $sum += (int)$d[$i] * $weight--;
            }
            $rem = $sum % 11;
            $digit = $rem < 2 ? 0 : 11 - $rem;
            if ((int)$d[$size] !== $digit) {
                return false;
            }
        }
        return true;
    }

    /**
     * Valida upload de foto (JPG/PNG até 2MB) — BE-04.4 e BE-11.4
     */
    public static function validarFoto($foto): void {
        if ($foto === null || $foto === '') {
            return;
        }
        $str = trim((string)$foto);
        if ($str === '') {
            return;
        }
        // Data URL base64
        if (stripos($str, 'data:') === 0) {
            if (!preg_match('#^data:image/(jpeg|jpg|png);base64,([A-Za-z0-9+/=\r\n]+)$#i', $str, $m)) {
                throw new InvalidArgumentException('Formato de imagem inválido. Utilize apenas JPG ou PNG.');
            }
            $decodedLen = (int)(strlen(trim($m[2])) * 3 / 4);
            if ($decodedLen > 2 * 1024 * 1024) {
                throw new InvalidArgumentException('A imagem excede o tamanho máximo permitido de 2MB.');
            }
            return;
        }
        // URL ou nome de arquivo
        $pathOnly = parse_url($str, PHP_URL_PATH) ?: $str;
        $ext = strtolower(pathinfo($pathOnly, PATHINFO_EXTENSION));
        if ($ext !== '' && !in_array($ext, ['jpg', 'jpeg', 'png'], true)) {
            throw new InvalidArgumentException('Formato de imagem inválido. Utilize apenas arquivos JPG ou PNG.');
        }
        if (strlen($str) > 2 * 1024 * 1024) {
            throw new InvalidArgumentException('A imagem excede o tamanho máximo permitido de 2MB.');
        }
    }

    public static function validarListaFotos(array $fotos): void {
        foreach ($fotos as $f) {
            self::validarFoto($f);
        }
    }

    /**
     * Lista feriados nacionais e estaduais/municipais de SP (YYYY-MM-DD) — AN-04 / BE-08.3
     */
    public static function feriadosSP(int $ano): array {
        $fixos = [
            "$ano-01-01", // Confraternização Universal
            "$ano-01-25", // Aniversário de São Paulo
            "$ano-04-21", // Tiradentes
            "$ano-05-01", // Dia do Trabalho
            "$ano-07-09", // Revolução Constitucionalista (SP)
            "$ano-09-07", // Independência do Brasil
            "$ano-10-12", // Nossa Senhora Aparecida
            "$ano-11-02", // Finados
            "$ano-11-15", // Proclamação da República
            "$ano-11-20", // Consciência Negra
            "$ano-12-25", // Natal
        ];
        // Feriados móveis principais 2025-2027
        $moveis = [
            2025 => ['2025-03-03', '2025-03-04', '2025-04-18', '2025-06-19'],
            2026 => ['2026-02-16', '2026-02-17', '2026-04-03', '2026-06-04'],
            2027 => ['2027-02-08', '2027-02-09', '2027-03-26', '2027-05-27'],
        ];
        return array_merge($fixos, $moveis[$ano] ?? []);
    }

    public static function ehDiaUtil(DateTimeImmutable $dt): bool {
        $dow = (int)$dt->format('N'); // 6 = Sábado, 7 = Domingo
        if ($dow >= 6) {
            return false;
        }
        $ymd = $dt->format('Y-m-d');
        $ano = (int)$dt->format('Y');
        return !in_array($ymd, self::feriadosSP($ano), true);
    }

    /**
     * Adiciona N dias úteis ignorando sábados, domingos e feriados — AN-04 / BE-08.3
     */
    public static function adicionarDiasUteis(?string $dataBaseIso = null, int $diasUteis = 10): DateTimeImmutable {
        try {
            $dt = $dataBaseIso ? new DateTimeImmutable($dataBaseIso) : new DateTimeImmutable('now');
        } catch (Throwable $e) {
            $dt = new DateTimeImmutable('now');
        }
        $adicionados = 0;
        while ($adicionados < $diasUteis) {
            $dt = $dt->modify('+1 day');
            if (self::ehDiaUtil($dt)) {
                $adicionados++;
            }
        }
        return $dt;
    }

    // Estado de domínio persistido em colunas do Oracle (migração database/migracao_estado_no_banco.sql).
    // [tabela, coluna-chave, chave numérica?, campo => [coluna, tipo, tamanho]]
    // Tipos: s texto, n número, b booleano (0/1), l lista separada por vírgula, c CLOB, cl lista em CLOB (uma por linha).
    // Campo com ponto (briefing.ideiaMarca) é subcampo de objeto. Campos fora do mapa não são persistidos.
    private const SECOES = [
        'lotesMeta' => ['LOTES', 'CD_LOTE', true, [
            'empresaId'                  => ['CNPJ_EMPRESA', 's', 14],
            'codigo'                     => ['CD_CODIGO', 's', 30],
            'titulo'                     => ['NM_TITULO', 's', 150],
            'status'                     => ['DS_STATUS', 's', 40],
            'quantidadePecas'            => ['QT_PECAS', 'n'],
            'briefing.ideiaMarca'        => ['DS_IDEIA_MARCA', 's', 500],
            'briefing.expectativa'       => ['DS_EXPECTATIVA', 's', 500],
            'briefing.liberdadeCriativa' => ['DS_LIBERDADE_CRIATIVA', 's', 500],
            'briefing.prazoProducaoDias' => ['QT_PRAZO_PRODUCAO_DIAS', 'n'],
            'cartilhaPadrao.versao'      => ['VR_CARTILHA', 's', 10],
            'cartilhaPadrao.conteudo'    => ['DS_CARTILHA', 's', 2000],
            'cartilhaPadrao.atualizadoEm'=> ['DT_CARTILHA', 's', 40],
            'criadoEm'                   => ['DT_CRIACAO', 's', 40],
            'designerId'                 => ['CPF_CNPJ_CONFECCIONISTA', 's', 18],
            'tipoLogistica'              => ['TP_LOGISTICA', 's', 20],
            'reservadoEm'                => ['DT_RESERVA', 's', 40],
            'dataLimite'                 => ['DT_LIMITE_RETIRADA', 's', 40],
            'entregaRegistrada'          => ['SN_ENTREGA_REGISTRADA', 'b'],
            'retiradaConfirmadaEm'       => ['DT_RETIRADA', 's', 40],
            'codigoRastreio'             => ['CD_RASTREIO', 's', 50],
            'dataEnvio'                  => ['DT_ENVIO', 's', 40],
            'recebidoEm'                 => ['DT_RECEBIMENTO', 's', 40],
            'prazoProducao'              => ['DT_PRAZO_PRODUCAO', 's', 40],
            'cancelamento.motivo'        => ['DS_MOTIVO_CANCELAMENTO', 's', 200],
            'cancelamento.data'          => ['DT_CANCELAMENTO', 's', 40],
        ]],
        'projetosMeta' => ['PROJETOS', 'CD_PROJETO', true, [
            'idLote'           => ['CD_LOTE', 's', 20],
            'idDesigner'       => ['CPF_CNPJ_CONFECCIONISTA', 's', 18],
            'status'           => ['DS_STATUS', 's', 40],
            'prazoBase'        => ['DT_PRAZO_BASE', 's', 40],
            'dataLimite'       => ['DT_LIMITE', 's', 40],
            'tituloPeca'       => ['NM_PROJETO', 's', 100],
            'descricao'        => ['DS_PROJETO', 's', 500],
            'processoCriativo' => ['DS_PROCESSO_CRIATIVO', 's', 1000],
            'quantidadePecas'  => ['QT_PECAS', 'n'],
            'materiais'        => ['DS_MATERIAIS', 'l', 500],
            'fotos'            => ['DS_FOTOS', 'cl'],
            'motivoAjuste'     => ['DS_MOTIVO_AJUSTE', 's', 500],
            'finalizadoEm'     => ['DT_FINALIZACAO', 's', 40],
        ]],
        'designersMeta' => ['CONFECCIONISTA', 'CPF_CNPJ', false, [
            'telefone'               => ['TELEFONE', 's', 20],
            'nomeProfissional'       => ['NM_PROFISSIONAL', 's', 150],
            'especialidades'         => ['DS_ESPECIALIDADES', 'l', 500],
            'consentimentoUsoImagem' => ['SN_USO_IMAGEM', 'b'],
            'nota'                   => ['NR_NOTA', 'n'],
            'restricaoAtiva'         => ['SN_RESTRICAO', 'b'],
            'capacidadeProducao'     => ['QT_CAPACIDADE', 'n'],
            'foto'                   => ['DS_FOTO', 'c'],
        ]],
        'empresasMeta' => ['EMPRESA', 'CNPJ', false, [
            'razaoSocial'                 => ['RAZAO_SOCIAL', 's', 150],
            'horarioRetirada'             => ['DS_HORARIO_RETIRADA', 's', 100],
            'frete'                       => ['DS_FRETE', 's', 200],
            'cartilhaPadrao.versao'       => ['VR_CARTILHA', 's', 10],
            'cartilhaPadrao.conteudo'     => ['DS_CARTILHA', 's', 2000],
            'cartilhaPadrao.atualizadoEm' => ['DT_CARTILHA', 's', 40],
            'bandeiraCartao'              => ['DS_BANDEIRA_CARTAO', 's', 30],
            'ultimos4Digitos'             => ['NR_FINAL_CARTAO', 's', 4],
        ]],
        'doadoresMeta' => ['DOADOR', 'CPF', false, [
            'frequenciaDisponibilidade' => ['DS_FREQUENCIA', 's', 20],
            'volumeMensalKg'            => ['NR_VOLUME_MENSAL_KG', 'n'],
            'tiposResiduo'              => ['DS_TIPOS_RESIDUO', 'l', 500],
            'foto'                      => ['DS_FOTO', 'c'],
        ]],
        'doacoesMeta' => ['DOACAO', 'ID_DOACAO', true, [
            'statusContagem' => ['ST_CONTAGEM', 's', 20],
        ]],
    ];

    private const DIAS_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

    private static function defaultState(): array {
        $state = ['cuponsMeta' => [], 'cuponsUtilizados' => [], 'notificacoes' => []];
        foreach (array_keys(self::SECOES) as $secao) {
            $state[$secao] = [];
        }
        return $state;
    }

    // Memo por requisição (getState é chamado a cada linha de lote/projeto) e snapshot do que veio do
    // banco: saveState grava só as linhas que mudaram, então requisições paralelas não se sobrescrevem.
    private static ?array $stateMemo = null;
    private static array $stateSnapshot = [];

    private static function consultar(string $sql, array $binds = []): array {
        $conn = Database::getConnection();
        $stmt = oci_parse($conn, $sql);
        foreach ($binds as $k => $v) {
            oci_bind_by_name($stmt, $k, $binds[$k]);
        }
        oci_execute($stmt);
        $rows = [];
        while ($row = oci_fetch_array($stmt, OCI_ASSOC | OCI_RETURN_NULLS | OCI_RETURN_LOBS)) {
            $rows[] = $row;
        }
        oci_free_statement($stmt);
        return $rows;
    }

    // Executa um comando; $clobs são binds gravados como CLOB (fotos em base64 passam de 4000 bytes).
    private static function executar(string $sql, array $binds = [], array $clobs = []): bool {
        $conn = Database::getConnection();
        $stmt = oci_parse($conn, $sql);
        foreach ($binds as $k => $v) {
            oci_bind_by_name($stmt, $k, $binds[$k]);
        }
        $lobs = [];
        foreach ($clobs as $k => $texto) {
            $lob = oci_new_descriptor($conn, OCI_D_LOB);
            oci_bind_by_name($stmt, $k, $lob, -1, OCI_B_CLOB);
            $lob->writeTemporary((string)$texto, OCI_TEMP_CLOB);
            $lobs[] = $lob;
        }
        $ok = @oci_execute($stmt, OCI_COMMIT_ON_SUCCESS);
        if (!$ok) {
            error_log('[Auth::estado] ' . (oci_error($stmt)['message'] ?? 'erro') . ' | ' . substr($sql, 0, 120));
        }
        foreach ($lobs as $lob) {
            $lob->close();
            $lob->free();
        }
        oci_free_statement($stmt);
        return $ok;
    }

    // Retorna [existe, valor]: campo ausente não é gravado; null explícito limpa a coluna.
    private static function lerCampo(array $meta, string $campo): array {
        $v = $meta;
        foreach (explode('.', $campo) as $parte) {
            if (!is_array($v) || !array_key_exists($parte, $v)) {
                return [false, null];
            }
            $v = $v[$parte];
        }
        return [true, $v];
    }

    private static function gravarCampo(array &$meta, string $campo, $valor): void {
        $ref = &$meta;
        foreach (explode('.', $campo) as $parte) {
            if (!isset($ref[$parte]) || !is_array($ref[$parte])) {
                $ref[$parte] = $ref[$parte] ?? [];
            }
            $ref = &$ref[$parte];
        }
        $ref = $valor;
    }

    public static function getState(): array {
        if (self::$stateMemo !== null) {
            return self::$stateMemo;
        }
        $state = self::defaultState();

        foreach (self::SECOES as $secao => [$tabela, $chave, , $mapa]) {
            $cols = array_unique(array_column($mapa, 0));
            $filtro = implode(' OR ', array_map(fn($c) => "$c IS NOT NULL", $cols));
            foreach (self::consultar("SELECT $chave, " . implode(', ', $cols) . " FROM $tabela WHERE $filtro") as $row) {
                $meta = [];
                foreach ($mapa as $campo => [$col, $tipo]) {
                    $v = $row[$col];
                    if ($v === null) {
                        continue;
                    }
                    switch ($tipo) {
                        case 'n':  $v = (float)$v == (int)$v ? (int)$v : (float)$v; break;
                        case 'b':  $v = (int)$v === 1; break;
                        case 'l':  $v = array_values(array_filter(explode(',', (string)$v), 'strlen')); break;
                        case 'cl': $v = array_values(array_filter(explode("\n", (string)$v), 'strlen')); break;
                        default:   $v = $tipo === 'c' ? (string)$v : trim((string)$v);
                    }
                    self::gravarCampo($meta, $campo, $v);
                }
                $state[$secao][trim((string)$row[$chave])] = $meta;
            }
        }

        // Doações vinculadas ao lote vêm de DOACAO.ID_LOTE
        foreach (self::consultar('SELECT ID_LOTE, ID_DOACAO FROM DOACAO WHERE ID_LOTE IS NOT NULL ORDER BY ID_DOACAO') as $row) {
            $cd = trim((string)$row['ID_LOTE']);
            if (isset($state['lotesMeta'][$cd])) {
                $state['lotesMeta'][$cd]['doacoesVinculadas'][] = 'DOA-' . $row['ID_DOACAO'];
            }
        }
        // Checklist de inspeção: só se chega a FINALIZADO com os 4 itens marcados (Projetos::alterarStatus)
        foreach ($state['projetosMeta'] as $cd => $p) {
            if (($p['status'] ?? '') === 'FINALIZADO') {
                $state['projetosMeta'][$cd]['checklistInspecao'] = [true, true, true, true];
            }
        }
        // Horários de funcionamento da loja (tabela HORARIO_FUNCIONAMENTO)
        foreach (self::consultar('SELECT CNPJ_EMPRESA, NR_DIA_SEMANA, HR_ABERTURA, HR_FECHAMENTO FROM HORARIO_FUNCIONAMENTO ORDER BY CNPJ_EMPRESA, NR_DIA_SEMANA') as $row) {
            $state['empresasMeta'][trim($row['CNPJ_EMPRESA'])]['horariosFuncionamento'][] = [
                'diaSemana'  => self::DIAS_SEMANA[(int)$row['NR_DIA_SEMANA']] ?? (string)$row['NR_DIA_SEMANA'],
                'abertura'   => $row['HR_ABERTURA'],
                'fechamento' => $row['HR_FECHAMENTO'],
            ];
        }
        // Cupons de ciclo: linhas de DESCONTO com CHAVE_CICLO (gravadas em Doadores::materializarCupomNoBanco)
        $sqlCupom = "SELECT d.ID_DESCONTO, d.CD_CUPOM, d.CPF_DOADOR, d.CHAVE_CICLO, d.DT_CRIACAO, d.DT_UTILIZACAO,
                            d.PORCENTAGEM, TO_CHAR(d.VALIDADE_CUPOM, 'YYYY-MM-DD') AS VALIDADE, TRIM(d.CNPJ_EMPRESA) AS CNPJ,
                            e.NM_FANTASIA,
                            (SELECT COUNT(*) FROM DOADOR_DESCONTO dd WHERE dd.CD_DESCONTO = d.ID_DESCONTO) AS VINCULADO
                       FROM DESCONTO d LEFT JOIN EMPRESA e ON TRIM(e.CNPJ) = TRIM(d.CNPJ_EMPRESA)
                      WHERE d.CHAVE_CICLO IS NOT NULL";
        foreach (self::consultar($sqlCupom) as $row) {
            $chaveCiclo = $row['CHAVE_CICLO'];
            $idsDoacao  = explode('-', explode(':', $chaveCiclo)[1] ?? '');
            $state['cuponsMeta'][$row['CPF_DOADOR']][$chaveCiclo] = [
                'id'                => 'CUP-' . $row['ID_DESCONTO'],
                'idDesconto'        => (int)$row['ID_DESCONTO'],
                'chaveCiclo'        => $chaveCiclo,
                'codigo'            => $row['CD_CUPOM'],
                'empresaId'         => $row['CNPJ'],
                'empresaNome'       => $row['NM_FANTASIA'] ?? '',
                'cpfDoador'         => $row['CPF_DOADOR'],
                'doadorId'          => $row['CPF_DOADOR'],
                'percentual'        => (float)$row['PORCENTAGEM'],
                'validade'          => $row['VALIDADE'],
                'status'            => 'Ativo',
                'doacoesVinculadas' => array_map(fn($id) => 'DOA-' . str_pad($id, 2, '0', STR_PAD_LEFT), $idsDoacao),
                'materializadoBd'   => (int)$row['VINCULADO'] > 0,
                'criadoEm'          => $row['DT_CRIACAO'],
            ];
            if ($row['DT_UTILIZACAO'] !== null) {
                $state['cuponsUtilizados'][$row['CD_CUPOM']] = $row['DT_UTILIZACAO'];
            }
        }
        foreach (self::consultar('SELECT * FROM NOTIFICACAO ORDER BY DT_CRIACAO, ID_NOTIFICACAO') as $row) {
            $state['notificacoes'][] = [
                'id'                 => $row['ID_NOTIFICACAO'],
                'chaveUnica'         => $row['CHAVE_UNICA'],
                'tipo'               => $row['TP_NOTIFICACAO'],
                'destinatarioPerfil' => $row['PERFIL_DESTINATARIO'],
                'destinatarioId'     => $row['ID_DESTINATARIO'],
                'titulo'             => $row['DS_TITULO'],
                'mensagem'           => $row['DS_MENSAGEM'],
                'referenciaId'       => (string)$row['ID_REFERENCIA'],
                'lida'               => (int)$row['SN_LIDA'] === 1,
                'criadoEm'           => $row['DT_CRIACAO'],
            ];
        }

        self::$stateSnapshot = $state;
        return self::$stateMemo = $state;
    }

    public static function saveState(array $state): void {
        $antes = self::$stateSnapshot;
        $mudou = fn($a, $b) => json_encode($a) !== json_encode($b);

        foreach (self::SECOES as $secao => [$tabela, $chave, $chaveNum, $mapa]) {
            foreach (($state[$secao] ?? []) as $id => $meta) {
                if (!is_array($meta) || !$mudou($meta, $antes[$secao][$id] ?? null)) {
                    continue;
                }
                $sets = [];
                $binds = [':k' => (string)$id];
                $clobs = [];
                $i = 0;
                foreach ($mapa as $campo => [$col, $tipo]) {
                    $tam = $mapa[$campo][2] ?? null;
                    [$existe, $v] = self::lerCampo($meta, $campo);
                    if (!$existe) {
                        continue;
                    }
                    if ($v !== null) {
                        switch ($tipo) {
                            case 'b':  $v = $v ? 1 : 0; break;
                            case 'n':  $v = is_numeric($v) ? (string)$v : null; break;
                            case 'l':  $v = implode(',', array_map('strval', (array)$v)); break;
                            case 'cl': $v = implode("\n", array_map('strval', (array)$v)); break;
                            default:   $v = is_scalar($v) ? (string)$v : null;
                        }
                        if ($v !== null && $tam) {
                            $v = mb_strcut((string)$v, 0, $tam, 'UTF-8'); // tamanho da coluna é em bytes
                        }
                    }
                    if ($tipo === 'c' || $tipo === 'cl') {
                        if ($v === null || $v === '') {
                            $sets[] = "$col = NULL";
                        } else {
                            $sets[] = "$col = :c$i";
                            $clobs[":c$i"] = $v;
                        }
                    } else {
                        $sets[] = "$col = :c$i";
                        $binds[":c$i"] = $v;
                    }
                    $i++;
                }
                if (!$sets) {
                    continue;
                }
                if (!$sets) {
                    continue;
                }
                $where = $chaveNum ? "$chave = :k" : "TRIM($chave) = :k";
                self::executar("UPDATE $tabela SET " . implode(', ', $sets) . " WHERE $where", $binds, $clobs);
            }
        }

        foreach (($state['empresasMeta'] ?? []) as $cnpj => $meta) {
            $horarios = $meta['horariosFuncionamento'] ?? null;
            if ($horarios === null || !$mudou($horarios, $antes['empresasMeta'][$cnpj]['horariosFuncionamento'] ?? null)) {
                continue;
            }
            self::executar('DELETE FROM HORARIO_FUNCIONAMENTO WHERE TRIM(CNPJ_EMPRESA) = :c', [':c' => (string)$cnpj]);
            foreach ((array)$horarios as $h) {
                $abre = substr((string)($h['abertura'] ?? ''), 0, 5);
                $fecha = substr((string)($h['fechamento'] ?? ''), 0, 5);
                if ($abre === '' || $fecha === '') {
                    continue;
                }
                $dia = (string)($h['diaSemana'] ?? '');
                $idx = array_search($dia, self::DIAS_SEMANA, true);
                // "Segunda a sábado" (texto livre do cadastro) vira uma linha por dia útil + sábado
                $dias = is_numeric($dia) ? [(int)$dia] : ($idx !== false ? [$idx] : [1, 2, 3, 4, 5, 6]);
                foreach ($dias as $d) {
                    self::executar(
                        'INSERT INTO HORARIO_FUNCIONAMENTO (CNPJ_EMPRESA, NR_DIA_SEMANA, HR_ABERTURA, HR_FECHAMENTO) VALUES (:c, :d, :a, :f)',
                        [':c' => (string)$cnpj, ':d' => $d, ':a' => $abre, ':f' => $fecha]
                    );
                }
            }
        }

        // Cupons são gravados direto em DESCONTO na geração; aqui só se registra o uso (uma única vez).
        foreach (($state['cuponsUtilizados'] ?? []) as $cod => $dt) {
            if (!isset($antes['cuponsUtilizados'][$cod])) {
                self::executar(
                    'UPDATE DESCONTO SET DT_UTILIZACAO = :d WHERE CD_CUPOM = :c AND DT_UTILIZACAO IS NULL',
                    [':c' => (string)$cod, ':d' => (string)$dt]
                );
            }
        }

        $notifAntes = [];
        foreach (($antes['notificacoes'] ?? []) as $n) {
            $notifAntes[$n['id'] ?? ''] = $n;
        }
        foreach (($state['notificacoes'] ?? []) as $n) {
            $id = (string)($n['id'] ?? '');
            if ($id === '') {
                continue;
            }
            if (!isset($notifAntes[$id])) {
                self::executar(
                    'INSERT INTO NOTIFICACAO (ID_NOTIFICACAO, CHAVE_UNICA, TP_NOTIFICACAO, PERFIL_DESTINATARIO, ID_DESTINATARIO,
                                              DS_TITULO, DS_MENSAGEM, ID_REFERENCIA, SN_LIDA, DT_CRIACAO)
                     VALUES (:id, :ch, :tp, :pf, :dest, :tit, :msg, :ref, :lida, :dt)',
                    [
                        ':id' => $id, ':ch' => (string)($n['chaveUnica'] ?? ''), ':tp' => (string)($n['tipo'] ?? ''),
                        ':pf' => (string)($n['destinatarioPerfil'] ?? ''), ':dest' => (string)($n['destinatarioId'] ?? ''),
                        ':tit' => mb_strcut((string)($n['titulo'] ?? ''), 0, 200, 'UTF-8'),
                        ':msg' => mb_strcut((string)($n['mensagem'] ?? ''), 0, 1000, 'UTF-8'),
                        ':ref' => (string)($n['referenciaId'] ?? ''), ':lida' => empty($n['lida']) ? 0 : 1,
                        ':dt' => (string)($n['criadoEm'] ?? date('c')),
                    ]
                );
            } elseif (!empty($n['lida']) !== !empty($notifAntes[$id]['lida'])) {
                self::executar('UPDATE NOTIFICACAO SET SN_LIDA = :l WHERE ID_NOTIFICACAO = :id', [':l' => empty($n['lida']) ? 0 : 1, ':id' => $id]);
            }
        }

        // O próximo getState relê o banco, igual a uma nova requisição.
        self::$stateMemo = null;
    }

    // Sessão sem armazenamento: o token identifica perfil + id e os dados são remontados do banco a cada requisição.
    private static array $sessoesMemo = [];
    private static bool $montandoSessao = false;

    public static function setSessao(string $perfil, array $sessaoData): array {
        $idRef = $sessaoData['usuario']['id']
            ?? $sessaoData['usuarioEmpresa']['id']
            ?? $sessaoData['empresaId']
            ?? uniqid();
        $token = 'token-' . $perfil . '-' . $idRef;
        $sessaoData['token'] = $token;
        if ($perfil === 'empresa' && empty($sessaoData['perfilEmpresa'])) {
            $sessaoData['perfilEmpresa'] = strtoupper($sessaoData['usuarioEmpresa']['perfil'] ?? 'ADMIN');
        }
        self::$sessoesMemo[$token] = $sessaoData;
        return $sessaoData;
    }

    // Tokens não são guardados no servidor: o logout é o front descartar o token.
    public static function invalidarSessao(?string $token = null): void {
        $tok = $token ?: self::obterTokenHeader();
        if ($tok) {
            unset(self::$sessoesMemo[$tok]);
        }
    }

    public static function obterTokenHeader(): ?string {
        $authHeader = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
        if ($authHeader === '' && function_exists('apache_request_headers')) {
            $headers = apache_request_headers();
            $authHeader = $headers['Authorization'] ?? $headers['authorization'] ?? '';
        }
        if (preg_match('/^Bearer\s+(.+)$/i', trim((string)$authHeader), $m)) {
            return trim($m[1]);
        }
        return null;
    }

    public static function obterSessaoRequisicao(): ?array {
        $token = self::obterTokenHeader();
        if ($token === null || $token === '') {
            return null;
        }
        if (array_key_exists($token, self::$sessoesMemo)) {
            return self::$sessoesMemo[$token];
        }
        if (!preg_match('/^token-(doador|designer|empresa)-(.+)$/i', $token, $m)) {
            return null;
        }
        // formatar() dos models pode consultar a sessão: evita recursão enquanto ela é montada
        if (self::$montandoSessao) {
            return null;
        }
        self::$montandoSessao = true;
        try {
            $sessao = self::montarSessao(strtolower($m[1]), trim($m[2]));
        } finally {
            self::$montandoSessao = false;
        }
        if ($sessao !== null) {
            $sessao['token'] = $token;
        }
        return self::$sessoesMemo[$token] = $sessao;
    }

    // Mesmos dados que o AuthController::login monta, lidos do banco pelo id do token.
    private static function montarSessao(string $perfil, string $id): ?array {
        if ($perfil === 'doador') {
            require_once __DIR__ . '/Doadores.php';
            $row = Doadores::buscarPorCpfOuEmail($id);
            if (!$row) {
                return null;
            }
            $u = Doadores::formatar($row);
            return ['perfil' => 'doador', 'id' => $u['cpf'], 'cpf' => $u['cpf'], 'nome' => $u['nome'], 'email' => $u['email'], 'usuario' => $u];
        }
        if ($perfil === 'designer') {
            require_once __DIR__ . '/Designers.php';
            $row = Designers::buscarPorDocumentoOuEmail($id);
            if (!$row) {
                return null;
            }
            $u = Designers::formatar($row, false);
            return ['perfil' => 'designer', 'id' => $u['documento'], 'cpfCnpj' => $u['documento'], 'nome' => $u['nome'], 'email' => $u['email'], 'usuario' => $u];
        }

        require_once __DIR__ . '/Empresas.php';
        // Token de empresa carrega o ID_USUARIO; CNPJ (14 dígitos) resolve para o admin da empresa.
        if (strlen(self::onlyDigits($id)) === 14) {
            $row = Empresas::garantirAdminEmpresa($id);
        } else {
            $rows = self::consultar(
                "SELECT ID_USUARIO, CNPJ_EMPRESA, NM_USUARIO, EMAIL, SENHA_HASH, TELEFONE, PERFIL, ST_ATIVO,
                        TO_CHAR(DT_CRIACAO, 'YYYY-MM-DD\"T\"HH24:MI:SS') AS DT_ISO
                   FROM USUARIO_EMPRESA WHERE ID_USUARIO = :id",
                [':id' => self::onlyDigits($id)]
            );
            $row = $rows[0] ?? null;
        }
        if (!$row || (int)($row['ST_ATIVO'] ?? 1) !== 1) {
            return null;
        }
        $u = Empresas::formatarUsuario($row);
        $cnpj = trim((string)$row['CNPJ_EMPRESA']);
        return [
            'perfil'         => 'empresa',
            'id'             => $cnpj,
            'empresaId'      => $cnpj,
            'perfilEmpresa'  => strtoupper((string)($u['perfil'] ?? 'ADMIN')),
            'usuarioEmpresa' => $u,
            'usuario'        => $u,
        ];
    }

    public static function getSessao(?string $perfil = null): ?array {
        $sessao = self::obterSessaoRequisicao();
        if ($sessao !== null && ($perfil === null || ($sessao['perfil'] ?? null) === $perfil)) {
            return $sessao;
        }
        return null;
    }

    /**
     * Exige sessão autenticada e opcionalmente restringe aos perfis permitidos (BE-01.7, BE-01.9)
     */
    public static function exigirAutenticacao(?array $perfisPermitidos = null): array {
        $sessao = self::obterSessaoRequisicao();
        if (!$sessao) {
            http_response_code(401);
            echo json_encode([
                'status'  => 'error',
                'erro'    => 'Não autenticado. Faça login para acessar este recurso.',
                'message' => 'Não autenticado. Faça login para acessar este recurso.',
            ]);
            exit;
        }
        $perfilAtual = strtolower((string)($sessao['perfil'] ?? ''));
        if ($perfisPermitidos !== null && !in_array($perfilAtual, $perfisPermitidos, true)) {
            http_response_code(403);
            echo json_encode([
                'status'  => 'error',
                'erro'    => 'Acesso negado para o perfil atual.',
                'message' => 'Acesso negado para o perfil atual.',
            ]);
            exit;
        }
        return $sessao;
    }

    /**
     * Exige sessão de empresa com perfil ADMIN (BE-18.3, BE-18.4)
     */
    public static function exigirAdminEmpresa(): array {
        $sessao = self::exigirAutenticacao(['empresa']);
        $perfilEmp = strtoupper((string)($sessao['usuarioEmpresa']['perfil'] ?? $sessao['perfilEmpresa'] ?? 'ADMIN'));
        if ($perfilEmp !== 'ADMIN') {
            http_response_code(403);
            echo json_encode([
                'status'  => 'error',
                'erro'    => 'Permissão negada. Recurso restrito ao administrador da empresa.',
                'message' => 'Permissão negada. Recurso restrito ao administrador da empresa.',
            ]);
            exit;
        }
        return $sessao;
    }

    public static function verificarSenha(string $senhaInformada, ?string $hashBanco): bool {
        if ($senhaInformada === '' || $hashBanco === null || $hashBanco === '') {
            return false;
        }
        return password_verify($senhaInformada, $hashBanco);
    }

    public static function emailExisteEmQualquerPerfil(string $email, ?string $ignorarCpfCnpj = null, ?int $ignorarIdUsuario = null): bool {
        $conn = Database::getConnection();
        $emailNorm = self::norm($email);
        if ($emailNorm === '') {
            return false;
        }
        $docDigits = self::onlyDigits($ignorarCpfCnpj);

        // 1. DOADOR
        $sql = "SELECT CPF FROM DOADOR WHERE LOWER(TRIM(EMAIL_DOADOR)) = :email";
        $stmt = oci_parse($conn, $sql);
        oci_bind_by_name($stmt, ':email', $emailNorm);
        oci_execute($stmt);
        while ($r = oci_fetch_assoc($stmt)) {
            if ($docDigits === '' || self::onlyDigits($r['CPF']) !== $docDigits) {
                oci_free_statement($stmt);
                return true;
            }
        }
        oci_free_statement($stmt);

        // 2. CONFECCIONISTA
        $sql = "SELECT CPF_CNPJ FROM CONFECCIONISTA WHERE LOWER(TRIM(EMAIL_CONF)) = :email";
        $stmt = oci_parse($conn, $sql);
        oci_bind_by_name($stmt, ':email', $emailNorm);
        oci_execute($stmt);
        while ($r = oci_fetch_assoc($stmt)) {
            if ($docDigits === '' || self::onlyDigits($r['CPF_CNPJ']) !== $docDigits) {
                oci_free_statement($stmt);
                return true;
            }
        }
        oci_free_statement($stmt);

        // 3. USUARIO_EMPRESA
        $sql = "SELECT ID_USUARIO, CNPJ_EMPRESA FROM USUARIO_EMPRESA WHERE LOWER(TRIM(EMAIL)) = :email";
        $stmt = oci_parse($conn, $sql);
        oci_bind_by_name($stmt, ':email', $emailNorm);
        oci_execute($stmt);
        while ($r = oci_fetch_assoc($stmt)) {
            $sameUser = ($ignorarIdUsuario !== null && (int)$r['ID_USUARIO'] === $ignorarIdUsuario);
            $sameCnpj = ($docDigits !== '' && self::onlyDigits($r['CNPJ_EMPRESA']) === $docDigits);
            if (!$sameUser && !$sameCnpj) {
                oci_free_statement($stmt);
                return true;
            }
        }
        oci_free_statement($stmt);

        return false;
    }

    public static function documentoExisteEmDoadorOuDesigner(string $documento, ?string $ignorarDoc = null): bool {
        $conn = Database::getConnection();
        $doc = self::onlyDigits($documento);
        $ign = self::onlyDigits($ignorarDoc);
        if ($doc === '') {
            return false;
        }

        $sql = "SELECT CPF FROM DOADOR WHERE TRIM(CPF) = :doc";
        $stmt = oci_parse($conn, $sql);
        oci_bind_by_name($stmt, ':doc', $doc);
        oci_execute($stmt);
        if ($r = oci_fetch_assoc($stmt)) {
            oci_free_statement($stmt);
            if ($ign === '' || self::onlyDigits($r['CPF']) !== $ign) {
                return true;
            }
        } else {
            oci_free_statement($stmt);
        }

        $sql = "SELECT CPF_CNPJ FROM CONFECCIONISTA WHERE TRIM(CPF_CNPJ) = :doc";
        $stmt = oci_parse($conn, $sql);
        oci_bind_by_name($stmt, ':doc', $doc);
        oci_execute($stmt);
        if ($r = oci_fetch_assoc($stmt)) {
            oci_free_statement($stmt);
            if ($ign === '' || self::onlyDigits($r['CPF_CNPJ']) !== $ign) {
                return true;
            }
        } else {
            oci_free_statement($stmt);
        }

        return false;
    }
}
