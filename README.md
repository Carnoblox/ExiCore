# ExiCore

Bancada de inspeção forense de arquivos que roda inteira no navegador. Nenhum byte é enviado para servidor: o arquivo fica na sessão do navegador, em IndexedDB, e some quando você encerra a amostra.

## O que ele faz

**01. Visão geral** — assinatura real por magic bytes (a extensão mente, o cabeçalho não), SHA-256 calculado no dispositivo, resolução, fabricante/modelo/software/data original e coordenadas GPS com link para o mapa.

**02. Metadados** — tabela completa com EXIF (IFD0, captura, GPS e interoperabilidade), chunks PNG com CRC conferido, segmentos JPEG, XMP, IPTC e comentários. Filtro por origem, tag ou valor e exportação em JSON.

**03. IA & sanitização** — leitura real das caixas JUMBF/C2PA (JPEG APP11 e chunk `caBX` em PNG), rótulos `c2pa.*`, marcas conhecidas de geradores (Stable Diffusion, ComfyUI, Midjourney, Firefly, DALL·E e outros), parâmetros/prompts embutidos e limpeza binária em três modos: só EXIF/XMP/prompts, só C2PA, ou tudo.

**04. Terminal** — dump hexadecimal com offset e coluna ASCII, modo texto bruto UTF-8, limites de leitura para não travar em celular, e editor para arquivos de texto/código com exportação em outra extensão.

**05. Configurações** — quatro paletas (Bancada Escura, Papel de Arquivo, Fósforo Âmbar, Cobalto Tático), limite padrão de bytes, histórico local de assinaturas com hash e data.

## Estrutura

```
exicore/
├── index.html          # Tela 1: visão geral, magic bytes, SHA-256, dispositivo e GPS
├── metadados.html      # Tela 2: tabela EXIF / chunks PNG / segmentos JPEG e filtro
├── ia-c2pa.html        # Tela 3: auditoria de IA, C2PA/JUMBF e sanitização binária
├── terminal.html       # Tela 4: hex dump, texto bruto e editor com conversão
├── configuracoes.html  # Tela 5: paletas, limite de bytes e histórico local
├── css/
│   ├── base.css        # Variáveis de tema, reset e tipografia
│   ├── style.css       # Navegação, bancada, tabelas, terminal e controles
│   └── estados.css     # Estado vazio, badges de integridade e toast
└── js/
    ├── config.js       # Temas, preferências e histórico em localStorage
    ├── storage.js      # Amostra ativa em IndexedDB entre as telas
    ├── forense.js      # Motor binário: magic bytes, SHA-256, EXIF, PNG, C2PA, limpeza
    └── app.js          # Controlador de telas, upload global e renderização
```

## Como usar

Não tem build nem instalação. Abra `index.html` no navegador, ou publique a pasta em qualquer host estático (GitHub Pages, Cloudflare Pages, Netlify).

O único recurso externo é o [ExifReader](https://github.com/mattiasw/ExifReader) via CDN, usado **apenas** quando o parser interno não entende o formato (HEIC e variantes). Sem internet a ferramenta continua funcionando para JPEG, PNG, TIFF e texto, porque o parser de EXIF, os chunks PNG e o SHA-256 têm implementação própria.

## Limites conhecidos

- **C2PA**: ler o manifesto é diferente de provar a assinatura. A validação criptográfica exige a cadeia de certificados do signatário e o hash dos ingredientes, o que precisa de rede e de uma biblioteca dedicada. A ferramenta mostra o que está embutido e diz isso na tela.
- **Limpeza**: funciona em JPEG e PNG. O arquivo limpo é uma cópia nova, com hash diferente; guarde o original se ele for evidência.
- **Formatos**: magic bytes cobrem os formatos comuns; formatos exóticos aparecem como binário e ainda podem ser lidos no terminal.
- **Hash em `file://`**: o SHA-256 usa Web Crypto quando disponível e cai para a implementação em JS puro quando o contexto não é seguro.

## Licença

Uso livre. Se for usar em laudo, cite a ferramenta e o hash do arquivo analisado.
