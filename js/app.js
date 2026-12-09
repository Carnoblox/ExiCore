let amostraAtual = null;

document.addEventListener('DOMContentLoaded', async () => {
    configurarEventosGlobais();
    const pagina = document.body.getAttribute('data-pagina');

    if (pagina === 'configuracoes') {
        iniciarTelaConfiguracoes();
    }

    const salva = await carregarAmostraSessao();
    if (salva) {
        amostraAtual = salva;
        atualizarTopoAmostra(salva);
        renderizarTelaAtual(pagina, salva);
    } else {
        exibirEstadoVazioPagina(pagina);
    }
});

function configurarEventosGlobais() {
    const inputArquivo = document.getElementById('seletorArquivoGlobal');
    if (inputArquivo) {
        inputArquivo.addEventListener('change', async (evento) => {
            const arquivo = evento.target.files[0];
            if (!arquivo) return;
            await processarNovoArquivo(arquivo);
            inputArquivo.value = '';
        });
    }

    const btnLimpar = document.getElementById('btnLimparSessao');
    if (btnLimpar) {
        btnLimpar.addEventListener('click', async () => {
            await removerAmostraSessao();
            amostraAtual = null;
            const banner = document.getElementById('bannerArquivoAtivo');
            if (banner) banner.hidden = true;
            btnLimpar.hidden = true;
            exibirEstadoVazioPagina(document.body.getAttribute('data-pagina'));
            exibirToast('Amostra encerrada da bancada.');
        });
    }
}

async function processarNovoArquivo(arquivo) {
    const buffer = await arquivo.arrayBuffer();
    const uint8 = new Uint8Array(buffer);
    const extensao = arquivo.name.includes('.') ? arquivo.name.split('.').pop().toLowerCase() : '';
    const tipoReal = detectarTipoRealPorMagicBytes(uint8);
    const ehTexto = EXTENSOES_TEXTO.includes(extensao) || verificarConteudoTextual(uint8);
    const sha256 = await calcularSha256(buffer);

    const listaTags = [];
    const dispositivo = {
        fabricante: 'Não identificado',
        modelo: 'Não identificado',
        software: 'Não identificado',
        dataOriginal: 'Não encontrada',
        resolucao: 'Não informada',
        gps: null
    };

    try {
        if (typeof ExifReader !== 'undefined') {
            const tags = ExifReader.load(buffer);
            for (const nomeTag in tags) {
                const bruto = tags[nomeTag].description !== undefined ? tags[nomeTag].description : tags[nomeTag].value;
                const valor = Array.isArray(bruto) ? bruto.join(', ') : String(bruto ?? '');
                listaTags.push({ origem: 'EXIF / XMP', tag: nomeTag, valor });

                if (nomeTag === 'Make') dispositivo.fabricante = valor;
                if (nomeTag === 'Model') dispositivo.modelo = valor;
                if (nomeTag === 'Software') dispositivo.software = valor;
                if (nomeTag === 'DateTimeOriginal' || nomeTag === 'DateTime') dispositivo.dataOriginal = valor;
                if (nomeTag === 'Image Width' && tags['Image Height']) {
                    dispositivo.resolucao = `${tags['Image Width'].value} × ${tags['Image Height'].value} px`;
                }
            }

            if (tags.GPSLatitude && tags.GPSLongitude) {
                const coords = extrairCoordenadasGps(tags);
                if (coords) dispositivo.gps = coords;
            }
        }
    } catch {
        // Segue sem EXIF estruturado
    }

    const chunksPng = extrairChunksTextoPng(uint8);
    listaTags.push(...chunksPng);

    const auditoriaIa = inspecionarIaEC2pa(uint8, listaTags);

    let integro = 'indefinido';
    if (tipoReal.extensoes.includes(extensao) || (ehTexto && EXTENSOES_TEXTO.includes(extensao))) {
        integro = 'valido';
    } else if (tipoReal.extensoes.length > 0) {
        integro = 'divergente';
    }

    const registro = {
        nome: arquivo.name,
        tamanho: arquivo.size,
        tamanhoFormatado: formatarBytes(arquivo.size),
        ultimaModificacao: new Date(arquivo.lastModified).toLocaleString('pt-BR'),
        extensao,
        tipoMime: arquivo.type || 'application/octet-stream',
        tipoReal,
        ehTexto,
        integro,
        sha256,
        dispositivo,
        listaTags,
        auditoriaIa,
        buffer
    };

    amostraAtual = registro;
    await salvarAmostraSessao(registro);

    registrarAmostraHistorico({
        nome: registro.nome,
        formatoReal: registro.tipoReal.nome,
        tamanhoFormatado: registro.tamanhoFormatado,
        sha256: registro.sha256
    });

    atualizarTopoAmostra(registro);
    renderizarTelaAtual(document.body.getAttribute('data-pagina'), registro);
    exibirToast(`Amostra "${registro.nome}" carregada.`);
}

function extrairCoordenadasGps(tags) {
    const lat = Number(tags.GPSLatitude.description);
    const lon = Number(tags.GPSLongitude.description);
    if (Number.isNaN(lat) || Number.isNaN(lon)) return null;

    const latRef = String(tags.GPSLatitudeRef?.description || '').toUpperCase();
    const lonRef = String(tags.GPSLongitudeRef?.description || '').toUpperCase();

    const latFinal = latRef.startsWith('S') ? -Math.abs(lat) : lat;
    const lonFinal = lonRef.startsWith('W') ? -Math.abs(lon) : lon;

    return { lat: latFinal, lon: lonFinal };
}

function atualizarTopoAmostra(registro) {
    const banner = document.getElementById('bannerArquivoAtivo');
    const btnLimpar = document.getElementById('btnLimparSessao');
    if (btnLimpar) btnLimpar.hidden = false;
    if (!banner) return;

    banner.hidden = false;
    document.getElementById('topoNomeArquivo').textContent = registro.nome;
    document.getElementById('topoResumoArquivo').textContent = `${registro.tamanhoFormatado} • ${registro.tipoReal.nome}`;

    const badge = document.getElementById('topoBadgeIntegridade');
    badge.className = 'badge';
    if (registro.integro === 'valido') {
        badge.classList.add('badge-ok');
        badge.textContent = 'Extensão compatível';
    } else if (registro.integro === 'divergente') {
        badge.classList.add('badge-perigo');
        badge.textContent = 'Extensão divergente';
    } else {
        badge.classList.add('badge-alerta');
        badge.textContent = 'Formato genérico';
    }
}

function exibirEstadoVazioPagina(pagina) {
    const vazio = document.getElementById('estadoVazioPrincipal');
    if (vazio) vazio.hidden = false;

    const paineis = ['painelVisaoGeral', 'painelMetadados', 'painelIaC2pa', 'painelTerminal'];
    paineis.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.hidden = true;
    });
}

function renderizarTelaAtual(pagina, registro) {
    const vazio = document.getElementById('estadoVazioPrincipal');
    if (vazio) vazio.hidden = true;

    if (pagina === 'visao-geral') renderizarVisaoGeral(registro);
    if (pagina === 'metadados') renderizarMetadados(registro);
    if (pagina === 'ia-c2pa') renderizarIaC2pa(registro);
    if (pagina === 'terminal') renderizarTerminal(registro);
}

function renderizarVisaoGeral(registro) {
    const painel = document.getElementById('painelVisaoGeral');
    if (!painel) return;
    painel.hidden = false;

    document.getElementById('dadoNome').textContent = registro.nome;
    document.getElementById('dadoTamanho').textContent = `${registro.tamanhoFormatado} (${registro.tamanho.toLocaleString('pt-BR')} bytes)`;
    document.getElementById('dadoModificacao').textContent = registro.ultimaModificacao;
    document.getElementById('dadoExtensao').textContent = registro.extensao ? `.${registro.extensao}` : 'Sem extensão';
    document.getElementById('dadoFormatoReal').textContent = registro.tipoReal.nome;
    document.getElementById('caixaHashSha256').textContent = registro.sha256;

    const status = document.getElementById('statusAssinatura');
    status.className = 'badge';
    if (registro.integro === 'valido') {
        status.classList.add('badge-ok');
        status.textContent = 'Assinatura íntegra';
    } else if (registro.integro === 'divergente') {
        status.classList.add('badge-perigo');
        status.textContent = 'Divergência de extensão';
    } else {
        status.classList.add('badge-alerta');
        status.textContent = 'Sem assinatura padrão';
    }

    document.getElementById('dadoFabricante').textContent = registro.dispositivo.fabricante;
    document.getElementById('dadoModelo').textContent = registro.dispositivo.modelo;
    document.getElementById('dadoSoftware').textContent = registro.dispositivo.software;
    document.getElementById('dadoDataOriginal').textContent = registro.dispositivo.dataOriginal;
    document.getElementById('dadoResolucao').textContent = registro.dispositivo.resolucao;

    const linkMapa = document.getElementById('linkMapaGps');
    if (registro.dispositivo.gps) {
        const { lat, lon } = registro.dispositivo.gps;
        document.getElementById('dadoGps').textContent = `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
        linkMapa.href = `https://www.google.com/maps?q=${lat},${lon}`;
        linkMapa.hidden = false;
    } else {
        document.getElementById('dadoGps').textContent = 'Sem registro geográfico';
        linkMapa.hidden = true;
    }

    document.getElementById('btnCopiarHash').onclick = async () => {
        await navigator.clipboard.writeText(registro.sha256);
        exibirToast('Hash SHA-256 copiado.');
    };
}

function renderizarMetadados(registro) {
    const painel = document.getElementById('painelMetadados');
    if (!painel) return;
    painel.hidden = false;

    const corpo = document.getElementById('corpoTabelaMetadados');
    const contador = document.getElementById('contadorTags');
    const filtro = document.getElementById('filtroMetadados');

    const desenharLinhas = (termo = '') => {
        const busca = termo.trim().toLowerCase();
        const filtradas = registro.listaTags.filter(item =>
            !busca || item.tag.toLowerCase().includes(busca) || item.valor.toLowerCase().includes(busca)
        );

        contador.textContent = `${filtradas.length} de ${registro.listaTags.length} registros exibidos`;
        corpo.innerHTML = '';

        if (filtradas.length === 0) {
            corpo.innerHTML = '<tr><td colspan="3" class="texto-suave">Nenhuma tag corresponde ao filtro ou o arquivo não possui metadados embutidos.</td></tr>';
            return;
        }

        for (const item of filtradas) {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><span class="badge">${escaparHtml(item.origem)}</span></td>
                <td><strong>${escaparHtml(item.tag)}</strong></td>
                <td>${escaparHtml(item.valor)}</td>
            `;
            corpo.appendChild(tr);
        }
    };

    desenharLinhas();
    filtro.oninput = () => desenharLinhas(filtro.value);

    document.getElementById('btnExportarJsonTags').onclick = () => {
        const json = JSON.stringify({
            arquivo: registro.nome,
            sha256: registro.sha256,
            formatoReal: registro.tipoReal.nome,
            metadados: registro.listaTags
        }, null, 2);

        baixarBlobArquivo(new TextEncoder().encode(json), `metadados_${registro.nome}.json`, 'application/json');
    };
}

function renderizarIaC2pa(registro) {
    const painel = document.getElementById('painelIaC2pa');
    if (!painel) return;
    painel.hidden = false;

    const { auditoriaIa } = registro;
    const badge = document.getElementById('badgeVereditoIa');
    badge.className = 'badge';

    if (auditoriaIa.detectado) {
        badge.classList.add('badge-ia');
        badge.textContent = 'Vestígios de IA / C2PA';
    } else {
        badge.classList.add('badge-ok');
        badge.textContent = 'Sem assinaturas de IA';
    }

    document.getElementById('statusManifestoC2pa').textContent = auditoriaIa.temC2pa
        ? 'Detectado (Blocos JUMBF / C2PA presentes no fluxo)'
        : 'Nenhum manifesto C2PA encontrado';

    document.getElementById('detalhesAssinaturasIa').textContent = auditoriaIa.assinaturas.length > 0
        ? auditoriaIa.assinaturas.join(', ')
        : 'Nenhuma assinatura de gerador conhecido localizada';

    const suportado = registro.tipoReal.nome.includes('JPEG') || registro.tipoReal.nome.includes('PNG');
    document.getElementById('detalhesBlocosBinarios').textContent = suportado
        ? `Estrutura ${registro.tipoReal.nome} compatível com remoção cirúrgica de segmentos.`
        : 'Limpeza estrutural nativa suportada para JPEG e PNG.';

    const blocoPrompt = document.getElementById('blocoPromptExtraido');
    if (auditoriaIa.promptExtraido) {
        blocoPrompt.hidden = false;
        document.getElementById('textoPromptDetectado').textContent = auditoriaIa.promptExtraido;
    } else {
        blocoPrompt.hidden = true;
    }

    const executarLimpeza = (opcoes, prefixo) => {
        const uint8 = new Uint8Array(registro.buffer);
        const resultado = sanitizarArquivoBinario(uint8, opcoes);

        if (!resultado) {
            exibirToast('Formato não suportado para sanitização estrutural (use JPEG ou PNG).');
            return;
        }

        baixarBlobArquivo(resultado.bytes, `${prefixo}_${registro.nome}`, registro.tipoMime);
        exibirToast(`Concluído: ${resultado.removidos} segmento(s) removido(s).`);
    };

    document.getElementById('btnSanitizarExif').onclick = () =>
        executarLimpeza({ removerExif: true, removerC2pa: false }, 'sem_exif');

    document.getElementById('btnSanitizarC2pa').onclick = () =>
        executarLimpeza({ removerExif: false, removerC2pa: true }, 'sem_c2pa');

    document.getElementById('btnSanitizarTudo').onclick = () =>
        executarLimpeza({ removerExif: true, removerC2pa: true }, 'limpo');
}

function renderizarTerminal(registro) {
    const painel = document.getElementById('painelTerminal');
    if (!painel) return;
    painel.hidden = false;

    const cfg = obterConfiguracoes();
    const seletorModo = document.getElementById('seletorModoTerminal');
    const seletorLimite = document.getElementById('seletorLimiteBytes');
    const visor = document.getElementById('visorTerminalHex');
    const infoBytes = document.getElementById('infoIntervaloBytes');

    seletorLimite.value = String(cfg.limiteBytesPadrao);

    const atualizarVisor = () => {
        const uint8 = new Uint8Array(registro.buffer);
        const limite = parseInt(seletorLimite.value, 10);
        const exibidos = limite === -1 ? uint8.length : Math.min(uint8.length, limite);

        infoBytes.textContent = `Lendo ${formatarBytes(exibidos)} de ${registro.tamanhoFormatado}`;

        if (seletorModo.value === 'hex') {
            visor.value = gerarHexDump(uint8, limite);
        } else {
            const decoder = new TextDecoder('utf-8', { fatal: false });
            visor.value = decoder.decode(uint8.slice(0, exibidos));
        }
    };

    atualizarVisor();
    seletorModo.onchange = atualizarVisor;
    seletorLimite.onchange = atualizarVisor;

    const blocoEditor = document.getElementById('blocoEditorTexto');
    if (registro.ehTexto) {
        blocoEditor.hidden = false;
        const editor = document.getElementById('editorCodigoFonte');
        editor.value = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(registro.buffer));

        document.getElementById('btnBaixarCodigoEditado').onclick = () => {
            const formato = document.getElementById('seletorFormatoExportacao').value;
            const extFinal = formato === 'original' ? (registro.extensao || 'txt') : formato;
            const nomeBase = registro.nome.includes('.')
                ? registro.nome.substring(0, registro.nome.lastIndexOf('.'))
                : registro.nome;

            const bytes = new TextEncoder().encode(editor.value);
            baixarBlobArquivo(bytes, `editado_${nomeBase}.${extFinal}`, 'text/plain;charset=utf-8');
            exibirToast(`Arquivo editado salvo como .${extFinal}`);
        };
    } else {
        blocoEditor.hidden = true;
    }
}

function iniciarTelaConfiguracoes() {
    const cfg = obterConfiguracoes();

    const botoesPaleta = document.querySelectorAll('[data-tema-opcao]');
    const marcarPaletaAtiva = (temaSelecionado) => {
        botoesPaleta.forEach(btn => {
            btn.classList.toggle('selecionada', btn.getAttribute('data-tema-opcao') === temaSelecionado);
        });
    };

    marcarPaletaAtiva(cfg.tema);

    botoesPaleta.forEach(btn => {
        btn.addEventListener('click', () => {
            const novoTema = btn.getAttribute('data-tema-opcao');
            salvarConfiguracoes({ tema: novoTema });
            marcarPaletaAtiva(novoTema);
            exibirToast('Paleta de cores aplicada.');
        });
    });

    const selectLimite = document.getElementById('cfgLimiteBytesPadrao');
    selectLimite.value = String(cfg.limiteBytesPadrao);
    selectLimite.addEventListener('change', () => {
        salvarConfiguracoes({ limiteBytesPadrao: parseInt(selectLimite.value, 10) });
        exibirToast('Limite padrão do terminal atualizado.');
    });

    const checkHistorico = document.getElementById('cfgRegistrarHistorico');
    checkHistorico.checked = Boolean(cfg.registrarHistorico);
    checkHistorico.addEventListener('change', () => {
        salvarConfiguracoes({ registrarHistorico: checkHistorico.checked });
        exibirToast('Preferência de histórico salva.');
    });

    renderizarListaHistorico();

    document.getElementById('btnLimparHistorico').addEventListener('click', () => {
        limparHistoricoAssinaturas();
        renderizarListaHistorico();
        exibirToast('Histórico local apagado.');
    });
}

function renderizarListaHistorico() {
    const conteiner = document.getElementById('listaHistoricoAssinaturas');
    if (!conteiner) return;

    const historico = obterHistoricoAssinaturas();
    if (historico.length === 0) {
        conteiner.innerHTML = '<p class="texto-suave">Nenhuma assinatura registrada ainda. As próximas análises aparecerão aqui.</p>';
        return;
    }

    conteiner.innerHTML = historico.map(item => `
        <div class="item-historico">
            <strong>${escaparHtml(item.nome)}</strong>
            <span class="texto-suave">${escaparHtml(item.formatoReal)} • ${escaparHtml(item.tamanhoFormatado)} • ${escaparHtml(item.dataInspecao)}</span>
            <code>SHA-256: ${escaparHtml(item.sha256)}</code>
        </div>
    `).join('');
}

function baixarBlobArquivo(bytes, nomeArquivo, tipoMime) {
    const blob = new Blob([bytes], { type: tipoMime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = nomeArquivo;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escaparHtml(texto) {
    return String(texto)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

let temporizadorToast = null;
function exibirToast(mensagem) {
    const toast = document.getElementById('toastFeedback');
    if (!toast) return;
    toast.textContent = mensagem;
    toast.classList.add('visivel');
    clearTimeout(temporizadorToast);
    temporizadorToast = setTimeout(() => {
        toast.classList.remove('visivel');
    }, 2600);
}
