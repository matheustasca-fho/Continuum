<?php

require_once __DIR__ . '/Auth.php';

class Notificacoes {

    public const TIPOS_OFICIAIS = [
        'RESERVA_CRIADA',
        'PRAZO_PROXIMO',
        'PRAZO_VENCIDO',
        'ENVIO_REGISTRADO',
        'RECEBIMENTO_CONFIRMADO',
        'PECA_ENVIADA_LOJA',
        'AJUSTE_SOLICITADO',
        'PROJETO_FINALIZADO',
        'CUPOM_GERADO',
        'CUPOM_EXPIRANDO',
    ];

    public static function registrar(
        string $tipo,
        string $destinatarioPerfil,
        string $destinatarioId,
        string $titulo,
        string $mensagem,
        string $referenciaId = ''
    ): array {
        $state = Auth::getState();
        if (!isset($state['notificacoes']) || !is_array($state['notificacoes'])) {
            $state['notificacoes'] = [];
        }

        $destIdNorm = trim($destinatarioId);
        $perfilNorm = strtolower(trim($destinatarioPerfil));
        $tipoNorm   = strtoupper(trim($tipo));
        $chaveUnica = $tipoNorm . ':' . $perfilNorm . ':' . $destIdNorm . ':' . trim($referenciaId);

        // Evita duplicidade para o mesmo evento/destinatário/referência (BE-17)
        foreach ($state['notificacoes'] as $existente) {
            if (($existente['chaveUnica'] ?? '') === $chaveUnica && $referenciaId !== '') {
                return $existente;
            }
        }

        $novoId = 'NOTIF-' . uniqid('', true) . '-' . substr(md5($chaveUnica), 0, 6);
        $notif = [
            'id'                 => $novoId,
            'chaveUnica'         => $chaveUnica,
            'tipo'               => $tipoNorm,
            'destinatarioPerfil' => $perfilNorm,
            'destinatarioId'     => $destIdNorm,
            'titulo'             => $titulo,
            'mensagem'           => $mensagem,
            'referenciaId'       => $referenciaId,
            'lida'               => false,
            'criadoEm'           => date('c'),
        ];

        $state['notificacoes'][] = $notif;
        Auth::saveState($state);
        return $notif;
    }

    public static function listar(?string $perfil = null, ?string $destinatarioId = null, ?string $tipo = null): array {
        $state = Auth::getState();
        $todas = is_array($state['notificacoes'] ?? null) ? $state['notificacoes'] : [];

        $filtradas = [];
        foreach ($todas as $n) {
            if ($perfil !== null && $perfil !== '' && strcasecmp($n['destinatarioPerfil'] ?? '', $perfil) !== 0) {
                continue;
            }
            if ($destinatarioId !== null && $destinatarioId !== '') {
                $dAlvo = Auth::onlyDigits($destinatarioId) ?: trim($destinatarioId);
                $dNotif = Auth::onlyDigits($n['destinatarioId'] ?? '') ?: trim($n['destinatarioId'] ?? '');
                if (strcasecmp($dNotif, $dAlvo) !== 0) {
                    continue;
                }
            }
            if ($tipo !== null && $tipo !== '' && strcasecmp($n['tipo'] ?? '', $tipo) !== 0) {
                continue;
            }
            $filtradas[] = $n;
        }

        return array_values($filtradas);
    }

    /** Notificações do usuário logado, mais recentes primeiro. */
    public static function listarDaSessao(array $sessao, ?string $tipo = null): array {
        $lista = self::listar((string)($sessao['perfil'] ?? ''), (string)($sessao['id'] ?? ''), $tipo);
        usort($lista, fn($a, $b) => strcmp((string)$b['criadoEm'], (string)$a['criadoEm']));
        return $lista;
    }

    /** Marca como lida uma notificação ($id) ou todas (null) do usuário logado; retorna quantas mudaram. */
    public static function marcarLidas(array $sessao, ?string $id = null): int {
        $minhas = [];
        foreach (self::listar((string)($sessao['perfil'] ?? ''), (string)($sessao['id'] ?? '')) as $n) {
            $minhas[$n['id']] = true;
        }
        $state = Auth::getState();
        $alteradas = 0;
        foreach ($state['notificacoes'] as &$n) {
            if (isset($minhas[$n['id']]) && empty($n['lida']) && ($id === null || $n['id'] === $id)) {
                $n['lida'] = true;
                $alteradas++;
            }
        }
        unset($n);
        if ($alteradas > 0) {
            Auth::saveState($state);
        }
        return $alteradas;
    }
}
