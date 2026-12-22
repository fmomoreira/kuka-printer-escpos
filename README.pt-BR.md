# @kuka-printer/escpos

[English](./README.md) | **Português (Brasil)**

[![npm version](https://img.shields.io/npm/v/@kuka-printer/escpos.svg)](https://www.npmjs.com/package/@kuka-printer/escpos)
[![license](https://img.shields.io/npm/l/@kuka-printer/escpos.svg)](./LICENSE)
[![platform](https://img.shields.io/badge/platform-Android%20(React%20Native%20%2F%20Expo)-3DDC84.svg)](https://github.com/fmomoreira/kuka-printer-escpos)

> **Em homenagem em vida ao meu pai, o grande Kuka.**

Impressão térmica ESC/POS **58mm e 80mm** via **Bluetooth Classic SPP** para **React Native** e **Expo**. A pilha nativa exige Android **API 24+**, e o núcleo Kotlin em `com.kukaprinter.escpos.core` não depende do React Native, então o mesmo motor de impressão pode ser reutilizado fora da ponte React Native.

---

## Por que este projeto existe

Meu pai, **Kuka**, sempre foi uma grande fonte de inspiração de homem e exemplo de muita coisa boa na minha vida. Acredito que devemos **homenagear quem amamos em vida** — e este projeto nasceu para eternizar o nome dele em algo útil, aberto e duradouro.

Imprimir **imagens e logotipos** com nitidez e velocidade em impressoras térmicas Bluetooth **58mm padrão de mercado** no React Native sempre foi um problema real e difícil de resolver. Depois de finalmente vencer esse desafio na prática, em vez de pensar apenas em dinheiro, escolhi **compartilhar e retribuir à comunidade**.

Que este projeto permaneça **para sempre open-source**, que mais desenvolvedores contribuam para deixá-lo cada vez melhor, e que **muitos jovens possam usá-lo para construir soluções incríveis para empresas, bares, restaurantes, eventos e atendimento ao público em geral**!

---

## O que o pacote resolve

- **Recibos ESC/POS 58mm / 80mm** com o `EscPosBuilder` fluente em TypeScript (colunas, quebra de linha, QR, CODE128, guilhotina, bip, gaveta).
- **Bluetooth Classic SPP/RFCOMM** em Kotlin, com escrita em blocos e fallback *insecure RFCOMM* para impressoras portáteis (`MTP-II`, `PT-210`, `POS-58`, `RPP02N`, `Xprinter`, `Elgin`, `Goojprt` e similares).
- **Impressão nativa de imagens** a partir de PNG/JPEG/WebP em Base64 ou de um drawable Android: recorte de margem transparente, canvas de alinhamento na largura do papel (`384 px` em 58mm / `576 px` em 80mm), dithering Floyd-Steinberg, `GS v 0` ou `ESC * 33`, e cache LRU de 4 MiB.
- **Expo Config Plugin** e autolinking do React Native para as permissões Bluetooth do Android.
- **Núcleo Kotlin puro** (`com.kukaprinter.escpos.core.*`) atrás de um adaptador React Native fino, coberto por JUnit e Vitest.

Este pacote usa **Bluetooth Classic**. Ele **não** roda no aplicativo genérico **Expo Go**. Use Expo Dev Client, `expo prebuild`, EAS Build ou um build Android bare do React Native.

---

## Compatibilidade

| Superfície | Suporte |
| --- | --- |
| Android | API **24–35+** (`minSdkVersion` 24, `compileSdkVersion` / `targetSdkVersion` 35 em `android/build.gradle`) |
| Transporte | Bluetooth Classic **SPP / RFCOMM** |
| Papel | **58mm** (32 colunas, 384 px) e **80mm** (48 colunas, 576 px) |
| React Native | Peer dependency `react-native >= 0.73.0`, `react >= 18.0.0` |
| Expo | Config plugin via `@expo/config-plugins >= 8.0.0` (peer opcional). Exige binário Android nativo, não o Expo Go |
| iOS | Sem módulo nativo (`react-native.config.js` define `ios: null`). `isAvailable()` devolve `false`. Operações nativas lançam `KukaPrinterError` com código `PLATFORM_UNSUPPORTED`. `requestPermissions()` / `requestBluetoothPermissions()` devolvem `false` |
| Kotlin / Java | Bytecode da biblioteca em **JVM 17** |

---

## Instalação

```bash
npm install @kuka-printer/escpos
```

### Expo (fluxo managed com prebuild / Dev Client / EAS)

Adicione o config plugin no `app.json` ou `app.config.js`. O plugin grava as permissões Bluetooth do Android no `AndroidManifest.xml` do aplicativo:

```json
{
  "expo": {
    "plugins": ["@kuka-printer/escpos"]
  }
}
```

Forma opcional do plugin:

```json
{
  "expo": {
    "plugins": [
      [
        "@kuka-printer/escpos",
        { "includeLegacyLocationPermission": true }
      ]
    ]
  }
}
```

`includeLegacyLocationPermission` vale `true` por padrão. Quando o próprio plugin adiciona `ACCESS_FINE_LOCATION`, essa entrada fica limitada à API 30. Uma declaração já existente de `ACCESS_FINE_LOCATION` no aplicativo hospedeiro permanece intacta.

Depois gere o projeto Android nativo e rode um development build:

```bash
npx expo prebuild --platform android
npx expo run:android
```

### React Native CLI (bare)

O autolinking lê `react-native.config.js`, compila o módulo Kotlin e mescla o manifesto da biblioteca. Em seguida:

```bash
npx react-native run-android
```

O pacote publicado inclui `android/src/main` (fontes Kotlin e o manifesto da biblioteca). Os testes JUnit em `android/src/test` não entram no tarball.

---

## Permissões

O manifesto da biblioteca declara:

| Versão do Android | Permissões no manifesto |
| --- | --- |
| Android 12+ (API 31+) | `BLUETOOTH_CONNECT`, `BLUETOOTH_SCAN` com `android:usesPermissionFlags="neverForLocation"` |
| Android 11 ou inferior (API ≤ 30) | `BLUETOOTH` e `BLUETOOTH_ADMIN`, ambos com `android:maxSdkVersion="30"` |

`ACCESS_FINE_LOCATION` **não** é declarado no manifesto da biblioteca. Um `maxSdkVersion="30"` nessa permissão, vindo da biblioteca, seria mesclado no aplicativo e poderia ocultar o GPS no Android 12+ ou falhar o merger de manifestos.

O plugin Expo adiciona `ACCESS_FINE_LOCATION` no manifesto do **aplicativo** para discovery legado, limitado à API 30, **somente quando o aplicativo ainda não declarou essa permissão**. Se o aplicativo já declara `ACCESS_FINE_LOCATION` (mapas ou GPS), o plugin preserva essa entrada e não aplica `maxSdkVersion`.

Em tempo de execução, `requestBluetoothPermissions()` (também exposto como `KukaPrinter.requestPermissions()`):

- Na API 31+, pede `BLUETOOTH_CONNECT` e `BLUETOOTH_SCAN`.
- Na API 30 ou inferior, pede `ACCESS_FINE_LOCATION` (necessário para discovery Classic no Android legado).
- Devolve `false` fora do Android, quando o usuário recusa ou quando o pedido lança erro.

Aplicativos React Native bare que fazem scan no Android 11 ou inferior devem declarar `ACCESS_FINE_LOCATION` por conta própria se precisarem de discovery.

---

## Início rápido

```ts
import {
  EscPosBuilder,
  KukaPrinter,
  guessThermalPrinter,
  requestBluetoothPermissions,
} from '@kuka-printer/escpos';

const granted = await requestBluetoothPermissions();
if (!granted) {
  throw new Error('Permissão Bluetooth não concedida');
}

const bonded = await KukaPrinter.getPairedDevices();
const printer = guessThermalPrinter(bonded) ?? bonded[0];
if (!printer) {
  throw new Error('Nenhuma impressora Bluetooth pareada foi encontrada');
}

await KukaPrinter.connect(printer.mac);

const receipt = new EscPosBuilder({ paper: '58mm', removeAccents: false })
  .init()
  .align('center')
  .bold(true)
  .line('KUKA PRINTER')
  .resetStyle()
  .hr('-')
  .columns('2x Cafe', 'R$ 12,00')
  .columns('TOTAL', 'R$ 12,00', { bold: true, heightMult: 2 })
  .qrcode('PEDIDO-2026-0001', { size: 5 })
  .feed(4);

await KukaPrinter.printBuilder(receipt, {
  speed: 'turbo',
  autoReconnectMac: printer.mac,
});

await KukaPrinter.printImageBase64(logoBase64, {
  paper: '58mm',
  align: 'center',
  dithering: true,
  speed: 'turbo',
  autoReconnectMac: printer.mac,
});
```

`getPairedDevices()` devolve a lista de dispositivos Classic pareados.

---

## Referência da API

### `KukaPrinterClient`

Instância padrão: `KukaPrinter`.

```ts
const client = new KukaPrinterClient(nativeOverride?, {
  maxWriteBytes: 2 * 1024 * 1024,          // DEFAULT_MAX_WRITE_BYTES
  maxImageBase64Chars: 10 * 1024 * 1024,   // DEFAULT_MAX_IMAGE_BASE64_CHARS
});
```

- `maxWriteBytes` limita um único payload de `writeRawBytes`. Padrão **2 MiB**.
- `maxImageBase64Chars` limita a string Base64 passada a `encodeImageBase64` / `printImageBase64`. Padrão **10 MB** de caracteres.
- Os dois limites precisam ser finitos e `>= 0`. Valores inválidos lançam `INVALID_INPUT`.
- **Trabalhos de impressão** (`writeRawBytes`, `printBuilder`, `printImageBase64`) compartilham uma fila FIFO de promises, para que trabalhos concorrentes não intercalem blocos.
- **Tentativas de conexão** usam outra fila FIFO.

| Método | Comportamento |
| --- | --- |
| `isAvailable()` | `true` somente no Android quando o módulo nativo (ou um override de teste) está presente |
| `getConnectedMac()` | Último MAC conectado com sucesso, ou `null` |
| `requestPermissions()` | Igual a `requestBluetoothPermissions()` |
| `isBluetoothEnabled()` | `false` quando o módulo nativo está ausente |
| `getPairedDevices()` | Dispositivos Classic pareados `{ name, mac, bonded }`. Array vazio se o módulo estiver ausente |
| `discoverDevices(durationMs = 5000)` | Discovery Classic ativo. O núcleo nativo limita a duração a **2000–15000 ms**. Array vazio se o módulo estiver ausente |
| `openBluetoothSettings()` | Abre as configurações Bluetooth do Android |
| `isConnected()` | Estado real do socket. Limpa o MAC em cache quando desconectado |
| `connect(mac, { force? })` | Converte para maiúsculas e valida `AA:BB:CC:DD:EE:FF`. MAC inválido lança `INVALID_MAC`. Devolve `false` em falha. Evita reconectar se já estiver no mesmo MAC, salvo `force: true` |
| `disconnect()` | Fecha o socket e limpa o MAC em cache |
| `guessThermalPrinter(devices)` | Mesma heurística da função exportada `guessThermalPrinter` |
| `encodeImageBase64(imageBase64, options?)` | Codificação raster nativa. Lança `IMAGE_ENCODE_ERROR` ou `INVALID_INPUT` |
| `encodeDrawable(drawableName, options?)` | Codifica nomes de recurso `res/drawable*` no formato `^[a-z0-9_]+$` |
| `clearImageCache()` | Limpa o cache LRU nativo de 4 MiB |
| `writeRawBytes(bytes, options?)` | Escrita SPP em blocos. Payload vazio devolve `true`. Payload acima do limite lança `INVALID_INPUT`. Devolve `false` se a impressora não estiver conectada ou a escrita falhar |
| `printBuilder(builder, options?)` | `writeRawBytes(builder.build(), options)` |
| `printImageBase64(imageBase64, options?)` | Codifica, envolve com `init()` + raster + `feed(feedLines ?? 3)` e escreve. Usa a fila FIFO de impressão |

`WriteOptions`:

- `speed`: `'turbo' \| 'normal' \| 'safe'`, ou `{ chunkSize, delayMs }`. Padrão `'turbo'`.
- `autoReconnectMac`: se o socket caiu, reconecta uma vez e tenta a escrita de novo. Uma escrita falha força um socket novo.

Se o módulo nativo estiver ausente no Android, os métodos que alteram estado lançam um `Error` comum explicando que é preciso um build nativo (não o Expo Go).

### `EscPosBuilder`

TypeScript puro. Padrões: `paper: '58mm'`, `cols` derivado do papel, `removeAccents: false`, `codePage: 16` (CP1252).

Presets de papel (`PAPER_SPECS`):

| `paper` | Colunas | Largura raster |
| --- | --- | --- |
| `'58mm'` | 32 | 384 px |
| `'80mm'` | 48 | 576 px |

`size(widthMult, heightMult)` aceita `1..4`. A quebra de linha, `columns()` e `hr()` usam `floor(cols / widthMult)` para que texto em largura dupla não estoure o papel. `init()` envia `ESC @`, cancela o modo chinês (`FS .`), seleciona a página de código salvo quando `removeAccents` está ativo, e zera a largura rastreada para 1.

| Método | Notas |
| --- | --- |
| `init()` | Inicializa a impressora e a página de código |
| `raw(bytes)` | Acrescenta bytes ESC/POS já prontos (por exemplo um logo em cache) |
| `align('left' \| 'center' \| 'right')` | `ESC a n` |
| `bold(on)` | `ESC E n` |
| `underline(0 \| 1 \| 2 \| boolean)` | `ESC - n` |
| `invert(on)` | `GS B n` |
| `size(widthMult, heightMult)` | `GS ! n` |
| `resetStyle()` | Esquerda, negrito desligado, sublinhado desligado, invertido desligado, 1×1 |
| `line(text?)` | Texto codificado mais LF |
| `text(paragraph)` | Quebra o parágrafo na quantidade efetiva de colunas |
| `columns(left, right, { bold?, heightMult? })` | Rótulo à esquerda, valor à direita. `heightMult` pode ser `1` ou `2` |
| `hr(ch = '-')` | Restaura o estilo 1×1 e imprime uma linha na largura do papel |
| `qrcode(data, { size?, correction?, align? })` | `GS ( k` nativo. O payload é **UTF-8** (quebras de linha, Pix BR Code e vCards permanecem intactos). Tamanho do módulo `1..8` (padrão 5). Correção `'L' \| 'M' \| 'Q' \| 'H'` (padrão `'M'`). Dados vazios não geram comando. Dados acima de `QR_MAX_STORE_BYTES - 3` (**7086** bytes) lançam `INVALID_INPUT`. O tamanho de armazenamento com o cabeçalho de 3 bytes precisa ficar `<= 7089` e `<= 65535` |
| `barcode(value, { height?, width?, showText?, align? })` | CODE128 subset B (`GS k 73`). `{` é escapado como `{{`. Bytes fora de `0x20..0x7E` são removidos. Altura `16..255` (padrão 64), largura `2..6` (padrão 2), HRI abaixo salvo `showText: false`. O payload com o prefixo `{B` fica limitado a `CODE128_MAX_PAYLOAD_BYTES` (**255**); valores maiores lançam `INVALID_INPUT` |
| `feed(lines = 3)` | `ESC d n`, limitado a `0..255` |
| `cut(partial = false)` | Corte `GS V` total ou parcial |
| `beep(times = 1, duration = 2)` | `ESC B n t`, cada argumento limitado a `1..9` |
| `openCashDrawer(pin = 2)` | `ESC p`, pino `2` ou `5` |
| `build()` | `Uint8Array` do fluxo compilado |
| `toBase64()` | Base64 de `build()` |

#### Páginas de código e texto

`encodeText` / o texto do builder (exceto QR) usam uma página ESC/POS de um byte:

| Constante | `ESC t n` | Página |
| --- | --- | --- |
| `CODE_PAGE_CP1252` | 16 (padrão do builder) | Windows-1252 |
| `CODE_PAGE_CP850` | 2 | Latin 1 multilíngue |
| `CODE_PAGE_CP860` | 3 | DOS português |

Ids desconhecidos voltam para CP1252. Caracteres sem mapeamento são descartados. Tab vira dois espaços. Bytes abaixo de `0x20` nunca são emitidos, então o texto do recibo não injeta comandos ESC/POS.

`removeAccents: true` reduz acentos latinos a ASCII de 7 bits e ignora `codePage`. Payloads de QR sempre usam `encodeUtf8`, que preserva cada ponto de código.

Também exportados: `sanitizeEscPosText`, `encodeLatin1`, `encodeUtf8`, `wrapText`, `formatColumns`, `bytesToBase64`, `base64ToBytes`.

### Impressão de imagens

Padrões de `ImageEncodeOptions`:

| Opção | Padrão |
| --- | --- |
| `paper` | `'58mm'` |
| `maxWidthPx` | largura do papel (`384` ou `576`) |
| `align` | `'center'` |
| `dithering` | `true` (Floyd-Steinberg) |
| `cropTransparent` | `true` |
| `contrastBoost` | `1.15` (o núcleo nativo limita `0.5..2.5`) |
| `protocol` | `'gs_v_0'` (`'esc_star'` é o fallback de 24 pontos) |
| `speed` | `'turbo'` (escolhe `stripHeightPx` salvo override) |
| `stripHeightPx` | vem do preset de velocidade; o núcleo nativo limita `16..255` |

`SPEED_PRESETS`:

| Preset | `chunkSize` | `delayMs` | `stripHeightPx` |
| --- | --- | --- | --- |
| `turbo` | 1024 | 2 | 128 |
| `normal` | 512 | 6 | 64 |
| `safe` | 256 | 15 | 32 |

Limites nativos de escrita (Kotlin `InputValidators`): bloco `64..4096`, atraso `0..200 ms`. Duração de discovery `2000..15000 ms`. A decodificação da imagem é limitada a 2.000.000 pixels antes do dithering. O cache LRU da imagem codificada tem **4 MiB**.

Exemplo de drawable (arquivo em `android/app/src/main/res/drawable-nodpi/meu_logo.png`):

```ts
const logoBytes = await KukaPrinter.encodeDrawable('meu_logo', {
  paper: '58mm',
  maxWidthPx: 224,
  align: 'center',
});
```

### Erros

`KukaPrinterError` estende `Error` com um `code` estável e `cause` opcional (gravado de forma explícita para o Hermes).

| Código | Gatilho típico no JavaScript |
| --- | --- |
| `PLATFORM_UNSUPPORTED` | Impressão/conexão/codificação nativa fora do Android |
| `INVALID_MAC` | MAC de `connect()` fora do formato `AA:BB:CC:DD:EE:FF` |
| `INVALID_INPUT` | Payload/Base64 acima do limite do cliente, opção de limite inválida, QR ou CODE128 grande demais, Base64 malformado em `base64ToBytes` |
| `IMAGE_ENCODE_ERROR` | Falha na codificação nativa de imagem/drawable, ou Base64 malformado devolvido pelo encoder nativo |
| `PERMISSION_DENIED` | Declarado para falhas de permissão. `connect()` hoje captura falhas nativas e devolve `false` |
| `CONNECT_FAILED` | Declarado para falhas de conexão. `connect()` hoje devolve `false` em vez de lançar |
| `WRITE_FAILED` | Declarado para falhas de escrita. `writeRawBytes()` hoje devolve `false` em vez de lançar |
| `BLUETOOTH_OFF` | Declarado para adaptador desligado. Consulte `isBluetoothEnabled()` antes de conectar |

Sempre ramifique com `error instanceof KukaPrinterError` e `error.code`. O booleano `false` de `connect` / `writeRawBytes` / `printBuilder` é falha de I/O, não uma exceção.

### Outros exports

- `guessThermalPrinter(devices)` — se houver exatamente um dispositivo pareado, devolve esse; senão o primeiro nome que contenha `THERMAL_NAME_KEYWORDS` (`printer`, `mtp`, `pt-210`, `pos-58`, `xprinter`, `elgin`, `goojprt`, …). Devolve `null` quando nada casa.
- `THERMAL_NAME_KEYWORDS`
- `PAPER_SPECS`, `SPEED_PRESETS`
- Tipos: `BluetoothDevice`, `PaperSize`, `TextAlign`, `ImageProtocol`, `PrintSpeed`, `QrCorrection`, `ImageEncodeOptions`, `WriteOptions`, `ConnectOptions`, `PrinterClientOptions`, `EscPosBuilderOptions`, `ColumnsOptions`, `QrCodeOptions`, `SpeedTuning`, `PaperSpec`

---

## Arquitetura

```
App React Native / Expo
        │
        ▼
API TypeScript  (KukaPrinterClient, EscPosBuilder, permissões)
        │
        ▼
KukaEscPosModule          adaptador React Native fino
        │
        ▼
com.kukaprinter.escpos.core.*     Kotlin sem React Native
        ├── transporte SPP, discovery, regras de permissão
        ├── Base64 em Kotlin puro (API 24+; sem java.util.Base64)
        ├── raster ESC/POS (GS v 0 / ESC * 33), dithering, cache LRU
        └── adaptadores Android de Bluetooth + BitmapFactory
```

- `KukaEscPosEngine` é a fachada reutilizável. `KukaPrinterRuntime` liga o Bluetooth Android e o pipeline de bitmap.
- I/O Bluetooth e codificação de imagem usam executores separados, para que um connect travado não bloqueie o dithering.
- Testes: **Vitest** no TypeScript (`npm test`) e **JUnit 4** no núcleo Kotlin JVM puro (`android/src/test/java/com/kukaprinter/escpos/core`). O CI executa os dois em `ubuntu-latest` sem emulador.

---

## Solução de problemas

| Sintoma | O que tentar |
| --- | --- |
| `Native Android module "KukaEscPos" is not linked` | Você está no Expo Go ou em um bundler só de JS. Gere um Dev Client / prebuild / binário Android do RN CLI |
| `isAvailable()` é `false` no iOS | Esperado. Proteja com `Platform.OS === 'android'` |
| `connect()` devolve `false` | Confirme que a impressora está pareada, ligada, ao alcance, e que `BLUETOOTH_CONNECT` foi concedido no Android 12+ |
| Impressora ausente em `getPairedDevices()` | Pareie nas configurações do sistema (PINs comuns `0000` / `1234`) ou chame `discoverDevices(5000)` / `openBluetoothSettings()` |
| A imagem não sai com `gs_v_0` | Tente `protocol: 'esc_star'` |
| A imagem rasga ou falha em impressora lenta | Use `speed: 'normal'` ou `speed: 'safe'` |
| Texto acentuado sai com símbolos | Defina `codePage` como `CODE_PAGE_CP860` ou `CODE_PAGE_CP850`, ou `removeAccents: true` |
| Discovery não encontra nada no Android 12+ | Conceda `BLUETOOTH_SCAN`. A biblioteca define `neverForLocation`; alguns fabricantes ainda exigem Localização ligada |
| Discovery não encontra nada no Android 11- | Conceda `ACCESS_FINE_LOCATION` e ligue a Localização |
| O GPS do aplicativo quebrou depois do plugin | Confirme que a entrada `ACCESS_FINE_LOCATION` do aplicativo foi preservada (o plugin não limita uma declaração já existente) |

### Checklist com impressora física

1. Pareie a impressora nas configurações Bluetooth do Android antes do primeiro connect no aplicativo.
2. Imprima um recibo curto com `EscPosBuilder` antes de um logo, para confirmar a escrita SPP.
3. Mantenha o primeiro logo com `maxWidthPx` ≤ largura do papel e `align: 'center'`.
4. Se a impressora dormir entre trabalhos, passe `autoReconnectMac`.
5. Teste 58mm (`384 px`) e 80mm (`576 px`) se o produto envia os dois tamanhos.
6. Depois de mudar opções de imagem, chame `clearImageCache()` se precisar ignorar o LRU.

---

## App de exemplo e APK para teste

Um aplicativo completo em Expo / React Native usando **`@kuka-printer/escpos`** direto do npm (sem nenhum código nativo customizado) está disponível na pasta [`example/`](./example):

- **Baixar APK Android pronto para instalar:** [GitHub Releases (`demo-v1.1.0-rc.1`)](https://github.com/fmomoreira/kuka-printer-escpos/releases/tag/demo-v1.1.0-rc.1)
- Permite configurar **58mm ou 80mm**, buscar e auto-conectar na impressora Bluetooth, imprimir texto e imprimir fotos da **Galeria** ou da **Câmera**.

```bash
cd example
npm install
npx expo prebuild --platform android
npx expo run:android
```

---

## Como contribuir

Este projeto é open-source e feito para crescer com a comunidade. Veja [CONTRIBUTING.md](./CONTRIBUTING.md) para issues e pull requests.

Checagens locais:

```bash
npm ci
npm run typecheck
npm test
npm run build
npm pack --dry-run
```

---

## Licença

[MIT](./LICENSE) — livre para uso pessoal, comercial e educacional. Em homenagem ao grande **Kuka**.
