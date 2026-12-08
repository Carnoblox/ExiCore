/* ==========================================================================
   ExiCore · js/app.js
   Controlador de telas: upload global, renderização por página,
   terminal hex, editor de código e preferências.
   ========================================================================== */

/* Estado da sessão */
let amostraAtiva = null; /* { arquivo, buffer } */
let relatorioAtual = null;
let filtroMetadadosAtual = '';

/* ==========================================================================
   1. Utilidades
   ========================================================================== */

function obterElemento(id) {
  return document.getElementById(id);
}

function exibirToast(mensagem, tipo) {
  const alvo = obterElemento('toastFeedback');
  if (!alvo) return;

  alvo.textContent = mensagem;
  alvo.style.borderColor = tipo === 'perigo'
    ? 'var(--cor-perigo)'
    : tipo === 'alerta'
      ? 'var(--cor-alerta)'
      : 'var(--cor-destaque)';

  alvo.classList.add('visivel');

  clearTimeout(exibirToast._temporizador);
  exibirToast._temporizador = setTimeout(function () {
    alvo.classList.remove('visivel');
  }, 2600);
}

function aplicarBadge(elemento, nivel, texto) {
  if (!elemento) return;

  elemento.className = 'badge' +
    (nivel === 'ok' ? ' badge-ok' : nivel === 'alerta' ? ' badge-alerta' : nivel === 'perigo' ? ' badge-perigo' : nivel === 'ia' ? ' badge-ia' : '');

  elemento.textContent = texto;
}

function baixarBytes(bytes, nomeArquivo, tipoMime) {
  const blob = new Blob([bytes], { type: tipoMime || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(function () {
    URL.revokeObjectURL(url);
  }, 4000);
}

function copiarTexto(texto) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(texto).then(function () {
      exibirToast('Copiado para a área de transferência');
    }).catch(function () {
      copiarTextoReserva(texto);
    });
    return;
  }

  copiarTextoReserva(texto);
}

function copiarTextoReserva(texto) {
  const area = document.createElement('textarea');
  area.value = texto;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();

  try {
    document.execCommand('copy');
    exibirToast('Copiado para a área de transferência');
  } catch (erro) {
    exibirToast('Não foi possível copiar', 'perigo');
  }

  document.body.removeChild(area);
}

function baseDoNome(nome) {
  return String(nome || 'arquivo').replace(/\.[^.]+$/, '');
}

function escaparHtml(valor) {
  return String(valor === null || valor === undefined ? '' : valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/* ==========================================================================
   2. Upload global
   ========================================================================== */

function ligarSeletorArquivo() {
  const seletor = obterElemento('seletorArquivoGlobal');

  if (seletor) {
    seletor.addEventListener('change', function () {
      if (seletor.files && seletor.files[0]) {
        carregarArquivoDoDispositivo(seletor.files[0]);
      }
      seletor.value = '';
    });
  }

  const encerrar = obterElemento('btnLimparSessao');

  if (encerrar) {
    encerrar.addEventListener('click', async function () {
      await removerAmostraSessao();
      amostraAtiva = null;
      relatorioAtual = null;
      filtroMetadadosAtual = '';
      atualizarBanner();
      mostrarEstadoVazio();
      exibirToast('Amostra encerrada da bancada');
    });
  }
}

function carregarArquivoDoDispositivo(arquivo) {
  const leitor = new FileReader();

  leitor.onload = async function () {
    amostraAtiva = { arquivo: arquivo, buffer: leitor.result };

    await salvarAmostraSessao({
      nome: arquivo.name,
      tamanho: arquivo.size,
      tipo: arquivo.type,
      modificacao: arquivo.lastModified,
      buffer: leitor.result
    });

    await processarAmostra();
  };

  leitor.onerror = function () {
    exibirToast('Falha ao ler o arquivo', 'perigo');
  };

  leitor.readAsArrayBuffer(arquivo);
}

async function restaurarSessao() {
  const registro = await carregarAmostraSessao();

  if (!registro || !registro.buffer) {
    mostrarEstadoVazio();
    return;
  }

  amostraAtiva = {
    arquivo: {
      name: registro.nome,
      size: registro.tamanho,
      type: registro.tipo,
      lastModified: registro.modificacao
    },
    buffer: registro.buffer
  };

  await processarAmostra();
}

/* ==========================================================================
   3. Análise e despacho por página
   ========================================================================== */

async function processarAmostra() {
  if (!amostraAtiva) {
    mostrarEstadoVazio();
    return;
  }

  atualizarBanner();

  try {
    relatorioAtual = await analisarAmostra(amostraAtiva.arquivo, amostraAtiva.buffer);
  } catch (erro) {
    exibirToast('Falha na análise: ' + (erro && erro.message ? erro.message : 'erro desconhecido'), 'perigo');
    return;
  }

  registrarAmostraHistorico({
    nome: relatorioAtual.arquivo.nome,
    formatoReal: relatorioAtual.formatoReal.nome,
    tamanhoFormatado: relatorioAtual.arquivo.tamanhoFormatado,
    sha256: relatorioAtual.sha256
  });

  atualizarBanner();
  renderizarPaginaAtual();
}

function renderizarPaginaAtual() {
  const pagina = document.body.getAttribute('data-pagina');

  if (pagina === 'visao-geral') renderizarVisaoGeral();
  else if (pagina === 'metadados') renderizarMetadados();
  else if (pagina === 'ia-c2pa') renderizarIaC2pa();
  else if (pagina === 'terminal') renderizarTerminal();
  else if (pagina === 'configuracoes') renderizarConfiguracoes();
}

function atualizarBanner() {
  const banner = obterElemento('bannerArquivoAtivo');
  const encerrar = obterElemento('btnLimparSessao');

  if (!banner) return;

  if (!amostraAtiva || !relatorioAtual) {
    banner.hidden = true;
    if (encerrar) encerrar.hidden = true;
    return;
  }

  banner.hidden = false;
  if (encerrar) encerrar.hidden = false;

  const nome = obterElemento('topoNomeArquivo');
  const resumo = obterElemento('topoResumoArquivo');
  const badge = obterElemento('topoBadgeIntegridade');

  if (nome) nome.textContent = relatorioAtual.arquivo.nome;

  if (resumo) {
    resumo.textContent = relatorioAtual.formatoReal.nome + ' · ' +
      relatorioAtual.arquivo.tamanhoFormatado + ' · ' +
      relatorioAtual.tags.length + ' campos';
  }

  aplicarBadge(badge, relatorioAtual.integridade.nivel, relatorioAtual.integridade.texto);
}

function mostrarEstadoVazio() {
  const vazio = obterElemento('estadoVazioPrincipal');
  const paineis = ['painelVisaoGeral', 'painelMetadados', 'painelIaC2pa', 'painelTerminal'];

  if (vazio) vazio.hidden = false;

  paineis.forEach(function (id) {
    const painel = obterElemento(id);
    if (painel) painel.hidden = true;
  });
}

function mostrarPainel(id) {
  const vazio = obterElemento('estadoVazioPrincipal');
  const painel = obterElemento(id);

  if (vazio) vazio.hidden = true;
  if (painel) painel.hidden = false;
}

/* ==========================================================================
   4. Tela 01 · Visão geral
   ========================================================================== */

function renderizarVisaoGeral() {
  if (!relatorioAtual) {
    mostrarEstadoVazio();
    return;
  }

  mostrarPainel('painelVisaoGeral');

  const arq = relatorioAtual.arquivo;
  const formato = relatorioAtual.formatoReal;

  definirTexto('dadoNome', arq.nome);
  definirTexto('dadoTamanho', arq.tamanhoFormatado + ' (' + arq.tamanho + ' bytes)');
  definirTexto('dadoModificacao', arq.modificacao || 'não informado');
  definirTexto('dadoExtensao', '.' + arq.extensao);
  definirTexto('dadoFormatoReal', formato.nome);

  const status = obterElemento('statusAssinatura');
  aplicarBadge(status, relatorioAtual.integridade.nivel, relatorioAtual.integridade.texto);

  const caixaHash = obterElemento('caixaHashSha256');
  if (caixaHash) caixaHash.textContent = relatorioAtual.sha256;

  const botaoHash = obterElemento('btnCopiarHash');
  if (botaoHash && !botaoHash.dataset.ligado) {
    botaoHash.dataset.ligado = '1';
    botaoHash.addEventListener('click', function () {
      if (relatorioAtual) copiarTexto(relatorioAtual.sha256);
    });
  }

  const disp = relatorioAtual.dispositivo || {};
  definirTexto('dadoFabricante', disp.fabricante || 'Não identificado');
  definirTexto('dadoModelo', disp.modelo || 'Não identificado');
  definirTexto('dadoSoftware', disp.software || 'Não identificado');
  definirTexto('dadoDataOriginal', disp.dataOriginal || 'Não encontrada');
  definirTexto('dadoResolucao', relatorioAtual.resolucao || 'Não informada');

  const dadoGps = obterElemento('dadoGps');
  const linkMapa = obterElemento('linkMapaGps');

  if (relatorioAtual.gps) {
    const gps = relatorioAtual.gps;
    const coordenadas = gps.latitude.toFixed(6) + ', ' + gps.longitude.toFixed(6) +
      (gps.altitude !== null ? ' · ' + gps.altitude.toFixed(1) + ' m' : '');

    if (dadoGps) {
      dadoGps.textContent = coordenadas;
      dadoGps.style.color = 'var(--cor-alerta)';
    }

    if (linkMapa) {
      linkMapa.hidden = false;
      linkMapa.href = 'https://www.google.com/maps?q=' + gps.latitude + ',' + gps.longitude;
    }
  } else {
    if (dadoGps) {
      dadoGps.textContent = 'Sem registro geográfico';
      dadoGps.style.color = '';
    }
    if (linkMapa) linkMapa.hidden = true;
  }
}

function definirTexto(id, valor) {
  const elemento = obterElemento(id);
  if (elemento) elemento.textContent = valor;
}

/* ==========================================================================
   5. Tela 02 · Metadados
   ========================================================================== */

function renderizarMetadados() {
  if (!relatorioAtual) {
    mostrarEstadoVazio();
    return;
  }

  mostrarPainel('painelMetadados');

  const corpo = obterElemento('corpoTabelaMetadados');
  const contador = obterElemento('contadorTags');
  const filtro = obterElemento('filtroMetadados');

  if (filtro && !filtro.dataset.ligado) {
    filtro.dataset.ligado = '1';
    filtro.addEventListener('input', function () {
      filtroMetadadosAtual = filtro.value;
      desenharTabelaMetadados();
    });
  }

  const botaoExportar = obterElemento('btnExportarJsonTags');

  if (botaoExportar && !botaoExportar.dataset.ligado) {
    botaoExportar.dataset.ligado = '1';
    botaoExportar.addEventListener('click', function () {
      if (!relatorioAtual) return;

      const dados = {
        arquivo: relatorioAtual.arquivo,
        formatoReal: relatorioAtual.formatoReal,
        sha256: relatorioAtual.sha256,
        resolucao: relatorioAtual.resolucao,
        gps: relatorioAtual.gps,
        dispositivo: relatorioAtual.dispositivo,
        ia: {
          temC2pa: relatorioAtual.ia.temC2pa,
          assinaturas: relatorioAtual.ia.assinaturas,
          rotulos: relatorioAtual.ia.rotulos,
          veredito: relatorioAtual.ia.veredito
        },
        tags: relatorioAtual.tags
      };

      baixarBytes(
        new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' }),
        baseDoNome(relatorioAtual.arquivo.nome) + '.exicore.json',
        'application/json'
      );

      exibirToast('JSON exportado');
    });
  }

  desenharTabelaMetadados();

  function desenharTabelaMetadados() {
    if (!corpo) return;

    const consulta = filtroMetadadosAtual.trim().toLowerCase();

    const linhas = relatorioAtual.tags.filter(function (item) {
      if (!consulta) return true;
      return String(item.origem).toLowerCase().indexOf(consulta) !== -1 ||
        String(item.tag).toLowerCase().indexOf(consulta) !== -1 ||
        String(item.valor).toLowerCase().indexOf(consulta) !== -1;
    });

    if (contador) {
      contador.textContent = linhas.length + ' de ' + relatorioAtual.tags.length + ' registros extraídos';
    }

    if (!linhas.length) {
      corpo.innerHTML = '<tr><td colspan="3" style="color:var(--cor-texto-suave)">Nenhum registro corresponde ao filtro.</td></tr>';
      return;
    }

    corpo.innerHTML = linhas.map(function (item) {
      return '<tr>' +
        '<td style="color:var(--cor-texto-suave);white-space:nowrap">' + escaparHtml(item.origem) + '</td>' +
        '<td><code>' + escaparHtml(item.tag) + '</code></td>' +
        '<td>' + escaparHtml(item.valor) + '</td>' +
        '</tr>';
    }).join('');
  }
}

/* ==========================================================================
   6. Tela 03 · IA, C2PA e sanitização
   ========================================================================== */

function renderizarIaC2pa() {
  if (!relatorioAtual) {
    mostrarEstadoVazio();
    return;
  }

  mostrarPainel('painelIaC2pa');

  const ia = relatorioAtual.ia;
  const badge = obterElemento('badgeVereditoIa');

  if (badge) {
    const rotulos = {
      sintetico: ['ia', 'Sintético declarado'],
      c2pa: ['alerta', 'Proveniência assinada'],
      neutro: ['', 'Sem marca explícita']
    };
    const escolhido = rotulos[ia.veredito] || rotulos.neutro;
    aplicarBadge(badge, escolhido[0], escolhido[1]);
    badge.title = ia.textoVeredito;
  }

  const statusManifesto = obterElemento('statusManifestoC2pa');

  if (statusManifesto) {
    if (ia.temC2pa) {
      statusManifesto.textContent = 'Presente' +
        (ia.manifestoBytes ? ' · ' + formatarBytes(ia.manifestoBytes) : '') +
        (ia.rotulos.length ? ' · ' + ia.rotulos.length + ' rótulos' : '');
    } else {
      statusManifesto.textContent = 'Ausente';
    }
  }

  const assinaturas = obterElemento('detalhesAssinaturasIa');

  if (assinaturas) {
    assinaturas.textContent = ia.assinaturas.length
      ? ia.assinaturas.join(', ')
      : 'Nenhuma identificada';
  }

  const blocos = obterElemento('detalhesBlocosBinarios');

  if (blocos) {
    const partes = [];

    if (relatorioAtual.estruturaPng) {
      partes.push('PNG: ' + relatorioAtual.estruturaPng.chunks.length + ' chunks');

      const metadados = relatorioAtual.estruturaPng.chunks.filter(function (chunk) {
        return chunk.metadado;
      });

      if (metadados.length) {
        partes.push('metadados: ' + metadados.map(function (chunk) {
          return chunk.tipo;
        }).join(', '));
      }
    }

    if (relatorioAtual.segmentosJpeg) {
      partes.push('JPEG: ' + relatorioAtual.segmentosJpeg.segmentos.length + ' segmentos');
    }

    blocos.textContent = partes.length ? partes.join(' · ') : 'Formato sem estrutura catalogada';
  }

  const blocoPrompt = obterElemento('blocoPromptExtraido');
  const textoPrompt = obterElemento('textoPromptDetectado');

  if (blocoPrompt && textoPrompt) {
    if (ia.prompts.length) {
      blocoPrompt.hidden = false;
      textoPrompt.textContent = ia.prompts.join('\n\n');
    } else {
      blocoPrompt.hidden = true;
      textoPrompt.textContent = '';
    }
  }

  ligarBotoesSanitizacao();
}

function ligarBotoesSanitizacao() {
  const botoes = [
    { id: 'btnSanitizarExif', opcoes: { removerExif: true, removerC2pa: false }, rotulo: 'EXIF, XMP e prompts' },
    { id: 'btnSanitizarC2pa', opcoes: { removerExif: false, removerC2pa: true }, rotulo: 'blocos C2PA' },
    { id: 'btnSanitizarTudo', opcoes: { removerExif: true, removerC2pa: true }, rotulo: 'metadados e C2PA' }
  ];

  botoes.forEach(function (config) {
    const botao = obterElemento(config.id);
    if (!botao || botao.dataset.ligado) return;

    botao.dataset.ligado = '1';

    botao.addEventListener('click', function () {
      if (!relatorioAtual) return;

      const resultado = sanearArquivo(relatorioAtual.bytes, relatorioAtual.formatoReal.nome, config.opcoes);

      if (!resultado.ok) {
        exibirToast(resultado.motivo, 'alerta');
        return;
      }

      if (!resultado.removidos.length) {
        exibirToast('Nada para remover: o arquivo já está limpo');
        return;
      }

      const extensao = relatorioAtual.formatoReal.nome === 'Imagem PNG' ? '.png' : '.jpg';
      const nomeSaida = baseDoNome(relatorioAtual.arquivo.nome) + '-limpo' + extensao;

      baixarBytes(resultado.bytes, nomeSaida, relatorioAtual.formatoReal.nome === 'Imagem PNG' ? 'image/png' : 'image/jpeg');

      exibirToast('Removidos ' + resultado.removidos.length + ' blocos (' + formatarBytes(resultado.economizado) + '): ' + config.rotulo);
    });
  });
}

/* ==========================================================================
   7. Tela 04 · Terminal e editor
   ========================================================================== */

function montarDumpHex(uint8, limite) {
  const total = Math.min(uint8.length, limite);
  const linhas = [];

  for (let offset = 0; offset < total; offset += 16) {
    const colunas = [];
    let ascii = '';

    for (let i = 0; i < 16; i++) {
      const indice = offset + i;

      if (indice < total) {
        const valor = uint8[indice];
        colunas.push(byteHex(valor));
        ascii += valor >= 32 && valor < 127 ? String.fromCharCode(valor) : '.';
      } else {
        colunas.push('  ');
        ascii += ' ';
      }
    }

    const hex = colunas.slice(0, 8).join(' ') + '  ' + colunas.slice(8).join(' ');
    linhas.push(offset.toString(16).toUpperCase().padStart(8, '0') + '  ' + hex + '  |' + ascii + '|');
  }

  return linhas.join('\n');
}

function renderizarTerminal() {
  if (!relatorioAtual) {
    mostrarEstadoVazio();
    return;
  }

  mostrarPainel('painelTerminal');

  const visor = obterElemento('visorTerminalHex');
  const info = obterElemento('infoIntervaloBytes');
  const modo = obterElemento('seletorModoTerminal');
  const limite = obterElemento('seletorLimiteBytes');
  const config = obterConfiguracoes();

  if (limite && !limite.dataset.ligado) {
    limite.dataset.ligado = '1';
    limite.value = String(config.limiteBytesPadrao);
  }

  function desenhar() {
    if (!visor || !relatorioAtual) return;

    const uint8 = relatorioAtual.bytes;
    const escolha = Number(limite ? limite.value : config.limiteBytesPadrao);
    const teto = escolha === -1 ? 4 * 1024 * 1024 : escolha;
    const total = Math.min(uint8.length, teto);

    if (modo && modo.value === 'raw') {
      const texto = new TextDecoder('utf-8', { fatal: false }).decode(uint8.subarray(0, total));
      visor.value = texto;

      if (info) {
        info.textContent = 'texto UTF-8 · ' + formatarBytes(total) + ' de ' + formatarBytes(uint8.length);
      }
      return;
    }

    visor.value = montarDumpHex(uint8, total);

    if (info) {
      info.textContent = 'bytes 0–' + total + ' de ' + uint8.length +
        (escolha === -1 ? ' (completo)' : ' (' + formatarBytes(escolha) + ')');
    }
  }

  if (modo && !modo.dataset.ligado) {
    modo.dataset.ligado = '1';
    modo.addEventListener('change', desenhar);
  }

  if (limite && !limite.dataset.limiteLigado) {
    limite.dataset.limiteLigado = '1';
    limite.addEventListener('change', desenhar);
  }

  desenhar();

  /* Editor de texto e código */
  const blocoEditor = obterElemento('blocoEditorTexto');
  const editor = obterElemento('editorCodigoFonte');
  const seletorFormato = obterElemento('seletorFormatoExportacao');
  const botaoBaixar = obterElemento('btnBaixarCodigoEditado');

  if (blocoEditor && editor) {
    const ehTexto = relatorioAtual.ehTexto || EXTENSOES_TEXTO.indexOf(relatorioAtual.arquivo.extensao) !== -1;

    blocoEditor.hidden = !ehTexto;

    if (ehTexto && editor.dataset.arquivo !== relatorioAtual.arquivo.nome) {
      editor.dataset.arquivo = relatorioAtual.arquivo.nome;
      editor.value = relatorioAtual.texto;
    }
  }

  if (botaoBaixar && !botaoBaixar.dataset.ligado) {
    botaoBaixar.dataset.ligado = '1';

    botaoBaixar.addEventListener('click', function () {
      if (!relatorioAtual || !editor) return;

      const formato = seletorFormato ? seletorFormato.value : 'original';
      const extensao = formato === 'original'
        ? (relatorioAtual.arquivo.extensao || 'txt')
        : formato;

      const bytes = new TextEncoder().encode(editor.value);
      const nome = baseDoNome(relatorioAtual.arquivo.nome) + '-editado.' + extensao;

      baixarBytes(bytes, nome, formato === 'bin' ? 'application/octet-stream' : 'text/plain');
      exibirToast('Arquivo editado baixado: ' + nome);
    });
  }
}

/* ==========================================================================
   8. Tela 05 · Configurações
   ========================================================================== */

function renderizarConfiguracoes() {
  const config = obterConfiguracoes();

  const grade = obterElemento('gradePaletas');

  if (grade) {
    Array.prototype.forEach.call(grade.querySelectorAll('[data-tema-opcao]'), function (botao) {
      const tema = botao.getAttribute('data-tema-opcao');
      const selecionado = tema === config.tema;

      botao.classList.toggle('selecionada', selecionado);
      botao.setAttribute('aria-pressed', String(selecionado));

      if (!botao.dataset.ligado) {
        botao.dataset.ligado = '1';
        botao.addEventListener('click', function () {
          salvarConfiguracoes({ tema: tema });
          renderizarConfiguracoes();
          exibirToast('Paleta aplicada');
        });
      }
    });
  }

  const limite = obterElemento('cfgLimiteBytesPadrao');

  if (limite) {
    limite.value = String(config.limiteBytesPadrao);

    if (!limite.dataset.ligado) {
      limite.dataset.ligado = '1';
      limite.addEventListener('change', function () {
        salvarConfiguracoes({ limiteBytesPadrao: Number(limite.value) });
        exibirToast('Limite padrão: ' + formatarBytes(Number(limite.value)));
      });
    }
  }

  const historico = obterElemento('cfgRegistrarHistorico');

  if (historico) {
    historico.checked = config.registrarHistorico;

    if (!historico.dataset.ligado) {
      historico.dataset.ligado = '1';
      historico.addEventListener('change', function () {
        salvarConfiguracoes({ registrarHistorico: historico.checked });
        exibirToast(historico.checked ? 'Histórico ativado' : 'Histórico desativado');
      });
    }
  }

  const lista = obterElemento('listaHistoricoAssinaturas');

  if (lista) {
    const registros = obterHistoricoAssinaturas();

    if (!registros.length) {
      lista.innerHTML = '<p class="texto-suave">Nenhuma amostra registrada neste navegador.</p>';
    } else {
      lista.innerHTML = registros.map(function (item) {
        return '<div class="item-historico">' +
          '<strong>' + escaparHtml(item.nome) + '</strong>' +
          '<span class="texto-suave">' + escaparHtml(item.formatoReal) + ' · ' + escaparHtml(item.tamanhoFormatado) + ' · ' + escaparHtml(item.dataInspecao) + '</span>' +
          '<code>' + escaparHtml(item.sha256) + '</code>' +
          '</div>';
      }).join('');
    }
  }

  const botaoLimpar = obterElemento('btnLimparHistorico');

  if (botaoLimpar && !botaoLimpar.dataset.ligado) {
    botaoLimpar.dataset.ligado = '1';
    botaoLimpar.addEventListener('click', function () {
      limparHistoricoAssinaturas();
      renderizarConfiguracoes();
      exibirToast('Histórico de assinaturas apagado');
    });
  }
}

/* ==========================================================================
   9. Boot
   ========================================================================== */

document.addEventListener('DOMContentLoaded', function () {
  ligarSeletorArquivo();

  if (document.body.getAttribute('data-pagina') === 'configuracoes') {
    renderizarConfiguracoes();
  }

  restaurarSessao();
});
