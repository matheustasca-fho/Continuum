<?php
/**
 * Job diário de expiração de reservas vencidas (BE-10 / AN-05)
 * Pode ser executado via CLI: php src/scripts/expirar_reservas.php
 */

require_once __DIR__ . '/../models/Lotes.php';

// Mesma trava das requisições HTTP (public/index.php) para não sobrescrever o estado JSON
$lock = fopen(sys_get_temp_dir() . '/continuum_request.lock', 'c');
if ($lock) {
    flock($lock, LOCK_EX);
}

$resultado = Lotes::executarJobExpiracaoReservas();
if (PHP_SAPI === 'cli') {
    echo json_encode($resultado, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . PHP_EOL;
}
