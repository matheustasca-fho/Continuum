-- ============================================================
-- CONTINUUM — Migração: estado de domínio sai do JSON local e vai para colunas do Oracle
-- Usada por Auth::getState()/saveState() (models/Auth.php). Somente ADD COLUMN e a tabela NOTIFICACAO.
-- Reaproveita o que já existia: HORARIO_FUNCIONAMENTO (horários), RASTREAMENTO (timeline do projeto),
-- DOACAO.ID_LOTE (doações do lote) e DESCONTO (cupom do ciclo de 5 doações).
-- ============================================================

-- Lote: dono, código, briefing, cartilha, reserva, logística e cancelamento
ALTER TABLE LOTES ADD (
    CNPJ_EMPRESA            VARCHAR2(14),
    CD_CODIGO               VARCHAR2(30),
    NM_TITULO               VARCHAR2(150),
    DS_STATUS               VARCHAR2(40),
    QT_PECAS                NUMBER,
    DS_IDEIA_MARCA          VARCHAR2(500),
    DS_EXPECTATIVA          VARCHAR2(500),
    DS_LIBERDADE_CRIATIVA   VARCHAR2(500),
    QT_PRAZO_PRODUCAO_DIAS  NUMBER,
    VR_CARTILHA             VARCHAR2(10),
    DS_CARTILHA             VARCHAR2(2000),
    DT_CARTILHA             VARCHAR2(40),
    DT_CRIACAO              VARCHAR2(40),
    CPF_CNPJ_CONFECCIONISTA VARCHAR2(18),
    TP_LOGISTICA            VARCHAR2(20),
    DT_RESERVA              VARCHAR2(40),
    DT_LIMITE_RETIRADA      VARCHAR2(40),
    SN_ENTREGA_REGISTRADA   NUMBER(1),
    DT_RETIRADA             VARCHAR2(40),
    CD_RASTREIO             VARCHAR2(50),
    DT_ENVIO                VARCHAR2(40),
    DT_RECEBIMENTO          VARCHAR2(40),
    DT_PRAZO_PRODUCAO       VARCHAR2(40),
    DS_MOTIVO_CANCELAMENTO  VARCHAR2(200),
    DT_CANCELAMENTO         VARCHAR2(40)
);

-- Projeto: vínculo com o lote, status, prazos e dados da peça entregue
ALTER TABLE PROJETOS ADD (
    CD_LOTE          NUMBER,
    DS_STATUS        VARCHAR2(40),
    DT_PRAZO_BASE    VARCHAR2(40),
    DT_LIMITE        VARCHAR2(40),
    QT_PECAS         NUMBER,
    DS_MATERIAIS     VARCHAR2(500),
    DS_FOTOS         CLOB,
    DS_MOTIVO_AJUSTE VARCHAR2(500),
    DT_FINALIZACAO   VARCHAR2(40)
);

ALTER TABLE CONFECCIONISTA ADD (
    TELEFONE          VARCHAR2(20),
    NM_PROFISSIONAL   VARCHAR2(150),
    DS_ESPECIALIDADES VARCHAR2(500),
    SN_USO_IMAGEM     NUMBER(1),
    NR_NOTA           NUMBER(3,1),
    SN_RESTRICAO      NUMBER(1),
    QT_CAPACIDADE     NUMBER,
    DS_FOTO           CLOB
);

ALTER TABLE EMPRESA ADD (
    RAZAO_SOCIAL        VARCHAR2(150),
    DS_HORARIO_RETIRADA VARCHAR2(100),
    DS_FRETE            VARCHAR2(200),
    VR_CARTILHA         VARCHAR2(10),
    DS_CARTILHA         VARCHAR2(2000),
    DT_CARTILHA         VARCHAR2(40),
    DS_BANDEIRA_CARTAO  VARCHAR2(30),
    NR_FINAL_CARTAO     VARCHAR2(4)
);

ALTER TABLE DOADOR ADD (
    DS_FREQUENCIA       VARCHAR2(20),
    NR_VOLUME_MENSAL_KG NUMBER(10,2),
    DS_TIPOS_RESIDUO    VARCHAR2(500),
    DS_FOTO             CLOB
);

-- Situação da doação na contagem de ciclos de cupom
ALTER TABLE DOACAO ADD (ST_CONTAGEM VARCHAR2(20));

-- Cupom do ciclo de 5 doações: código, doador (com ou sem conta), ciclo e uso. UNIQUE impede cupom duplicado.
ALTER TABLE DESCONTO ADD (
    CD_CUPOM      VARCHAR2(30),
    CPF_DOADOR    VARCHAR2(11),
    CHAVE_CICLO   VARCHAR2(300),
    DT_CRIACAO    VARCHAR2(40),
    DT_UTILIZACAO VARCHAR2(40),
    CONSTRAINT UK_DESCONTO_CICLO UNIQUE (CHAVE_CICLO),
    CONSTRAINT UK_DESCONTO_CUPOM UNIQUE (CD_CUPOM)
);

-- Notificações (antes em notificacoes)
CREATE TABLE NOTIFICACAO (
    ID_NOTIFICACAO      VARCHAR2(80)   NOT NULL,
    CHAVE_UNICA         VARCHAR2(300),
    TP_NOTIFICACAO      VARCHAR2(40),
    PERFIL_DESTINATARIO VARCHAR2(20),
    ID_DESTINATARIO     VARCHAR2(20),
    DS_TITULO           VARCHAR2(200),
    DS_MENSAGEM         VARCHAR2(1000),
    ID_REFERENCIA       VARCHAR2(80),
    SN_LIDA             NUMBER(1) DEFAULT 0 NOT NULL,
    DT_CRIACAO          VARCHAR2(40),
    CONSTRAINT PK_NOTIFICACAO PRIMARY KEY (ID_NOTIFICACAO)
);
