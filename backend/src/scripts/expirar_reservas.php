<?php

require_once __DIR__ . '/../models/Lotes.php';

$lock = fopen(sys_get_temp_dir() . '/continuum_request.lock', 'c');
if ($lock) {
    flock($lock, LOCK_EX);
}

$resultado = Lotes::executarJobExpiracaoReservas();
if (PHP_SAPI === 'cli') {
    echo json_encode($resultado, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . PHP_EOL;
}
