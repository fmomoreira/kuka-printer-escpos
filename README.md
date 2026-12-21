# @kuka-printer/escpos

[![npm version](https://img.shields.io/npm/v/@kuka-printer/escpos.svg)](https://www.npmjs.com/package/@kuka-printer/escpos)
[![license](https://img.shields.io/npm/l/@kuka-printer/escpos.svg)](./LICENSE)
[![platform](https://img.shields.io/badge/platform-Android%20(React%20Native%20%2F%20Expo)-3DDC84.svg)](https://github.com/fmomoreira/kuka-printer-escpos)

> **Em homenagem em vida ao meu pai, o grande Kuka.**

---

## Por que este projeto existe

Meu pai, **Kuka**, sempre foi uma grande fonte de inspiração de homem e exemplo de muita coisa boa na minha vida. Acredito que devemos **homenagear quem amamos em vida** — e este projeto nasceu para eternizar o nome dele em algo útil, aberto e duradouro.

Imprimir **imagens e logotipos** com nitidez e velocidade em impressoras térmicas Bluetooth **58mm padrão de mercado** no React Native sempre foi um problema real e difícil de resolver. Depois de finalmente vencer esse desafio na prática, em vez de pensar apenas em dinheiro, escolhi **compartilhar e retribuir à comunidade**.

Que este projeto permaneça **para sempre open-source**, que mais desenvolvedores contribuam para deixá-lo cada vez melhor, e que **muitos jovens possam usá-lo para construir soluções incríveis para empresas, bares, restaurantes, eventos e atendimento ao público em geral**!

---

## O que o `@kuka-printer/escpos` resolve

Uma biblioteca moderna, leve e testada em produção para **impressão térmica ESC/POS via Bluetooth** em **React Native** e **Expo** (Android), feita especialmente para **bobinas térmicas 58mm padrão de mercado** (e também compatível com **80mm**):

- **Impressão de imagens fácil de verdade (Base64 e Drawables)** — converte PNG, JPG e WebP nativamente em Kotlin (`BitmapFactory`) com recorte automático de bordas transparentes, fundo branco, **dithering Floyd-Steinberg** (fotos e logos nítidos em preto e branco) e cache em memória (`< 1 ms` nas impressões seguintes).
- **Centralização garantida em qualquer maquininha 58mm** — desenha o logo/imagem dentro de um canvas branco de largura exata do papel (`384 px` em 58mm / `576 px` em 80mm), evitando o clássico problema de impressoras que ignoram alinhamento central em gráficos.
- **Envio Bluetooth SPP/RFCOMM 100% puro em Kotlin** — sem injeção acidental de quebras de linha (`\n`) no meio dos dados binários da imagem, com fallback *insecure RFCOMM* para impressoras portáteis (`MTP-II`, `PT-210`, `POS-58`, `RPP02N`, `Xprinter`, `Elgin`, `Goojprt`, etc.).
- **Dois protocolos gráficos ESC/POS** — **`GS v 0`** (raster padrão) e **`ESC * 33`** (modo 24 pontos para modelos mais antigos).
- **Velocidade de caixa e bilheteria + Auto-reconexão** — perfis `turbo` (`1024 B / 2 ms`), `normal` (`512 B / 6 ms`) e `safe` (`256 B / 15 ms`), busca ativa de impressoras próximas (*Discovery*) e reconexão automática com retentativa silenciosa quando a impressora entra em *standby*.
- **`EscPosBuilder` fluente sem dependências externas** — recibos, comandas, colunas alinhadas (`item` / `valor`), quebra automática de linha, acentos em português (`CP1252` + modo ASCII seguro), **QR Code nativo** (`GS ( k`), código de barras `CODE128`, guilhotina, bip e gaveta de dinheiro.

---

## Instalação

```bash
npm install @kuka-printer/escpos
```

### Expo (Prebuild / Dev Client / EAS Build)

Adicione o plugin no seu `app.json` (ele configura automaticamente as permissões Bluetooth do Android 12+ e legado no `AndroidManifest.xml`):

```json
{
  "expo": {
    "plugins": ["@kuka-printer/escpos"]
  }
}
```

Depois gere o build nativo Android:

```bash
npx expo prebuild --platform android
npx expo run:android
```

> **Importante:** Por usar Bluetooth Classic nativo em Kotlin, o pacote funciona em **Expo Dev Client / Prebuild / EAS Build** e **React Native CLI**, mas não roda no app genérico **Expo Go**.

### React Native CLI (Bare)

O *Autolinking* do React Native já vincula o módulo Kotlin e mescla as permissões Bluetooth automaticamente. Basta compilar o Android:

```bash
npx react-native run-android
```

---

## Exemplo Rápido

### 1. Pedir permissão, buscar e conectar na impressora 58mm

```ts
import { KukaPrinter } from '@kuka-printer/escpos';

// 1. Solicita permissões Bluetooth (Android 12+ e anteriores)
const granted = await KukaPrinter.requestPermissions();

// 2. Lista impressoras já pareadas no aparelho
const paired = await KukaPrinter.getPairedDevices();

// (Opcional) Busca impressoras próximas ainda não pareadas (5s)
const nearby = await KukaPrinter.discoverDevices(5000);

// 3. Conecta pelo endereço MAC (ou detecta automaticamente uma impressora térmica)
const printer = KukaPrinter.guessThermalPrinter(paired) ?? paired[0];
if (printer) {
  await KukaPrinter.connect(printer.mac);
}
```

### 2. Imprimir comprovante completo com Logo centralizado (Base64) e QR Code

```ts
import { EscPosBuilder, KukaPrinter } from '@kuka-printer/escpos';

// Converte o logo 1 vez (fica em cache na memória nativa Kotlin!)
const logoBytes = await KukaPrinter.encodeImageBase64(logoBase64, {
  paper: '58mm',
  maxWidthPx: 224,
  align: 'center', // Centralizado de verdade em qualquer 58mm (canvas 384px)
  dithering: true,
  protocol: 'gs_v_0', // ou 'esc_star'
});

const cupom = new EscPosBuilder({ paper: '58mm', removeAccents: false })
  .init()
  .raw(logoBytes)
  .align('center')
  .bold(true)
  .size(1, 2)
  .line('MEU RESTAURANTE')
  .resetStyle()
  .hr('=')
  .columns('2x Refrigerante Lata', 'R$ 12,00')
  .columns('1x Prato Self-Service', 'R$ 34,90')
  .hr('-')
  .columns('TOTAL', 'R$ 46,90', { bold: true, heightMult: 2 })
  .hr('=')
  .qrcode('PEDIDO-2026-0001', { size: 5 })
  .align('center')
  .line('Obrigado pela preferencia!')
  .feed(4);

// Envia em modo Turbo com auto-reconexão caso a maquininha tenha entrado em standby
await KukaPrinter.printBuilder(cupom, {
  speed: 'turbo',
  autoReconnectMac: savedPrinterMac,
});
```

### 3. Imprimir uma foto/imagem Base64 em 1 chamada

```ts
await KukaPrinter.printImageBase64(fotoBase64, {
  paper: '58mm',
  maxWidthPx: 384,
  align: 'center',
  dithering: true,
  speed: 'turbo',
  autoReconnectMac: savedPrinterMac,
});
```

### 4. Imprimir um Logo empacotado nos drawables do Android

Coloque o PNG em `android/app/src/main/res/drawable-nodpi/meu_logo.png`:

```ts
const logoBytes = await KukaPrinter.encodeDrawable('meu_logo', {
  paper: '58mm',
  maxWidthPx: 224,
  align: 'center',
});
```

---

## Dicas para Maquininhas 58mm

| Situação | Como resolver |
| --- | --- |
| A impressora não desenha a imagem em `gs_v_0` | Troque para `protocol: 'esc_star'` (modo 24 pontos, máxima compatibilidade). |
| A imagem corta no meio em uma impressora mais lenta | Troque `speed: 'normal'` ou `speed: 'safe'`. |
| Palavras com acento saem com símbolos estranhos | Use `new EscPosBuilder({ removeAccents: true })`. |
| Impressora nova não aparece em `getPairedDevices()` | Use `KukaPrinter.discoverDevices(5000)` ou `KukaPrinter.openBluetoothSettings()` (PIN comum: `0000` ou `1234`). |

---

## Como Contribuir

Este projeto é **open-source para sempre** e feito para crescer com a comunidade!
Veja [CONTRIBUTING.md](./CONTRIBUTING.md) para abrir *Issues*, sugerir suporte a novos modelos de impressoras, adicionar suporte iOS/BLE ou enviar *Pull Requests*.

---

## Licença

[MIT](./LICENSE) — Livre para uso pessoal, comercial e educacional. Em homenagem ao grande **Kuka**.
