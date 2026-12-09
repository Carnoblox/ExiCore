const EXTENSOES_TEXTO = [
    'txt', 'html', 'htm', 'css', 'js', 'mjs', 'ts', 'json',
    'xml', 'svg', 'csv', 'py', 'lua', 'luau', 'c', 'cpp',
    'h', 'java', 'php', 'md', 'sh', 'sql', 'yaml', 'yml', 'ini'
];

function formatarBytes(bytes) {
    if (!bytes) return '0 Bytes';
    const base = 1024;
    const unidades = ['Bytes', 'KB', 'MB', 'GB'];
    const indice = Math.floor(Math.log(bytes) / Math.log(base));
    return `${parseFloat((bytes / Math.pow(base, indice)).toFixed(2))} ${unidades[indice]}`;
}

function detectarTipoRealPorMagicBytes(uint8) {
    if (!uint8 || uint8.length < 2) {
        return { nome: 'Desconhecido', extensoes: [], categoria: 'desconhecido' };
    }

    const hex = Array.from(uint8.slice(0, 64))
        .map(b => b.toString(16).padStart(2, '0').toUpperCase())
        .join(' ');

    if (hex.startsWith('FF D8 FF')) {
        return { nome: 'Imagem JPEG / JPG', extensoes: ['jpg', 'jpeg'], categoria: 'imagem' };
    }
    if (hex.startsWith('89 50 4E 47 0D 0A 1A 0A')) {
        return { nome: 'Imagem PNG', extensoes: ['png'], categoria: 'imagem' };
    }
    if (hex.startsWith('47 49 46 38')) {
        return { nome: 'Imagem GIF', extensoes: ['gif'], categoria: 'imagem' };
    }
    if (hex.startsWith('52 49 46 46')) {
        if (hex.includes('57 45 42 50')) {
            return { nome: 'Imagem WEBP', extensoes: ['webp'], categoria: 'imagem' };
        }
        if (hex.includes('41 56 49 20')) {
            return { nome: 'Vídeo AVI', extensoes: ['avi'], categoria: 'midia' };
        }
        if (hex.includes('57 41 56 45')) {
            return { nome: 'Áudio WAV', extensoes: ['wav'], categoria: 'midia' };
        }
        return { nome: 'Contêiner RIFF', extensoes: ['riff'], categoria: 'binario' };
    }
    if (hex.includes('66 74 79 70')) {
        return { nome: 'Vídeo MP4 / M4V / MOV', extensoes: ['mp4', 'm4v', 'mov'], categoria: 'midia' };
    }
    if (hex.startsWith('1A 45 DF A3')) {
        return { nome: 'Vídeo MKV / WebM', extensoes: ['mkv', 'webm'], categoria: 'midia' };
    }
    if (hex.startsWith('49 44 33') || hex.startsWith('FF FB') || hex.startsWith('FF F3')) {
        return { nome: 'Áudio MP3', extensoes: ['mp3'], categoria: 'midia' };
    }
    if (hex.startsWith('4F 67 67 53')) {
        return { nome: 'Mídia OGG', extensoes: ['ogg', 'ogv', 'oga'], categoria: 'midia' };
    }
    if (hex.startsWith('25 50 44 46')) {
        return { nome: 'Documento PDF', extensoes: ['pdf'], categoria: 'documento' };
    }
    if (hex.startsWith('50 4B 03 04')) {
        return { nome: 'Arquivo Compactado ZIP / Office / APK', extensoes: ['zip', 'docx', 'xlsx', 'pptx', 'jar', 'apk'], categoria: 'arquivo' };
    }
    if (hex.startsWith('52 61 72 21')) {
        return { nome: 'Arquivo Compactado RAR', extensoes: ['rar'], categoria: 'arquivo' };
    }
    if (hex.startsWith('4D 5A')) {
        return { nome: 'Executável Windows (PE / EXE / DLL)', extensoes: ['exe', 'dll'], categoria: 'executavel' };
    }
    if (hex.startsWith('7F 45 4C 46')) {
        return { nome: 'Executável Linux / Android (ELF)', extensoes: ['elf', 'so', 'bin'], categoria: 'executavel' };
    }

    return {
        nome: `Binário / Texto (${hex.slice(0, 14)})`,
        extensoes: [],
        categoria: 'outro'
    };
}

function verificarConteudoTextual(uint8) {
    if (!uint8 || uint8.length === 0) return false;
    const amostra = uint8.slice(0, 2048);
    let bytesLegiveis = 0;

    for (let i = 0; i < amostra.length; i++) {
        const b = amostra[i];
        if ((b >= 32 && b <= 126) || b === 10 || b === 13 || b === 9 || b >= 128) {
            if (b !== 0) bytesLegiveis++;
        }
    }

    return (bytesLegiveis / amostra.length) > 0.90;
}

async function calcularSha256(arrayBuffer) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
    return Array.from(new Uint8Array(hashBuffer))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
}

function extrairChunksTextoPng(uint8) {
    const resultados = [];
    if (uint8.length < 8 || uint8[0] !== 0x89 || uint8[1] !== 0x50) return resultados;

    const decoderLatin = new TextDecoder('latin1');
    const decoderUtf8 = new TextDecoder('utf-8', { fatal: false });
    let pos = 8;

    while (pos + 12 <= uint8.length) {
        const tamanho = (
            ((uint8[pos] << 24) >>> 0) +
            (uint8[pos + 1] << 16) +
            (uint8[pos + 2] << 8) +
            uint8[pos + 3]
        ) >>> 0;

        const tipo = decoderLatin.decode(uint8.subarray(pos + 4, pos + 8));
        const inicioDados = pos + 8;
        const fimDados = inicioDados + tamanho;

        if (fimDados + 4 > uint8.length) break;

        if (tipo === 'tEXt' || tipo === 'iTXt') {
            const bloco = uint8.subarray(inicioDados, fimDados);
            const indiceNulo = bloco.indexOf(0);
            if (indiceNulo > 0) {
                const chave = decoderLatin.decode(bloco.subarray(0, indiceNulo));
                const valor = decoderUtf8.decode(bloco.subarray(indiceNulo + 1)).replace(/\0+/g, ' ').trim();
                resultados.push({ origem: `PNG (${tipo})`, tag: chave, valor });
            }
        } else if (tipo === 'caBX' || tipo === 'c2pa') {
            resultados.push({
                origem: `PNG (${tipo})`,
                tag: 'Manifesto C2PA Embutido',
                valor: `Bloco binário de ${tamanho} bytes`
            });
        }

        if (tipo === 'IEND') break;
        pos = fimDados + 4;
    }

    return resultados;
}

function inspecionarIaEC2pa(uint8, listaTags) {
    const decoder = new TextDecoder('latin1');
    const conteudoLatin = decoder.decode(uint8);
    const minusculo = conteudoLatin.toLowerCase();

    const temC2pa = minusculo.includes('c2pa') || minusculo.includes('jumbf') || minusculo.includes('cabx') || minusculo.includes('contentcredentials');
    const assinaturas = [];

    if (temC2pa) assinaturas.push('Credencial C2PA / JUMBF');
    if (minusculo.includes('midjourney')) assinaturas.push('Midjourney');
    if (minusculo.includes('dall-e') || minusculo.includes('openai')) assinaturas.push('DALL-E / OpenAI');
    if (minusculo.includes('firefly') || minusculo.includes('adobe firefly')) assinaturas.push('Adobe Firefly');
    if (minusculo.includes('stable diffusion') || minusculo.includes('automatic1111')) assinaturas.push('Stable Diffusion');
    if (minusculo.includes('comfyui')) assinaturas.push('ComfyUI');
    if (minusculo.includes('google') && minusculo.includes('imagen')) assinaturas.push('Google Imagen');

    const tagPrompt = listaTags.find(item =>
        ['parameters', 'prompt', 'workflow', 'UserComment', 'ImageDescription'].includes(item.tag) &&
        item.valor &&
        item.valor.length > 8
    );

    return {
        detectado: assinaturas.length > 0 || Boolean(tagPrompt),
        temC2pa,
        assinaturas,
        promptExtraido: tagPrompt ? `${tagPrompt.tag}:\n${tagPrompt.valor}` : ''
    };
}

function sanitizarArquivoBinario(uint8, opcoes = { removerExif: true, removerC2pa: true }) {
    // JPEG: FF D8
    if (uint8.length >= 2 && uint8[0] === 0xFF && uint8[1] === 0xD8) {
        return sanitizarJpegEstrutural(uint8, opcoes);
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (uint8.length >= 8 && uint8[0] === 0x89 && uint8[1] === 0x50 && uint8[2] === 0x4E && uint8[3] === 0x47) {
        return sanitizarPngEstrutural(uint8, opcoes);
    }

    return null;
}

function sanitizarJpegEstrutural(uint8, opcoes) {
    const blocos = [uint8.subarray(0, 2)];
    const decoder = new TextDecoder('latin1');
    let i = 2;
    let removidos = 0;

    while (i + 1 < uint8.length) {
        if (uint8[i] !== 0xFF) {
            blocos.push(uint8.subarray(i));
            break;
        }

        const marcador = uint8[i + 1];

        if (marcador === 0xDA) {
            blocos.push(uint8.subarray(i));
            break;
        }

        if (marcador === 0xD9 || (marcador >= 0xD0 && marcador <= 0xD7)) {
            blocos.push(uint8.subarray(i, i + 2));
            i += 2;
            continue;
        }

        if (i + 3 >= uint8.length) {
            blocos.push(uint8.subarray(i));
            break;
        }

        const tamanhoSegmento = (uint8[i + 2] << 8) + uint8[i + 3];
        const tamanhoTotal = tamanhoSegmento + 2;

        if (tamanhoSegmento < 2 || i + tamanhoTotal > uint8.length) {
            blocos.push(uint8.subarray(i));
            break;
        }

        const payload = uint8.subarray(i + 4, i + tamanhoTotal);
        const textoSegmento = decoder.decode(payload.slice(0, 64)).toLowerCase();

        const ehExifOuXmp = marcador === 0xE1 || marcador === 0xED || marcador === 0xFE;
        const ehC2paJumbf = marcador === 0xEB || textoSegmento.includes('jumb') || textoSegmento.includes('c2pa');

        if ((opcoes.removerExif && ehExifOuXmp) || (opcoes.removerC2pa && ehC2paJumbf)) {
            removidos++;
            i += tamanhoTotal;
            continue;
        }

        blocos.push(uint8.subarray(i, i + tamanhoTotal));
        i += tamanhoTotal;
    }

    const tamanhoFinal = blocos.reduce((soma, b) => soma + b.length, 0);
    const saida = new Uint8Array(tamanhoFinal);
    let offset = 0;

    for (const b of blocos) {
        saida.set(b, offset);
        offset += b.length;
    }

    return { bytes: saida, removidos };
}

function sanitizarPngEstrutural(uint8, opcoes) {
    const blocos = [uint8.subarray(0, 8)];
    const decoder = new TextDecoder('latin1');
    let pos = 8;
    let removidos = 0;

    while (pos + 12 <= uint8.length) {
        const tamanho = (
            ((uint8[pos] << 24) >>> 0) +
            (uint8[pos + 1] << 16) +
            (uint8[pos + 2] << 8) +
            uint8[pos + 3]
        ) >>> 0;

        const tipo = decoder.decode(uint8.subarray(pos + 4, pos + 8));
        const tamanhoTotalChunk = 12 + tamanho;

        if (pos + tamanhoTotalChunk > uint8.length) {
            blocos.push(uint8.subarray(pos));
            break;
        }

        const ehChunkMetadado = ['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME'].includes(tipo);
        const ehChunkC2pa = ['caBX', 'c2pa', 'jumb'].includes(tipo);

        if ((opcoes.removerExif && ehChunkMetadado) || (opcoes.removerC2pa && ehChunkC2pa)) {
            removidos++;
            pos += tamanhoTotalChunk;
            continue;
        }

        blocos.push(uint8.subarray(pos, pos + tamanhoTotalChunk));
        pos += tamanhoTotalChunk;

        if (tipo === 'IEND') break;
    }

    const tamanhoFinal = blocos.reduce((soma, b) => soma + b.length, 0);
    const saida = new Uint8Array(tamanhoFinal);
    let offset = 0;

    for (const b of blocos) {
        saida.set(b, offset);
        offset += b.length;
    }

    return { bytes: saida, removidos };
}

function gerarHexDump(uint8, limiteBytes) {
    const maximo = limiteBytes === -1 ? uint8.length : Math.min(uint8.length, limiteBytes);
    const linhas = [];

    for (let i = 0; i < maximo; i += 16) {
        const endereco = i.toString(16).padStart(8, '0').toUpperCase();
        const colunasHex = [];
        const colunasAscii = [];

        for (let j = 0; j < 16; j++) {
            if (i + j < maximo) {
                const byte = uint8[i + j];
                colunasHex.push(byte.toString(16).padStart(2, '0').toUpperCase());
                colunasAscii.push(byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : '.');
            } else {
                colunasHex.push('  ');
            }
        }

        linhas.push(`${endereco}  ${colunasHex.join(' ')}  |${colunasAscii.join('')}|`);
    }

    if (uint8.length > maximo) {
        linhas.push(`\n--- Exibindo ${formatarBytes(maximo)} de ${formatarBytes(uint8.length)} ---`);
    }

    return linhas.join('\n');
}
