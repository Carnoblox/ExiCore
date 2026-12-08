/* ==========================================================================
   ExiCore · js/forense.js
   Motor binário da bancada: magic bytes, SHA-256, EXIF, chunks PNG,
   segmentos JPEG, C2PA/JUMBF real e limpeza binária.
   Nenhum byte é enviado para servidor: tudo roda no navegador.
   ========================================================================== */

const EXTENSOES_TEXTO = [
  'txt', 'html', 'htm', 'css', 'js', 'mjs', 'ts', 'tsx', 'jsx', 'json', 'xml', 'svg',
  'csv', 'py', 'lua', 'luau', 'c', 'h', 'cpp', 'hpp', 'java', 'kt', 'php', 'md',
  'sh', 'bash', 'sql', 'yaml', 'yml', 'ini', 'toml', 'gitignore', 'env', 'log', 'srt'
];

/* ==========================================================================
   1. Utilidades de bytes
   ========================================================================== */

function formatarBytes(bytes) {
  const total = Number(bytes) || 0;
  if (total < 1024) return total + ' Bytes';

  const base = 1024;
  const unidades = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const indice = Math.min(unidades.length - 1, Math.floor(Math.log(total) / Math.log(base)));
  const valor = total / Math.pow(base, indice);

  return parseFloat(valor.toFixed(2)) + ' ' + unidades[indice];
}

function paraUint8(entrada) {
  if (entrada instanceof Uint8Array) return entrada;
  if (entrada instanceof ArrayBuffer) return new Uint8Array(entrada);
  if (ArrayBuffer.isView(entrada)) {
    return new Uint8Array(entrada.buffer, entrada.byteOffset, entrada.byteLength);
  }
  throw new TypeError('Buffer inválido');
}

function hexDe(uint8, inicio, tamanho) {
  const partes = [];
  const fim = Math.min(uint8.length, inicio + tamanho);

  for (let i = inicio; i < fim; i++) {
    partes.push(uint8[i].toString(16).padStart(2, '0').toUpperCase());
  }

  return partes.join(' ');
}

function byteHex(valor) {
  return (valor & 0xff).toString(16).padStart(2, '0').toUpperCase();
}

function lerAscii(uint8, inicio, tamanho) {
  let texto = '';
  const fim = Math.min(uint8.length, inicio + tamanho);

  for (let i = inicio; i < fim; i++) {
    texto += String.fromCharCode(uint8[i]);
  }

  return texto;
}

function lerTextoTerminado(uint8, tamanho) {
  let texto = '';
  const fim = Math.min(uint8.length, tamanho);

  for (let i = 0; i < fim; i++) {
    if (uint8[i] === 0) break;
    texto += String.fromCharCode(uint8[i]);
  }

  return texto.replace(/\s+$/, '');
}

function u16be(uint8, pos) {
  return (uint8[pos] << 8) | uint8[pos + 1];
}

function u16le(uint8, pos) {
  return uint8[pos] | (uint8[pos + 1] << 8);
}

function u32be(uint8, pos) {
  return (((uint8[pos] << 24) >>> 0) + (uint8[pos + 1] << 16) + (uint8[pos + 2] << 8) + uint8[pos + 3]) >>> 0;
}

function u32le(uint8, pos) {
  return (((uint8[pos + 3] << 24) >>> 0) + (uint8[pos + 2] << 16) + (uint8[pos + 1] << 8) + uint8[pos]) >>> 0;
}

function s32be(uint8, pos) {
  const valor = u32be(uint8, pos);
  return valor > 0x7fffffff ? valor - 0x100000000 : valor;
}

function s32le(uint8, pos) {
  const valor = u32le(uint8, pos);
  return valor > 0x7fffffff ? valor - 0x100000000 : valor;
}

function juntarBytes(partes) {
  let total = 0;

  partes.forEach(function (parte) {
    total += parte.length;
  });

  const saida = new Uint8Array(total);
  let posicao = 0;

  partes.forEach(function (parte) {
    saida.set(parte, posicao);
    posicao += parte.length;
  });

  return saida;
}

function razaoImprimivel(uint8) {
  const amostra = Math.min(uint8.length, 4096);
  if (!amostra) return 0;

  let legiveis = 0;

  for (let i = 0; i < amostra; i++) {
    const b = uint8[i];
    if ((b >= 0x20 && b < 0x7f) || b === 0x09 || b === 0x0a || b === 0x0d) legiveis++;
  }

  return legiveis / amostra;
}

/* --------------------------------------------------------------------------
   CRC32, usado para conferir a integridade dos chunks do PNG
   -------------------------------------------------------------------------- */

const TABELA_CRC32 = (function () {
  const tabela = new Uint32Array(256);

  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tabela[n] = c >>> 0;
  }

  return tabela;
})();

function calcularCrc32(uint8, inicio, tamanho) {
  let crc = 0xffffffff;
  const fim = Math.min(uint8.length, inicio + tamanho);

  for (let i = inicio; i < fim; i++) {
    crc = TABELA_CRC32[(crc ^ uint8[i]) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

/* ==========================================================================
   2. Magic bytes
   ========================================================================== */

function compararAssinatura(uint8, assinatura, deslocamento) {
  const inicio = deslocamento || 0;
  if (uint8.length < inicio + assinatura.length) return false;

  for (let i = 0; i < assinatura.length; i++) {
    if (assinatura[i] === null) continue;
    if (uint8[inicio + i] !== assinatura[i]) return false;
  }

  return true;
}

function assinaturaDe(texto) {
  const bytes = [];

  for (let i = 0; i < texto.length; i++) {
    bytes.push(texto[i] === '?' ? null : texto.charCodeAt(i));
  }

  return bytes;
}

const ASSINATURAS_CONHECIDAS = [
  { nome: 'Imagem PNG', extensoes: ['png'], categoria: 'imagem', bytes: assinaturaDe('\x89PNG\r\n\x1a\n') },
  { nome: 'Imagem JPEG / JPG', extensoes: ['jpg', 'jpeg'], categoria: 'imagem', bytes: assinaturaDe('\xFF\xD8\xFF') },
  { nome: 'Imagem GIF', extensoes: ['gif'], categoria: 'imagem', bytes: assinaturaDe('GIF8') },
  { nome: 'Imagem WEBP', extensoes: ['webp'], categoria: 'imagem', bytes: assinaturaDe('RIFF????WEBP') },
  { nome: 'Áudio WAV', extensoes: ['wav'], categoria: 'midia', bytes: assinaturaDe('RIFF????WAVE') },
  { nome: 'Vídeo AVI', extensoes: ['avi'], categoria: 'midia', bytes: assinaturaDe('RIFF????AVI ') },
  { nome: 'Documento PDF', extensoes: ['pdf'], categoria: 'documento', bytes: assinaturaDe('%PDF-') },
  { nome: 'Arquivo Compactado ZIP / Office / APK', extensoes: ['zip', 'docx', 'xlsx', 'pptx', 'jar', 'apk'], categoria: 'arquivo', bytes: assinaturaDe('PK\x03\x04') },
  { nome: 'Arquivo Compactado RAR', extensoes: ['rar'], categoria: 'arquivo', bytes: assinaturaDe('Rar!\x1a\x07') },
  { nome: 'Arquivo Compactado 7-Zip', extensoes: ['7z'], categoria: 'arquivo', bytes: assinaturaDe('7z\xbc\xaf\x27\x1c') },
  { nome: 'Arquivo Compactado GZIP', extensoes: ['gz', 'tgz'], categoria: 'arquivo', bytes: assinaturaDe('\x1f\x8b\x08') },
  { nome: 'Arquivo TAR', extensoes: ['tar'], categoria: 'arquivo', bytes: assinaturaDe('ustar'), deslocamento: 257 },
  { nome: 'Áudio MP3', extensoes: ['mp3'], categoria: 'midia', bytes: assinaturaDe('ID3') },
  { nome: 'Áudio MP3', extensoes: ['mp3'], categoria: 'midia', bytes: assinaturaDe('\xFF\xFB') },
  { nome: 'Áudio MP3', extensoes: ['mp3'], categoria: 'midia', bytes: assinaturaDe('\xFF\xF3') },
  { nome: 'Mídia OGG', extensoes: ['ogg', 'ogv', 'oga'], categoria: 'midia', bytes: assinaturaDe('OggS') },
  { nome: 'Áudio FLAC', extensoes: ['flac'], categoria: 'midia', bytes: assinaturaDe('fLaC') },
  { nome: 'Vídeo MKV / WebM', extensoes: ['mkv', 'webm'], categoria: 'midia', bytes: assinaturaDe('\x1a\x45\xdf\xa3') },
  { nome: 'Imagem BMP', extensoes: ['bmp'], categoria: 'imagem', bytes: assinaturaDe('BM') },
  { nome: 'Imagem TIFF', extensoes: ['tif', 'tiff'], categoria: 'imagem', bytes: assinaturaDe('II*\x00') },
  { nome: 'Imagem TIFF', extensoes: ['tif', 'tiff'], categoria: 'imagem', bytes: assinaturaDe('MM\x00*') },
  { nome: 'Ícone ICO', extensoes: ['ico'], categoria: 'imagem', bytes: assinaturaDe('\x00\x00\x01\x00') },
  { nome: 'Imagem PSD (Photoshop)', extensoes: ['psd'], categoria: 'imagem', bytes: assinaturaDe('8BPS') },
  { nome: 'Banco de dados SQLite', extensoes: ['sqlite', 'db'], categoria: 'arquivo', bytes: assinaturaDe('SQLite format 3\x00') },
  { nome: 'Executável Linux / Android (ELF)', extensoes: ['elf', 'so', 'bin'], categoria: 'executavel', bytes: assinaturaDe('\x7fELF') },
  { nome: 'Executável Windows (PE / EXE / DLL)', extensoes: ['exe', 'dll'], categoria: 'executavel', bytes: assinaturaDe('MZ') },
  { nome: 'Fonte WOFF', extensoes: ['woff'], categoria: 'fonte', bytes: assinaturaDe('wOFF') },
  { nome: 'Fonte WOFF2', extensoes: ['woff2'], categoria: 'fonte', bytes: assinaturaDe('wOF2') },
  { nome: 'Fonte OpenType', extensoes: ['otf'], categoria: 'fonte', bytes: assinaturaDe('OTTO') },
  { nome: 'Fonte TrueType', extensoes: ['ttf'], categoria: 'fonte', bytes: assinaturaDe('\x00\x01\x00\x00') }
];

const MARCAS_FTYP = {
  heic: { nome: 'Imagem HEIC (iPhone)', extensoes: ['heic'], categoria: 'imagem' },
  heix: { nome: 'Imagem HEIC (iPhone)', extensoes: ['heic'], categoria: 'imagem' },
  hevc: { nome: 'Imagem HEIC (sequência)', extensoes: ['heic'], categoria: 'imagem' },
  mif1: { nome: 'Imagem HEIF', extensoes: ['heif'], categoria: 'imagem' },
  msf1: { nome: 'Imagem HEIF (sequência)', extensoes: ['heif'], categoria: 'imagem' },
  avif: { nome: 'Imagem AVIF', extensoes: ['avif'], categoria: 'imagem' },
  qt: { nome: 'Vídeo QuickTime MOV', extensoes: ['mov'], categoria: 'midia' },
  isom: { nome: 'Vídeo MP4 / M4V / MOV', extensoes: ['mp4', 'm4v', 'mov'], categoria: 'midia' },
  iso2: { nome: 'Vídeo MP4 / M4V / MOV', extensoes: ['mp4', 'm4v', 'mov'], categoria: 'midia' },
  mp41: { nome: 'Vídeo MP4 / M4V / MOV', extensoes: ['mp4', 'm4v', 'mov'], categoria: 'midia' },
  mp42: { nome: 'Vídeo MP4 / M4V / MOV', extensoes: ['mp4', 'm4v', 'mov'], categoria: 'midia' },
  avc1: { nome: 'Vídeo MP4 (H.264)', extensoes: ['mp4'], categoria: 'midia' },
  M4A: { nome: 'Áudio M4A', extensoes: ['m4a'], categoria: 'midia' },
  '3gp4': { nome: 'Vídeo 3GP', extensoes: ['3gp'], categoria: 'midia' }
};

function detectarTipoRealPorMagicBytes(uint8) {
  if (!uint8 || uint8.length < 2) {
    return { nome: 'Desconhecido', extensoes: [], categoria: 'desconhecido' };
  }

  const hex = hexDe(uint8, 0, 64);

  /* Contêiner ISO BMFF: o tipo verdadeiro está na marca depois de "ftyp" */
  if (uint8.length >= 12 && lerAscii(uint8, 4, 4) === 'ftyp') {
    const marca = lerAscii(uint8, 8, 4);
    const conhecida = MARCAS_FTYP[marca] || MARCAS_FTYP[marca.toLowerCase()];

    if (conhecida) {
      return { ...conhecida, detalhe: 'Marca ftyp: ' + marca };
    }

    return {
      nome: 'Contêiner ISO BMFF (' + marca + ')',
      extensoes: ['mp4'],
      categoria: 'midia',
      detalhe: 'Marca ftyp: ' + marca
    };
  }

  for (let i = 0; i < ASSINATURAS_CONHECIDAS.length; i++) {
    const assinatura = ASSINATURAS_CONHECIDAS[i];
    if (compararAssinatura(uint8, assinatura.bytes, assinatura.deslocamento)) {
      return {
        nome: assinatura.nome,
        extensoes: assinatura.extensoes,
        categoria: assinatura.categoria,
        detalhe: hexDe(uint8, assinatura.deslocamento || 0, 8)
      };
    }
  }

  /* Sem assinatura binária: decide entre texto, JSON, SVG e HTML */
  const proporcao = razaoImprimivel(uint8);

  if (proporcao > 0.9) {
    const cabecalho = lerAscii(uint8, 0, Math.min(uint8.length, 512)).trim().toLowerCase();

    if (cabecalho.indexOf('<svg') !== -1) {
      return { nome: 'Imagem SVG (texto)', extensoes: ['svg'], categoria: 'imagem', detalhe: 'XML com elemento svg' };
    }
    if (cabecalho.indexOf('<!doctype html') === 0 || cabecalho.indexOf('<html') === 0) {
      return { nome: 'Página HTML', extensoes: ['html', 'htm'], categoria: 'texto', detalhe: 'Documento HTML' };
    }
    if (cabecalho.charAt(0) === '{' || cabecalho.charAt(0) === '[') {
      return { nome: 'Documento JSON', extensoes: ['json'], categoria: 'texto', detalhe: 'Objeto ou lista JSON' };
    }
    if (cabecalho.indexOf('<?xml') === 0) {
      return { nome: 'Documento XML', extensoes: ['xml'], categoria: 'texto', detalhe: 'Declaração XML' };
    }

    return { nome: 'Texto puro / código-fonte', extensoes: [], categoria: 'texto', detalhe: Math.round(proporcao * 100) + '% imprimível' };
  }

  return {
    nome: 'Binário (' + hex.slice(0, 14) + ')',
    extensoes: [],
    categoria: 'outro',
    detalhe: 'Assinatura não catalogada'
  };
}

function verificarConteudoTextual(uint8) {
  if (!uint8 || uint8.length === 0) return false;

  const amostra = uint8.subarray(0, Math.min(uint8.length, 2048));
  let legiveis = 0;

  for (let i = 0; i < amostra.length; i++) {
    const b = amostra[i];
    if ((b >= 32 && b <= 126) || b === 10 || b === 13 || b === 9 || b >= 128) {
      if (b !== 0) legiveis++;
    }
  }

  return legiveis / amostra.length > 0.9;
}

/* ==========================================================================
   3. SHA-256
   Web Crypto quando existe; reserva em JS puro para abrir por file://
   ========================================================================== */

const CONSTANTES_SHA256 = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

function girarDireita(valor, bits) {
  return (valor >>> bits) | (valor << (32 - bits));
}

function calcularSha256Puro(uint8) {
  const estado = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const tamanho = uint8.length;
  const blocos = Math.floor((tamanho + 8) / 64) + 1;
  const comPadding = new Uint8Array(blocos * 64);

  comPadding.set(uint8);
  comPadding[tamanho] = 0x80;

  const visao = new DataView(comPadding.buffer);
  visao.setUint32(comPadding.length - 8, Math.floor(tamanho / 0x20000000));
  visao.setUint32(comPadding.length - 4, (tamanho << 3) >>> 0);

  const palavras = new Uint32Array(64);

  for (let offset = 0; offset < comPadding.length; offset += 64) {
    for (let i = 0; i < 16; i++) {
      palavras[i] = visao.getUint32(offset + i * 4);
    }

    for (let i = 16; i < 64; i++) {
      const s0 = girarDireita(palavras[i - 15], 7) ^ girarDireita(palavras[i - 15], 18) ^ (palavras[i - 15] >>> 3);
      const s1 = girarDireita(palavras[i - 2], 17) ^ girarDireita(palavras[i - 2], 19) ^ (palavras[i - 2] >>> 10);
      palavras[i] = (palavras[i - 16] + s0 + palavras[i - 7] + s1) >>> 0;
    }

    let a = estado[0];
    let b = estado[1];
    let c = estado[2];
    let d = estado[3];
    let e = estado[4];
    let f = estado[5];
    let g = estado[6];
    let h = estado[7];

    for (let i = 0; i < 64; i++) {
      const s1 = girarDireita(e, 6) ^ girarDireita(e, 11) ^ girarDireita(e, 25);
      const escolha = (e & f) ^ (~e & g);
      const t1 = (h + s1 + escolha + CONSTANTES_SHA256[i] + palavras[i]) >>> 0;
      const s0 = girarDireita(a, 2) ^ girarDireita(a, 13) ^ girarDireita(a, 22);
      const maioria = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maioria) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }

    estado[0] = (estado[0] + a) >>> 0;
    estado[1] = (estado[1] + b) >>> 0;
    estado[2] = (estado[2] + c) >>> 0;
    estado[3] = (estado[3] + d) >>> 0;
    estado[4] = (estado[4] + e) >>> 0;
    estado[5] = (estado[5] + f) >>> 0;
    estado[6] = (estado[6] + g) >>> 0;
    estado[7] = (estado[7] + h) >>> 0;
  }

  return estado.map(function (parte) {
    return parte.toString(16).padStart(8, '0');
  }).join('');
}

async function calcularSha256(arrayBuffer) {
  const uint8 = paraUint8(arrayBuffer);

  if (window.crypto && window.crypto.subtle && window.isSecureContext !== false) {
    try {
      const digest = await crypto.subtle.digest('SHA-256', arrayBuffer);
      return Array.from(new Uint8Array(digest))
        .map(function (b) {
          return b.toString(16).padStart(2, '0');
        })
        .join('');
    } catch (erro) {
      /* segue para o cálculo em JS */
    }
  }

  return calcularSha256Puro(uint8);
}

/* ==========================================================================
   4. Resolução
   ========================================================================== */

function obterResolucao(uint8, formato) {
  try {
    if (formato === 'Imagem PNG' && uint8.length >= 24) {
      return u32be(uint8, 16) + ' × ' + u32be(uint8, 20) + ' px';
    }

    if (formato === 'Imagem GIF' && uint8.length >= 10) {
      return u16le(uint8, 6) + ' × ' + u16le(uint8, 8) + ' px';
    }

    if (formato === 'Imagem BMP' && uint8.length >= 26) {
      return Math.abs(s32le(uint8, 18)) + ' × ' + Math.abs(s32le(uint8, 22)) + ' px';
    }

    if (formato === 'Imagem WEBP' && uint8.length >= 30) {
      const tipo = lerAscii(uint8, 12, 4);

      if (tipo === 'VP8 ') {
        return (u16le(uint8, 26) & 0x3fff) + ' × ' + (u16le(uint8, 28) & 0x3fff) + ' px';
      }
      if (tipo === 'VP8L') {
        const bits = uint8[21] | (uint8[22] << 8) | (uint8[23] << 16) | (uint8[24] << 24);
        return ((bits & 0x3fff) + 1) + ' × ' + (((bits >> 14) & 0x3fff) + 1) + ' px';
      }
      if (tipo === 'VP8X') {
        const largura = 1 + (uint8[24] | (uint8[25] << 8) | (uint8[26] << 16));
        const altura = 1 + (uint8[27] | (uint8[28] << 8) | (uint8[29] << 16));
        return largura + ' × ' + altura + ' px';
      }
    }

    if (formato === 'Imagem JPEG / JPG') {
      let posicao = 2;

      while (posicao + 9 < uint8.length) {
        if (uint8[posicao] !== 0xff) {
          posicao++;
          continue;
        }

        const marcador = uint8[posicao + 1];

        if (marcador === 0xd8 || marcador === 0x01 || (marcador >= 0xd0 && marcador <= 0xd7)) {
          posicao += 2;
          continue;
        }

        if (marcador === 0xd9 || marcador === 0xda) break;

        const ehSof = (marcador >= 0xc0 && marcador <= 0xc3) ||
          (marcador >= 0xc5 && marcador <= 0xc7) ||
          (marcador >= 0xc9 && marcador <= 0xcb) ||
          (marcador >= 0xcd && marcador <= 0xcf);

        if (ehSof) {
          return u16be(uint8, posicao + 7) + ' × ' + u16be(uint8, posicao + 5) + ' px';
        }

        const tamanho = u16be(uint8, posicao + 2);
        if (tamanho < 2) break;
        posicao += 2 + tamanho;
      }
    }
  } catch (erro) {
    /* resolução é um extra: nunca deve derrubar a análise */
  }

  return null;
}

/* ==========================================================================
   5. JPEG: varredura de segmentos
   ========================================================================== */

const NOMES_SEGMENTOS_JPEG = {
  0xe0: 'APP0 · JFIF',
  0xe1: 'APP1 · EXIF/XMP',
  0xe2: 'APP2 · perfil ICC',
  0xe3: 'APP3',
  0xe4: 'APP4',
  0xe5: 'APP5',
  0xe6: 'APP6',
  0xe7: 'APP7',
  0xe8: 'APP8',
  0xe9: 'APP9',
  0xea: 'APP10',
  0xeb: 'APP11 · JUMBF/C2PA',
  0xec: 'APP12',
  0xed: 'APP13 · IPTC/Photoshop',
  0xee: 'APP14 · Adobe',
  0xef: 'APP15',
  0xfe: 'COM · comentário',
  0xdb: 'DQT · quantização',
  0xc4: 'DHT · Huffman',
  0xdd: 'DRI · reinício',
  0xda: 'SOS · início dos dados',
  0xd9: 'EOI · fim da imagem'
};

function extrairSegmentosJpeg(uint8) {
  const resultado = {
    segmentos: [],
    exif: null,
    exifOffset: 0,
    xmp: [],
    jumbf: [],
    comentarios: [],
    truncado: false
  };

  if (uint8.length < 4 || uint8[0] !== 0xff || uint8[1] !== 0xd8) return resultado;

  let posicao = 2;

  while (posicao + 3 < uint8.length) {
    if (uint8[posicao] !== 0xff) {
      posicao++;
      continue;
    }

    const marcador = uint8[posicao + 1];

    if (marcador === 0xff) {
      posicao++;
      continue;
    }

    if (marcador === 0xd8) {
      posicao += 2;
      continue;
    }

    if (marcador === 0xd9) {
      resultado.segmentos.push({ marcador: marcador, nome: 'EOI · fim da imagem', tamanho: 2, offset: posicao });
      break;
    }

    if (marcador >= 0xd0 && marcador <= 0xd7) {
      posicao += 2;
      continue;
    }

    if (marcador === 0xda) {
      resultado.segmentos.push({ marcador: marcador, nome: 'SOS · início dos dados', tamanho: 2, offset: posicao });
      break;
    }

    const tamanho = u16be(uint8, posicao + 2);

    if (tamanho < 2) {
      resultado.truncado = true;
      break;
    }

    const inicioDados = posicao + 4;
    const tamanhoDados = tamanho - 2;

    if (inicioDados + tamanhoDados > uint8.length) {
      resultado.truncado = true;
      break;
    }

    const entrada = {
      marcador: marcador,
      nome: NOMES_SEGMENTOS_JPEG[marcador] || ('0x' + byteHex(marcador)),
      tamanho: tamanho + 2,
      offset: posicao,
      inicioDados: inicioDados,
      tamanhoDados: tamanhoDados
    };

    if (marcador === 0xe1) {
      const inicio = lerAscii(uint8, inicioDados, 6);

      if (inicio === 'Exif\x00\x00') {
        entrada.nome = 'APP1 · EXIF';
        if (!resultado.exif) {
          resultado.exif = uint8.subarray(inicioDados + 6, inicioDados + tamanhoDados);
          resultado.exifOffset = inicioDados + 6;
        }
      } else if (lerAscii(uint8, inicioDados, 28).indexOf('http://ns.adobe.com/xap/') === 0) {
        entrada.nome = 'APP1 · XMP';
        resultado.xmp.push({
          offset: inicioDados,
          tamanho: tamanhoDados,
          texto: lerAscii(uint8, inicioDados, Math.min(tamanhoDados, 12000))
        });
      }
    }

    if (marcador === 0xeb) {
      /* Em JPEG, o JUMBF começa com "JP" e depois a caixa jumb */
      const temPrefixoJp = uint8[inicioDados] === 0x4a && uint8[inicioDados + 1] === 0x50;
      const inicioCaixa = inicioDados + (temPrefixoJp ? 2 : 0);
      const tipoCaixa = lerAscii(uint8, inicioCaixa + 4, 4);

      entrada.nome = tipoCaixa === 'jumb' ? 'APP11 · JUMBF (C2PA)' : 'APP11';

      resultado.jumbf.push({
        offset: inicioCaixa,
        tamanho: tamanhoDados - (temPrefixoJp ? 2 : 0),
        bytes: uint8.subarray(inicioCaixa, inicioDados + tamanhoDados)
      });
    }

    if (marcador === 0xfe) {
      resultado.comentarios.push({
        offset: inicioDados,
        tamanho: tamanhoDados,
        texto: lerAscii(uint8, inicioDados, Math.min(tamanhoDados, 400))
      });
    }

    resultado.segmentos.push(entrada);
    posicao = inicioDados + tamanhoDados;
  }

  return resultado;
}

/* ==========================================================================
   6. PNG: chunks, CRC e textos embutidos
   ========================================================================== */

const CHUNKS_PNG_CRITICOS = ['IHDR', 'PLTE', 'IDAT', 'IEND'];
const CHUNKS_PNG_SEGUROS = [
  'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'bKGD', 'pHYs', 'sPLT',
  'hIST', 'acTL', 'fcTL', 'fdAT', 'cICP', 'mDCv', 'cLLi'
];
const CHUNKS_PNG_METADADOS = ['tEXt', 'zTXt', 'iTXt', 'eXIf', 'caBX', 'tIME', 'dSIG', 'pCAL', 'sCAL', 'oFFs', 'prVW'];

function ehChunkDeTexto(tipo) {
  return tipo === 'tEXt' || tipo === 'zTXt' || tipo === 'iTXt';
}

function analisarEstruturaPng(uint8) {
  if (uint8.length < 16 || uint8[0] !== 0x89 || uint8[1] !== 0x50) return null;

  const chunks = [];
  let posicao = 8;
  let motivoParada = '';

  while (posicao + 8 <= uint8.length) {
    const tamanho = u32be(uint8, posicao);

    if (posicao + 12 + tamanho > uint8.length) {
      motivoParada = 'chunk ' + lerAscii(uint8, posicao + 4, 4) + ' passa do fim do arquivo';
      break;
    }

    const tipo = lerAscii(uint8, posicao + 4, 4);
    const inicioDados = posicao + 8;
    const posicaoCrc = inicioDados + tamanho;
    const crcEsperado = u32be(uint8, posicaoCrc);
    const crcCalculado = calcularCrc32(uint8, posicao + 4, 4 + tamanho);

    const chunk = {
      tipo: tipo,
      tamanho: tamanho,
      offset: posicao,
      inicioDados: inicioDados,
      crcOk: crcEsperado === crcCalculado,
      metadado: CHUNKS_PNG_METADADOS.indexOf(tipo) !== -1,
      critico: tipo === tipo.toUpperCase()
    };

    if (ehChunkDeTexto(tipo) && tamanho > 0 && tamanho < 60000) {
      const bruto = lerAscii(uint8, inicioDados, Math.min(tamanho, 4000));
      const separador = bruto.indexOf('\x00');
      chunk.chave = separador > 0 ? bruto.slice(0, separador) : '';
      chunk.texto = separador > 0 ? bruto.slice(separador + 1) : bruto;
    }

    chunks.push(chunk);
    posicao = posicaoCrc + 4;

    if (tipo === 'IEND') break;
    if (chunks.length > 5000) {
      motivoParada = 'limite de chunks atingido';
      break;
    }
  }

  return {
    chunks: chunks,
    motivoParada: motivoParada,
    bytesDepoisDoFim: Math.max(0, uint8.length - posicao)
  };
}

function extrairChunksTextoPng(uint8) {
  const resultados = [];
  const estrutura = analisarEstruturaPng(uint8);

  if (!estrutura) return resultados;

  const decodificador = new TextDecoder('utf-8', { fatal: false });

  estrutura.chunks.forEach(function (chunk) {
    if (ehChunkDeTexto(chunk.tipo)) {
      const bloco = uint8.subarray(chunk.inicioDados, chunk.inicioDados + chunk.tamanho);
      const indiceNulo = bloco.indexOf(0);

      if (indiceNulo > 0) {
        const chave = lerAscii(bloco, 0, indiceNulo);
        const valor = decodificador
          .decode(bloco.subarray(indiceNulo + 1))
          .replace(/\0+/g, ' ')
          .trim();

        resultados.push({
          origem: 'PNG (' + chunk.tipo + ')',
          tag: chave || chunk.tipo,
          valor: valor || '(vazio)'
        });
      }
    } else if (chunk.tipo === 'caBX' || chunk.tipo === 'c2pa') {
      resultados.push({
        origem: 'PNG (' + chunk.tipo + ')',
        tag: 'Manifesto C2PA embutido',
        valor: 'Bloco binário de ' + chunk.tamanho + ' bytes'
      });
    } else if (chunk.tipo === 'eXIf') {
      resultados.push({
        origem: 'PNG (eXIf)',
        tag: 'Bloco EXIF',
        valor: chunk.tamanho + ' bytes de EXIF dentro do PNG'
      });
    }
  });

  return resultados;
}

/* ==========================================================================
   7. EXIF / TIFF
   ========================================================================== */

const NOMES_TAGS = {
  ifd0: {
    0x0100: 'ImageWidth',
    0x0101: 'ImageLength',
    0x0102: 'BitsPerSample',
    0x0103: 'Compression',
    0x0106: 'PhotometricInterpretation',
    0x010e: 'ImageDescription',
    0x010f: 'Make',
    0x0110: 'Model',
    0x0112: 'Orientation',
    0x0115: 'SamplesPerPixel',
    0x011a: 'XResolution',
    0x011b: 'YResolution',
    0x011c: 'PlanarConfiguration',
    0x0128: 'ResolutionUnit',
    0x0131: 'Software',
    0x0132: 'DateTime',
    0x013b: 'Artist',
    0x013e: 'WhitePoint',
    0x0213: 'YCbCrPositioning',
    0x02bc: 'XMP',
    0x8298: 'Copyright',
    0x8769: 'ExifIFDPointer',
    0x8825: 'GPSInfoIFDPointer',
    0x9c9b: 'XPTitle',
    0x9c9c: 'XPComment',
    0x9c9d: 'XPAuthor',
    0x9c9e: 'XPKeywords',
    0x9c9f: 'XPSubject',
    0xa005: 'InteroperabilityIFDPointer'
  },
  exif: {
    0x829a: 'ExposureTime',
    0x829d: 'FNumber',
    0x8822: 'ExposureProgram',
    0x8827: 'ISOSpeedRatings',
    0x8830: 'SensitivityType',
    0x9000: 'ExifVersion',
    0x9003: 'DateTimeOriginal',
    0x9004: 'DateTimeDigitized',
    0x9010: 'OffsetTime',
    0x9011: 'OffsetTimeOriginal',
    0x9101: 'ComponentsConfiguration',
    0x9102: 'CompressedBitsPerPixel',
    0x9201: 'ShutterSpeedValue',
    0x9202: 'ApertureValue',
    0x9203: 'BrightnessValue',
    0x9204: 'ExposureBiasValue',
    0x9205: 'MaxApertureValue',
    0x9206: 'SubjectDistance',
    0x9207: 'MeteringMode',
    0x9208: 'LightSource',
    0x9209: 'Flash',
    0x920a: 'FocalLength',
    0x927c: 'MakerNote',
    0x9286: 'UserComment',
    0x9290: 'SubSecTime',
    0x9291: 'SubSecTimeOriginal',
    0x9292: 'SubSecTimeDigitized',
    0xa000: 'FlashpixVersion',
    0xa001: 'ColorSpace',
    0xa002: 'PixelXDimension',
    0xa003: 'PixelYDimension',
    0xa20e: 'FocalPlaneXResolution',
    0xa210: 'FocalPlaneResolutionUnit',
    0xa217: 'SensingMethod',
    0xa300: 'FileSource',
    0xa301: 'SceneType',
    0xa401: 'CustomRendered',
    0xa402: 'ExposureMode',
    0xa403: 'WhiteBalance',
    0xa404: 'DigitalZoomRatio',
    0xa405: 'FocalLengthIn35mmFilm',
    0xa406: 'SceneCaptureType',
    0xa407: 'GainControl',
    0xa408: 'Contrast',
    0xa409: 'Saturation',
    0xa40a: 'Sharpness',
    0xa420: 'ImageUniqueID',
    0xa430: 'CameraOwnerName',
    0xa431: 'BodySerialNumber',
    0xa432: 'LensSpecification',
    0xa433: 'LensMake',
    0xa434: 'LensModel',
    0xa435: 'LensSerialNumber',
    0xa460: 'CompositeImage'
  },
  gps: {
    0x0000: 'GPSVersionID',
    0x0001: 'GPSLatitudeRef',
    0x0002: 'GPSLatitude',
    0x0003: 'GPSLongitudeRef',
    0x0004: 'GPSLongitude',
    0x0005: 'GPSAltitudeRef',
    0x0006: 'GPSAltitude',
    0x0007: 'GPSTimeStamp',
    0x0008: 'GPSSatellites',
    0x0009: 'GPSStatus',
    0x000a: 'GPSMeasureMode',
    0x000b: 'GPSDOP',
    0x000c: 'GPSSpeedRef',
    0x000d: 'GPSSpeed',
    0x0010: 'GPSImgDirectionRef',
    0x0011: 'GPSImgDirection',
    0x0012: 'GPSMapDatum',
    0x001b: 'GPSProcessingMethod',
    0x001d: 'GPSDateStamp'
  }
};

const ORIENTACOES = {
  1: 'Normal (0°)',
  2: 'Espelhado horizontal',
  3: 'Rotacionado 180°',
  4: 'Espelhado vertical',
  5: 'Espelhado e 90° anti-horário',
  6: 'Rotacionado 90° horário',
  7: 'Espelhado e 90° horário',
  8: 'Rotacionado 90° anti-horário'
};

const PROGRAMAS_EXPOSICAO = {
  0: 'Não definido',
  1: 'Manual',
  2: 'Programa normal',
  3: 'Prioridade de abertura',
  4: 'Prioridade de velocidade',
  5: 'Criativo (profundidade)',
  6: 'Ação (velocidade alta)',
  7: 'Retrato',
  8: 'Paisagem'
};

const MODOS_MEDICAO = {
  0: 'Desconhecido',
  1: 'Média',
  2: 'Média central',
  3: 'Ponto',
  4: 'Multiponto',
  5: 'Matriz',
  6: 'Parcial',
  255: 'Outro'
};

const BALANCOS_BRANCO = { 0: 'Automático', 1: 'Manual' };
const ESPACOS_COR = { 1: 'sRGB', 2: 'Adobe RGB', 65535: 'Não calibrado' };
const MODOS_EXPOSICAO = { 0: 'Automático', 1: 'Manual', 2: 'Bracket automático' };

const TAMANHOS_TIPO_TIFF = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

function nomeDaTag(grupo, tag) {
  const dicionario = NOMES_TAGS[grupo] || {};
  return dicionario[tag] || ('Tag 0x' + tag.toString(16).toUpperCase().padStart(4, '0'));
}

function razaoTiff(par) {
  if (!par || !par[1]) return 0;
  return par[0] / par[1];
}

function grausDecimais(valor) {
  if (!Array.isArray(valor) || valor.length < 3) return null;
  return razaoTiff(valor[0]) + razaoTiff(valor[1]) / 60 + razaoTiff(valor[2]) / 3600;
}

function formatarDataExif(valor) {
  if (typeof valor !== 'string') return String(valor);
  const casamento = valor.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);

  if (casamento) {
    return casamento[1] + '-' + casamento[2] + '-' + casamento[3] + ' ' +
      casamento[4] + ':' + casamento[5] + ':' + casamento[6];
  }

  return valor;
}

function formatarValorExif(grupo, tag, tipo, valor) {
  if (valor === null || valor === undefined) return '—';

  if (tipo === 2) return formatarDataExif(String(valor));

  if (tipo === 7) {
    if (tag === 0x9000 || tag === 0xa000) return lerTextoTerminado(valor, valor.length);
    return '0x' + hexDe(valor, 0, Math.min(16, valor.length)) + (valor.length > 16 ? ' …' : '');
  }

  const primeiro = Array.isArray(valor) ? valor[0] : valor;

  if (grupo === 'gps') {
    if (tag === 0x0002 || tag === 0x0004) {
      const graus = grausDecimais(valor);
      return graus === null ? '—' : graus.toFixed(6) + '°';
    }
    if (tag === 0x0006) return razaoTiff(primeiro).toFixed(2) + ' m';
    if (tag === 0x0007 && Array.isArray(valor)) {
      return valor.map(function (par) {
        return String(Math.round(razaoTiff(par))).padStart(2, '0');
      }).join(':') + ' UTC';
    }
    if (tag === 0x0000 && Array.isArray(valor)) return valor.join('.');
  }

  switch (tag) {
    case 0x0112:
      return ORIENTACOES[primeiro] || String(primeiro);
    case 0x8822:
      return PROGRAMAS_EXPOSICAO[primeiro] || String(primeiro);
    case 0x9207:
      return MODOS_MEDICAO[primeiro] || String(primeiro);
    case 0xa403:
      return BALANCOS_BRANCO[primeiro] || String(primeiro);
    case 0xa001:
      return ESPACOS_COR[primeiro] || String(primeiro);
    case 0xa402:
      return MODOS_EXPOSICAO[primeiro] || String(primeiro);
    case 0x829a: {
      const segundos = razaoTiff(primeiro);
      if (!segundos) return '—';
      if (segundos < 1) return '1/' + Math.round(1 / segundos) + ' s';
      return (Math.round(segundos * 100) / 100) + ' s';
    }
    case 0x829d:
      return 'f/' + (Math.round(razaoTiff(primeiro) * 10) / 10);
    case 0x920a:
    case 0xa405:
      return (Math.round(razaoTiff(primeiro) * 10) / 10) + ' mm';
    case 0x9209: {
      const flash = primeiro;
      const partes = [flash & 1 ? 'disparou' : 'não disparou'];
      if (flash & 0x18) partes.push('automático');
      if (flash & 0x40) partes.push('redução de olhos vermelhos');
      return partes.join(', ') + ' (' + flash + ')';
    }
    case 0x8827:
      return 'ISO ' + primeiro;
    case 0xa002:
    case 0xa003:
      return primeiro + ' px';
    case 0x011a:
    case 0x011b:
      return (Math.round(razaoTiff(primeiro) * 100) / 100) + ' dpi';
    case 0x0128:
      return primeiro === 3 ? 'centímetros' : primeiro === 2 ? 'polegadas' : String(primeiro);
    case 0x0132:
    case 0x9003:
    case 0x9004:
      return formatarDataExif(String(valor));
    case 0x9204: {
      const ev = razaoTiff(primeiro);
      return (ev > 0 ? '+' : '') + (Math.round(ev * 100) / 100) + ' EV';
    }
  }

  if (Array.isArray(valor)) {
    if (valor.length === 1) return String(valor[0]);
    if (valor.length > 12) return valor.length + ' valores · ' + valor.slice(0, 12).join(', ') + ' …';
    return valor.join(', ');
  }

  if (valor instanceof Uint8Array) {
    return '0x' + hexDe(valor, 0, Math.min(16, valor.length)) + (valor.length > 16 ? ' …' : '');
  }

  return String(valor);
}

function lerExifInterno(blocoTiff) {
  const uint8 = paraUint8(blocoTiff);
  if (uint8.length < 8) return null;

  const littleEndian = uint8[0] === 0x49 && uint8[1] === 0x49;
  const bigEndian = uint8[0] === 0x4d && uint8[1] === 0x4d;

  if (!littleEndian && !bigEndian) return null;

  const lerU16 = littleEndian ? u16le : u16be;
  const lerU32 = littleEndian ? u32le : u32be;

  if (lerU16(uint8, 2) !== 0x002a) return null;

  const offsetIfd0 = lerU32(uint8, 4);
  if (!offsetIfd0 || offsetIfd0 + 2 > uint8.length) return null;

  const resultado = {
    motor: 'interno',
    ordem: littleEndian ? 'little-endian (Intel)' : 'big-endian (Motorola)',
    tags: [],
    dispositivo: { fabricante: '', modelo: '', software: '', dataOriginal: '' },
    gps: null,
    avisos: []
  };

  const gps = {};
  const visitados = {};

  function lerBytesValor(offsetEntrada, tipo, contagem) {
    const tamanhoTipo = TAMANHOS_TIPO_TIFF[tipo];
    if (!tamanhoTipo) return null;

    const total = tamanhoTipo * contagem;
    if (total <= 0) return null;

    const inicio = total <= 4 ? offsetEntrada + 8 : lerU32(uint8, offsetEntrada + 8);
    if (inicio + total > uint8.length) return null;

    return uint8.subarray(inicio, inicio + total);
  }

  function decodificar(tipo, contagem, dados) {
    if (!dados) return null;

    const saida = [];
    let i;

    switch (tipo) {
      case 1:
      case 7:
        return dados;
      case 2:
        return lerTextoTerminado(dados, contagem);
      case 3:
        for (i = 0; i < contagem; i++) saida.push(lerU16(dados, i * 2));
        return saida;
      case 4:
        for (i = 0; i < contagem; i++) saida.push(lerU32(dados, i * 4));
        return saida;
      case 5:
        for (i = 0; i < contagem; i++) saida.push([lerU32(dados, i * 8), lerU32(dados, i * 8 + 4)]);
        return saida;
      case 6:
        for (i = 0; i < contagem; i++) saida.push(dados[i] > 127 ? dados[i] - 256 : dados[i]);
        return saida;
      case 8:
        for (i = 0; i < contagem; i++) {
          const valor = lerU16(dados, i * 2);
          saida.push(valor > 32767 ? valor - 65536 : valor);
        }
        return saida;
      case 9:
        for (i = 0; i < contagem; i++) {
          saida.push(littleEndian ? s32le(dados, i * 4) : s32be(dados, i * 4));
        }
        return saida;
      case 10:
        for (i = 0; i < contagem; i++) {
          saida.push([
            littleEndian ? s32le(dados, i * 8) : s32be(dados, i * 8),
            littleEndian ? s32le(dados, i * 8 + 4) : s32be(dados, i * 8 + 4)
          ]);
        }
        return saida;
      default:
        return null;
    }
  }

  function lerIfd(offset, grupo, profundidade) {
    if (profundidade > 4 || !offset || offset + 2 > uint8.length || visitados[offset]) return;
    visitados[offset] = true;

    const contagem = lerU16(uint8, offset);

    if (contagem > 500) {
      resultado.avisos.push('IFD ' + grupo + ' declara ' + contagem + ' entradas: ignorado.');
      return;
    }

    for (let i = 0; i < contagem; i++) {
      const entrada = offset + 2 + i * 12;
      if (entrada + 12 > uint8.length) break;

      const tag = lerU16(uint8, entrada);
      const tipo = lerU16(uint8, entrada + 2);
      const quantidade = lerU32(uint8, entrada + 4);

      if (tag === 0x8769) {
        lerIfd(lerU32(uint8, entrada + 8), 'exif', profundidade + 1);
        continue;
      }
      if (tag === 0x8825) {
        lerIfd(lerU32(uint8, entrada + 8), 'gps', profundidade + 1);
        continue;
      }
      if (tag === 0xa005) {
        lerIfd(lerU32(uint8, entrada + 8), 'interop', profundidade + 1);
        continue;
      }

      const nome = nomeDaTag(grupo, tag);
      const rotuloGrupo = grupo === 'ifd0' ? 'EXIF · IFD0' : grupo === 'exif' ? 'EXIF · Captura' : grupo === 'gps' ? 'EXIF · GPS' : 'EXIF · Interop';

      if (tag === 0x927c) {
        const tamanhoNota = TAMANHOS_TIPO_TIFF[tipo] ? TAMANHOS_TIPO_TIFF[tipo] * quantidade : 0;
        resultado.tags.push({
          origem: rotuloGrupo,
          tag: 'MakerNote',
          valor: 'bloco proprietário de ' + tamanhoNota + ' bytes (não interpretado)'
        });
        continue;
      }

      const dados = lerBytesValor(entrada, tipo, quantidade);

      if (!dados) {
        resultado.tags.push({ origem: rotuloGrupo, tag: nome, valor: 'ilegível (offset fora do arquivo)' });
        continue;
      }

      const valor = decodificar(tipo, quantidade, dados);
      const formatado = formatarValorExif(grupo, tag, tipo, valor);

      if (grupo === 'gps') {
        if (tag === 0x0001) gps.refLatitude = String(valor).trim();
        if (tag === 0x0002) gps.latitude = grausDecimais(valor);
        if (tag === 0x0003) gps.refLongitude = String(valor).trim();
        if (tag === 0x0004) gps.longitude = grausDecimais(valor);
        if (tag === 0x0005) gps.refAltitude = Array.isArray(valor) ? valor[0] : 0;
        if (tag === 0x0006) gps.altitude = razaoTiff(Array.isArray(valor) ? valor[0] : valor);
        if (tag === 0x001d) gps.data = String(valor);
      }

      if (grupo === 'ifd0') {
        if (tag === 0x010f) resultado.dispositivo.fabricante = formatado;
        if (tag === 0x0110) resultado.dispositivo.modelo = formatado;
        if (tag === 0x0131) resultado.dispositivo.software = formatado;
        if (tag === 0x0132) resultado.dispositivo.dataOriginal = formatado;
      }
      if (grupo === 'exif' && tag === 0x9003 && !resultado.dispositivo.dataOriginal) {
        resultado.dispositivo.dataOriginal = formatado;
      }

      resultado.tags.push({ origem: rotuloGrupo, tag: nome, valor: formatado });
    }
  }

  lerIfd(offsetIfd0, 'ifd0', 0);

  if (typeof gps.latitude === 'number' && typeof gps.longitude === 'number') {
    let latitude = gps.latitude;
    let longitude = gps.longitude;

    if (gps.refLatitude === 'S') latitude = -latitude;
    if (gps.refLongitude === 'W') longitude = -longitude;

    resultado.gps = {
      latitude: latitude,
      longitude: longitude,
      altitude: typeof gps.altitude === 'number'
        ? (gps.refAltitude === 1 ? -gps.altitude : gps.altitude)
        : null,
      data: gps.data || ''
    };
  }

  return resultado;
}

/* Reserva: usa ExifReader (CDN) quando o parser interno não entende o formato */
function lerExifComBiblioteca(arrayBuffer) {
  if (typeof ExifReader === 'undefined') return null;

  let bruto;

  try {
    bruto = ExifReader.load(arrayBuffer, { expanded: false });
  } catch (erro) {
    return null;
  }

  if (!bruto) return null;

  const resultado = {
    motor: 'ExifReader',
    ordem: 'lido pela biblioteca ExifReader',
    tags: [],
    dispositivo: { fabricante: '', modelo: '', software: '', dataOriginal: '' },
    gps: null,
    avisos: []
  };

  Object.keys(bruto).forEach(function (chave) {
    const item = bruto[chave];

    if (!item || typeof item.description === 'undefined') return;
    if (chave === 'MakerNote' || chave === 'Thumbnail') return;

    const descricao = String(item.description).slice(0, 300);
    const origem = chave.indexOf('GPS') === 0 ? 'EXIF · GPS' : 'EXIF · Biblioteca';

    resultado.tags.push({ origem: origem, tag: chave, valor: descricao });

    if (chave === 'Make') resultado.dispositivo.fabricante = descricao;
    if (chave === 'Model') resultado.dispositivo.modelo = descricao;
    if (chave === 'Software') resultado.dispositivo.software = descricao;
    if (chave === 'DateTimeOriginal' || chave === 'DateTime') {
      resultado.dispositivo.dataOriginal = formatarDataExif(descricao);
    }
  });

  if (bruto.GPSLatitude && bruto.GPSLongitude) {
    const latitude = Number(bruto.GPSLatitude.value && bruto.GPSLatitude.value[0]);
    const longitude = Number(bruto.GPSLongitude.value && bruto.GPSLongitude.value[0]);

    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      resultado.gps = {
        latitude: bruto.GPSLatitudeRef && String(bruto.GPSLatitudeRef.description).indexOf('S') === 0 ? -latitude : latitude,
        longitude: bruto.GPSLongitudeRef && String(bruto.GPSLongitudeRef.description).indexOf('W') === 0 ? -longitude : longitude,
        altitude: bruto.GPSAltitude ? Number(bruto.GPSAltitude.description) || null : null,
        data: bruto.GPSDateStamp ? String(bruto.GPSDateStamp.description) : ''
      };
    }
  }

  return resultado;
}

async function lerMetadadosExif(arrayBuffer, uint8) {
  const vazio = {
    motor: 'nenhum',
    ordem: '',
    tags: [],
    dispositivo: { fabricante: '', modelo: '', software: '', dataOriginal: '' },
    gps: null,
    avisos: ['Nenhum bloco EXIF legível neste arquivo.']
  };

  const segmentos = extrairSegmentosJpeg(uint8);

  /* 1. EXIF dentro de JPEG */
  if (segmentos.exif) {
    const interno = lerExifInterno(segmentos.exif);
    if (interno && interno.tags.length) return interno;
  }

  /* 2. EXIF dentro de PNG (chunk eXIf) */
  const estruturaPng = analisarEstruturaPng(uint8);

  if (estruturaPng) {
    for (let i = 0; i < estruturaPng.chunks.length; i++) {
      const chunk = estruturaPng.chunks[i];

      if (chunk.tipo === 'eXIf') {
        const interno = lerExifInterno(uint8.subarray(chunk.inicioDados, chunk.inicioDados + chunk.tamanho));
        if (interno && interno.tags.length) return interno;
      }
    }
  }

  /* 3. Arquivo TIFF puro */
  if (uint8[0] === 0x49 || uint8[0] === 0x4d) {
    const interno = lerExifInterno(uint8);
    if (interno && interno.tags.length) return interno;
  }

  /* 4. Biblioteca, para HEIC e variantes que o parser interno não cobre */
  const biblioteca = lerExifComBiblioteca(arrayBuffer);
  if (biblioteca && biblioteca.tags.length) return biblioteca;

  return vazio;
}

/* ==========================================================================
   8. C2PA / JUMBF
   ========================================================================== */

function extrairRotulosJumbf(bytes) {
  const uint8 = paraUint8(bytes);
  const rotulos = [];
  let posicao = 0;
  let caixas = 0;

  while (posicao + 8 <= uint8.length && caixas < 40) {
    const tamanho = u32be(uint8, posicao);
    const tipo = lerAscii(uint8, posicao + 4, 4);

    if (tamanho < 8 || posicao + tamanho > uint8.length) break;

    if (tipo === 'jumb') {
      let interno = posicao + 8;
      let guarda = 0;

      while (interno + 8 <= posicao + tamanho && guarda++ < 40) {
        const tamanhoInterno = u32be(uint8, interno);
        const tipoInterno = lerAscii(uint8, interno + 4, 4);

        if (tamanhoInterno < 8 || interno + tamanhoInterno > posicao + tamanho) break;

        if (tipoInterno === 'jumd') {
          /* 16 bytes de UUID + 1 byte de opções + rótulo terminado em NUL */
          const inicioRotulo = interno + 8 + 17;
          const rotulo = lerTextoTerminado(
            uint8.subarray(inicioRotulo, interno + tamanhoInterno),
            interno + tamanhoInterno - inicioRotulo
          );

          if (rotulo) rotulos.push(rotulo);
        }

        interno += tamanhoInterno;
      }
    }

    posicao += tamanho;
    caixas++;
  }

  return rotulos;
}

const MARCAS_IA = [
  'midjourney',
  'dall-e',
  'dall·e',
  'openai',
  'stable diffusion',
  'stable-diffusion',
  'automatic1111',
  'comfyui',
  'novelai',
  'leonardo.ai',
  'leonardo ai',
  'firefly',
  'adobe firefly',
  'imagen',
  'gemini',
  'bing image creator',
  'microsoft designer',
  'runwayml',
  'trainedalgorithmicmedia',
  'compositewithtrainedalgorithmicmedia',
  'digitalsourcetype'
];

const ROTULOS_IA = {
  'midjourney': 'Midjourney',
  'dall-e': 'DALL·E / OpenAI',
  'dall·e': 'DALL·E / OpenAI',
  'openai': 'DALL·E / OpenAI',
  'stable diffusion': 'Stable Diffusion',
  'stable-diffusion': 'Stable Diffusion',
  'automatic1111': 'Automatic1111',
  'comfyui': 'ComfyUI',
  'novelai': 'NovelAI',
  'leonardo.ai': 'Leonardo AI',
  'leonardo ai': 'Leonardo AI',
  'firefly': 'Adobe Firefly',
  'adobe firefly': 'Adobe Firefly',
  'imagen': 'Google Imagen',
  'gemini': 'Google Gemini',
  'bing image creator': 'Microsoft Designer',
  'microsoft designer': 'Microsoft Designer',
  'runwayml': 'Runway',
  'trainedalgorithmicmedia': 'Marca IPTC de mídia sintética',
  'compositewithtrainedalgorithmicmedia': 'Marca IPTC de mídia sintética',
  'digitalsourcetype': 'Declaração digitalSourceType'
};

function inspecionarIaEC2pa(uint8, listaTags) {
  const texto = lerAscii(uint8, 0, Math.min(uint8.length, 4 * 1024 * 1024));
  const minusculo = texto.toLowerCase();

  const assinaturas = [];
  const rotulos = [];
  const prompts = [];
  let manifestoBytes = 0;

  /* --- C2PA / JUMBF --- */
  const temC2pa = minusculo.indexOf('c2pa') !== -1 ||
    minusculo.indexOf('jumbf') !== -1 ||
    minusculo.indexOf('cabx') !== -1 ||
    minusculo.indexOf('contentcredentials') !== -1;

  const segmentos = extrairSegmentosJpeg(uint8);

  segmentos.jumbf.forEach(function (caixa) {
    manifestoBytes += caixa.tamanho;
    extrairRotulosJumbf(caixa.bytes).forEach(function (rotulo) {
      if (rotulos.indexOf(rotulo) === -1) rotulos.push(rotulo);
    });
  });

  const estruturaPng = analisarEstruturaPng(uint8);

  if (estruturaPng) {
    estruturaPng.chunks.forEach(function (chunk) {
      if (chunk.tipo === 'caBX') {
        manifestoBytes += chunk.tamanho + 12;
        const conteudo = uint8.subarray(chunk.inicioDados, chunk.inicioDados + chunk.tamanho);
        extrairRotulosJumbf(conteudo).forEach(function (rotulo) {
          if (rotulos.indexOf(rotulo) === -1) rotulos.push(rotulo);
        });
      }
    });
  }

  if (temC2pa) assinaturas.push('Credencial C2PA / JUMBF');

  /* Rótulos c2pa.* soltos no arquivo */
  const encontrados = texto.match(/c2pa\.[a-z0-9_.]{2,48}/gi) || [];
  encontrados.slice(0, 30).forEach(function (rotulo) {
    if (rotulos.indexOf(rotulo) === -1) rotulos.push(rotulo);
  });

  /* --- Marcas de IA --- */
  MARCAS_IA.forEach(function (marca) {
    if (minusculo.indexOf(marca) === -1) return;
    const etiqueta = ROTULOS_IA[marca] || marca;
    if (assinaturas.indexOf(etiqueta) === -1) assinaturas.push(etiqueta);
  });

  /* --- Prompts e parâmetros de geração dentro das tags --- */
  const chavesDePrompt = /prompt|parameters|workflow|comment|description|usercomment|software|creator|negative/i;

  (listaTags || []).forEach(function (item) {
    if (!item || !item.valor) return;
    if (!chavesDePrompt.test(item.tag) && !chavesDePrompt.test(item.origem)) return;
    if (item.valor.length < 8) return;
    if (prompts.indexOf(item.valor) !== -1) return;

    prompts.push(item.origem + ' · ' + item.tag + ': ' + item.valor.slice(0, 1200));
  });

  /* Prompts longos em PNG iTXt "parameters" (saída do Stable Diffusion) */
  if (estruturaPng) {
    estruturaPng.chunks.forEach(function (chunk) {
      if (!ehChunkDeTexto(chunk.tipo) || !chunk.texto) return;

      const chave = (chunk.chave || '').toLowerCase();
      if (chave === 'parameters' || chave === 'prompt' || chave === 'workflow' || chave === 'comment') {
        const linha = 'PNG (' + chunk.tipo + ') · ' + chunk.chave + ': ' + chunk.texto.slice(0, 1200);
        if (prompts.indexOf(linha) === -1) prompts.push(linha);
      }
    });
  }

  let veredito = 'neutro';
  let textoVeredito = 'Nenhuma marca explícita de IA. Ausência de marca não prova origem humana.';

  if (assinaturas.some(function (item) {
    return item.indexOf('C2PA') !== -1;
  })) {
    veredito = 'c2pa';
    textoVeredito = 'Manifesto de proveniência presente: leia os rótulos antes de concluir qualquer coisa.';
  }

  if (assinaturas.some(function (item) {
    return item.indexOf('C2PA') === -1;
  })) {
    veredito = 'sintetico';
    textoVeredito = 'Há marcas de geração ou edição por IA nos metadados.';
  }

  if (prompts.length && veredito === 'neutro') {
    veredito = 'sintetico';
    textoVeredito = 'Parâmetros de geração encontrados nos metadados.';
  }

  return {
    temC2pa: temC2pa,
    assinaturas: assinaturas,
    rotulos: rotulos,
    prompts: prompts,
    manifestoBytes: manifestoBytes,
    veredito: veredito,
    textoVeredito: textoVeredito
  };
}

/* ==========================================================================
   9. Limpeza binária
   ========================================================================== */

const MARCADORES_JPEG_EXIF = [0xe1, 0xec, 0xed, 0xef, 0xfe];
const MARCADORES_JPEG_C2PA = [0xeb];

function sanearJpeg(uint8, opcoes) {
  const removerExif = !!(opcoes && opcoes.removerExif);
  const removerC2pa = !!(opcoes && opcoes.removerC2pa);

  if (uint8.length < 4 || uint8[0] !== 0xff || uint8[1] !== 0xd8) {
    return { ok: false, motivo: 'Não é um JPEG válido.' };
  }

  const partes = [uint8.subarray(0, 2)];
  const removidos = [];
  let posicao = 2;
  let segmentosMantidos = 0;

  while (posicao + 3 < uint8.length) {
    if (uint8[posicao] !== 0xff) {
      partes.push(uint8.subarray(posicao));
      break;
    }

    const marcador = uint8[posicao + 1];

    if (marcador === 0xff) {
      posicao++;
      continue;
    }

    if (marcador === 0xd8 || (marcador >= 0xd0 && marcador <= 0xd7)) {
      partes.push(uint8.subarray(posicao, posicao + 2));
      posicao += 2;
      continue;
    }

    if (marcador === 0xda) {
      partes.push(uint8.subarray(posicao));
      segmentosMantidos++;
      break;
    }

    if (marcador === 0xd9) {
      partes.push(uint8.subarray(posicao, posicao + 2));
      break;
    }

    const tamanho = u16be(uint8, posicao + 2);

    if (tamanho < 2 || posicao + 2 + tamanho > uint8.length) {
      partes.push(uint8.subarray(posicao));
      break;
    }

    const total = tamanho + 2;
    const remover =
      (removerExif && MARCADORES_JPEG_EXIF.indexOf(marcador) !== -1) ||
      (removerC2pa && MARCADORES_JPEG_C2PA.indexOf(marcador) !== -1);

    if (remover) {
      removidos.push({
        nome: NOMES_SEGMENTOS_JPEG[marcador] || ('0x' + byteHex(marcador)),
        tamanho: total
      });
    } else {
      partes.push(uint8.subarray(posicao, posicao + total));
      segmentosMantidos++;
    }

    posicao += total;
  }

  const saida = juntarBytes(partes);

  return {
    ok: true,
    bytes: saida,
    removidos: removidos,
    economizado: uint8.length - saida.length,
    preservados: segmentosMantidos
  };
}

function sanearPng(uint8, opcoes) {
  const removerExif = !!(opcoes && opcoes.removerExif);
  const removerC2pa = !!(opcoes && opcoes.removerC2pa);

  if (uint8.length < 16 || uint8[0] !== 0x89 || uint8[1] !== 0x50) {
    return { ok: false, motivo: 'Não é um PNG válido.' };
  }

  const partes = [uint8.subarray(0, 8)];
  const removidos = [];
  let posicao = 8;
  let preservados = 0;

  while (posicao + 12 <= uint8.length) {
    const tamanho = u32be(uint8, posicao);

    if (posicao + 12 + tamanho > uint8.length) break;

    const tipo = lerAscii(uint8, posicao + 4, 4);
    const total = tamanho + 12;
    const bloco = uint8.subarray(posicao, posicao + total);

    const ehExif = ehChunkDeTexto(tipo) || tipo === 'eXIf' || tipo === 'tIME';
    const ehC2pa = tipo === 'caBX' || tipo === 'c2pa';

    const remover = (removerExif && ehExif) || (removerC2pa && ehC2pa);

    if (remover) {
      removidos.push({ nome: 'PNG · ' + tipo, tamanho: total });
    } else {
      /* Tudo o que não foi pedido explicitamente fica: chunk desconhecido
         pode carregar cor, transparência ou animação. */
      partes.push(bloco);
      preservados++;
    }

    posicao += total;
    if (tipo === 'IEND') break;
  }

  const saida = juntarBytes(partes);

  return {
    ok: true,
    bytes: saida,
    removidos: removidos,
    economizado: uint8.length - saida.length,
    preservados: preservados
  };
}

function sanearArquivo(uint8, formato, opcoes) {
  if (formato === 'Imagem JPEG / JPG') return sanearJpeg(uint8, opcoes);
  if (formato === 'Imagem PNG') return sanearPng(uint8, opcoes);

  return {
    ok: false,
    motivo: 'Limpeza automática disponível para JPEG e PNG. Neste formato, use o Terminal Hex.'
  };
}

/* ==========================================================================
   10. Análise completa da amostra
   ========================================================================== */

function obterExtensao(nome) {
  const partes = String(nome || '').split('.');
  if (partes.length < 2) return '';
  return partes.pop().toLowerCase();
}

function montarAlertas(relatorio) {
  const alertas = [];
  const estruturaPng = relatorio.estruturaPng;

  if (estruturaPng) {
    const invalidos = estruturaPng.chunks.filter(function (chunk) {
      return !chunk.crcOk;
    });

    if (invalidos.length) {
      alertas.push({
        nivel: 'perigo',
        titulo: 'CRC inválido em ' + invalidos.length + ' chunk(s)',
        texto: 'O PNG foi alterado depois de gravado ou está corrompido: ' +
          invalidos.map(function (chunk) {
            return chunk.tipo;
          }).join(', ') + '.'
      });
    } else {
      alertas.push({
        nivel: 'ok',
        titulo: 'Estrutura PNG íntegra',
        texto: estruturaPng.chunks.length + ' chunks com CRC válido, terminando em IEND.'
      });
    }

    if (estruturaPng.bytesDepoisDoFim > 0) {
      alertas.push({
        nivel: 'alerta',
        titulo: estruturaPng.bytesDepoisDoFim + ' bytes depois do IEND',
        texto: 'Há dados anexados ao fim da imagem: pode ser lixo do encoder ou conteúdo escondido.'
      });
    }

    if (estruturaPng.motivoParada) {
      alertas.push({ nivel: 'alerta', titulo: 'Leitura interrompida', texto: estruturaPng.motivoParada });
    }
  }

  if (relatorio.segmentosJpeg) {
    if (relatorio.segmentosJpeg.truncado) {
      alertas.push({
        nivel: 'perigo',
        titulo: 'JPEG truncado',
        texto: 'Um segmento aponta para além do fim do arquivo.'
      });
    } else {
      alertas.push({
        nivel: 'ok',
        titulo: 'Segmentos JPEG consistentes',
        texto: relatorio.segmentosJpeg.segmentos.length + ' segmentos lidos até o início dos dados.'
      });
    }
  }

  if (relatorio.gps) {
    alertas.push({
      nivel: 'alerta',
      titulo: 'Coordenadas GPS embutidas',
      texto: 'Lat ' + relatorio.gps.latitude.toFixed(6) + ', Lon ' + relatorio.gps.longitude.toFixed(6) +
        '. Dado sensível ao compartilhar.'
    });
  }

  if (relatorio.ia.temC2pa) {
    alertas.push({
      nivel: 'alerta',
      titulo: 'Manifesto C2PA presente',
      texto: 'Existe assinatura de proveniência. A validação criptográfica exige a cadeia de certificados do signatário e não é feita localmente.'
    });
  }

  if (relatorio.ia.veredito === 'sintetico') {
    alertas.push({
      nivel: 'alerta',
      titulo: 'Marcas de IA encontradas',
      texto: relatorio.ia.assinaturas.filter(function (item) {
        return item.indexOf('C2PA') === -1;
      }).join(', ') + '.'
    });
  }

  return alertas;
}

async function analisarAmostra(arquivo, arrayBuffer) {
  const uint8 = paraUint8(arrayBuffer);
  const formatoReal = detectarTipoRealPorMagicBytes(uint8);
  const extensao = obterExtensao(arquivo.name);
  const ehTexto = verificarConteudoTextual(uint8) || EXTENSOES_TEXTO.indexOf(extensao) !== -1;

  const exif = await lerMetadadosExif(arrayBuffer, uint8);
  const segmentosJpeg = formatoReal.nome === 'Imagem JPEG / JPG' ? extrairSegmentosJpeg(uint8) : null;
  const estruturaPng = formatoReal.nome === 'Imagem PNG' ? analisarEstruturaPng(uint8) : null;

  const tags = [];

  /* Arquivo */
  tags.push({ origem: 'Arquivo', tag: 'Nome', valor: arquivo.name });
  tags.push({ origem: 'Arquivo', tag: 'Tamanho', valor: formatarBytes(arquivo.size) + ' (' + arquivo.size + ' bytes)' });
  tags.push({ origem: 'Arquivo', tag: 'Tipo MIME', valor: arquivo.type || 'não informado' });
  tags.push({ origem: 'Arquivo', tag: 'Formato real', valor: formatoReal.nome });

  const resolucao = obterResolucao(uint8, formatoReal.nome);
  if (resolucao) tags.push({ origem: 'Arquivo', tag: 'Dimensões', valor: resolucao });

  /* EXIF */
  exif.tags.forEach(function (item) {
    tags.push(item);
  });

  /* PNG */
  const chunksTexto = extrairChunksTextoPng(uint8);
  chunksTexto.forEach(function (item) {
    tags.push(item);
  });

  if (estruturaPng) {
    estruturaPng.chunks.forEach(function (chunk) {
      tags.push({
        origem: 'PNG (estrutura)',
        tag: chunk.tipo,
        valor: chunk.tamanho + ' bytes · CRC ' + (chunk.crcOk ? 'válido' : 'INVÁLIDO') + ' · offset ' + chunk.offset
      });
    });
  }

  /* JPEG */
  if (segmentosJpeg) {
    segmentosJpeg.segmentos.forEach(function (segmento) {
      tags.push({
        origem: 'JPEG (segmento)',
        tag: segmento.nome,
        valor: segmento.tamanho + ' bytes · offset ' + segmento.offset
      });
    });

    segmentosJpeg.comentarios.forEach(function (comentario) {
      tags.push({ origem: 'JPEG (COM)', tag: 'Comentário', valor: comentario.texto || '(vazio)' });
    });
  }

  /* C2PA */
  const ia = inspecionarIaEC2pa(uint8, tags);

  ia.rotulos.forEach(function (rotulo) {
    tags.push({ origem: 'C2PA (JUMBF)', tag: 'Rótulo', valor: rotulo });
  });

  const sha256 = await calcularSha256(arrayBuffer);

  const relatorio = {
    arquivo: {
      nome: arquivo.name,
      tamanho: arquivo.size,
      tamanhoFormatado: formatarBytes(arquivo.size),
      extensao: extensao || '(sem extensão)',
      tipoMime: arquivo.type || 'não informado',
      modificacao: arquivo.lastModified ? new Date(arquivo.lastModified).toLocaleString('pt-BR') : ''
    },
    formatoReal: formatoReal,
    assinaturaHex: hexDe(uint8, 0, 16),
    sha256: sha256,
    ehTexto: ehTexto,
    texto: ehTexto ? lerAscii(uint8, 0, Math.min(uint8.length, 400000)) : '',
    resolucao: resolucao,
    dispositivo: exif.dispositivo,
    gps: exif.gps,
    exifMotor: exif.motor,
    exifOrdem: exif.ordem,
    tags: tags,
    estruturaPng: estruturaPng,
    segmentosJpeg: segmentosJpeg,
    ia: ia,
    alertas: [],
    bytes: uint8
  };

  relatorio.alertas = montarAlertas(relatorio);

  const temPerigo = relatorio.alertas.some(function (alerta) {
    return alerta.nivel === 'perigo';
  });
  const temAlerta = relatorio.alertas.some(function (alerta) {
    return alerta.nivel === 'alerta';
  });

  relatorio.integridade = temPerigo
    ? { nivel: 'perigo', texto: 'Falha estrutural' }
    : temAlerta
      ? { nivel: 'alerta', texto: 'Revisar metadados' }
      : { nivel: 'ok', texto: 'Íntegro' };

  return relatorio;
}
