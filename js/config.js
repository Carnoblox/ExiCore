const CHAVE_CONFIG_PERICIA = 'pericia_forense_config_v1';
const CHAVE_HISTORICO_PERICIA = 'pericia_forense_historico_v1';

const CONFIG_PADRAO = {
  tema: 'bancada-escura',
  limiteBytesPadrao: 4096,
  registrarHistorico: true
};

function obterConfiguracoes() {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE_CONFIG_PERICIA));
    return { ...CONFIG_PADRAO, ...(salvo || {}) };
  } catch {
    return { ...CONFIG_PADRAO };
  }
}

function salvarConfiguracoes(parcial) {
  const atual = obterConfiguracoes();
  const atualizado = { ...atual, ...parcial };
  localStorage.setItem(CHAVE_CONFIG_PERICIA, JSON.stringify(atualizado));
  aplicarTemaDocumento(atualizado.tema);
  return atualizado;
}

function aplicarTemaDocumento(tema) {
  document.documentElement.setAttribute('data-tema', tema || CONFIG_PADRAO.tema);
}

function registrarAmostraHistorico(resumo) {
  const cfg = obterConfiguracoes();
  if (!cfg.registrarHistorico) return;

  const lista = obterHistoricoAssinaturas();
  const semDuplicata = lista.filter(item => item.sha256 !== resumo.sha256);

  semDuplicata.unshift({
    nome: resumo.nome,
    formatoReal: resumo.formatoReal,
    tamanhoFormatado: resumo.tamanhoFormatado,
    sha256: resumo.sha256,
    dataInspecao: new Date().toLocaleString('pt-BR')
  });

  localStorage.setItem(CHAVE_HISTORICO_PERICIA, JSON.stringify(semDuplicata.slice(0, 20)));
}

function obterHistoricoAssinaturas() {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_HISTORICO_PERICIA)) || [];
  } catch {
    return [];
  }
}

function limparHistoricoAssinaturas() {
  localStorage.removeItem(CHAVE_HISTORICO_PERICIA);
}

aplicarTemaDocumento(obterConfiguracoes().tema);
