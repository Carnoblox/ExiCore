/* ==========================================================================
   ExiCore · js/config.js
   Gestão de temas/paletas, preferências e histórico de assinaturas.
   Tudo em localStorage: nada sai do dispositivo.
   ========================================================================== */

const CHAVE_CONFIG_PERICIA = 'pericia_forense_config_v1';
const CHAVE_HISTORICO_PERICIA = 'pericia_forense_historico_v1';

const CONFIG_PADRAO = {
  tema: 'bancada-escura',
  limiteBytesPadrao: 4096,
  registrarHistorico: true
};

const TEMAS_VALIDOS = ['bancada-escura', 'papel-arquivo', 'fosforo-ambar', 'cobalto-tatico'];

function obterConfiguracoes() {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE_CONFIG_PERICIA));
    const config = { ...CONFIG_PADRAO, ...(salvo || {}) };

    if (!TEMAS_VALIDOS.includes(config.tema)) {
      config.tema = CONFIG_PADRAO.tema;
    }

    const limite = Number(config.limiteBytesPadrao);
    config.limiteBytesPadrao = Number.isFinite(limite) && limite > 0
      ? Math.round(limite)
      : CONFIG_PADRAO.limiteBytesPadrao;

    config.registrarHistorico = config.registrarHistorico !== false;

    return config;
  } catch (erro) {
    return { ...CONFIG_PADRAO };
  }
}

function salvarConfiguracoes(parcial) {
  const atual = obterConfiguracoes();
  const atualizado = { ...atual, ...(parcial || {}) };

  try {
    localStorage.setItem(CHAVE_CONFIG_PERICIA, JSON.stringify(atualizado));
  } catch (erro) {
    /* modo privado do navegador pode bloquear o localStorage */
  }

  aplicarTemaDocumento(atualizado.tema);
  return atualizado;
}

function aplicarTemaDocumento(tema) {
  const escolhido = TEMAS_VALIDOS.includes(tema) ? tema : CONFIG_PADRAO.tema;
  document.documentElement.setAttribute('data-tema', escolhido);

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    const cores = {
      'bancada-escura': '#0f1115',
      'papel-arquivo': '#f4f1ea',
      'fosforo-ambar': '#0a0908',
      'cobalto-tatico': '#0b1320'
    };
    meta.setAttribute('content', cores[escolhido] || '#0f1115');
  }
}

/* --------------------------------------------------------------------------
   Histórico de assinaturas (nome, formato, tamanho e hash)
   -------------------------------------------------------------------------- */

function registrarAmostraHistorico(resumo) {
  const config = obterConfiguracoes();
  if (!config.registrarHistorico) return;
  if (!resumo || !resumo.sha256) return;

  const lista = obterHistoricoAssinaturas();

  /* O mesmo arquivo analisado de novo não duplica a linha */
  const semDuplicata = lista.filter(function (item) {
    return item.sha256 !== resumo.sha256;
  });

  semDuplicata.unshift({
    nome: resumo.nome || 'arquivo',
    formatoReal: resumo.formatoReal || 'Desconhecido',
    tamanhoFormatado: resumo.tamanhoFormatado || '',
    sha256: resumo.sha256,
    dataInspecao: new Date().toLocaleString('pt-BR')
  });

  try {
    localStorage.setItem(CHAVE_HISTORICO_PERICIA, JSON.stringify(semDuplicata.slice(0, 20)));
  } catch (erro) {
    /* sem espaço ou modo privado: o histórico é só conveniência */
  }
}

function obterHistoricoAssinaturas() {
  try {
    const lista = JSON.parse(localStorage.getItem(CHAVE_HISTORICO_PERICIA));
    return Array.isArray(lista) ? lista : [];
  } catch (erro) {
    return [];
  }
}

function limparHistoricoAssinaturas() {
  try {
    localStorage.removeItem(CHAVE_HISTORICO_PERICIA);
  } catch (erro) {
    /* ignora */
  }
}

/* Aplica o tema salvo antes da primeira pintura da página */
aplicarTemaDocumento(obterConfiguracoes().tema);
