# Contribuindo com `@kuka-printer/escpos`

Obrigado por ajudar a melhorar este projeto open-source em homenagem ao **Kuka**!

## Como começar

```bash
git clone https://github.com/fmomoreira/kuka-printer-escpos.git
cd kuka-printer-escpos
npm install
npm run typecheck
npm test
npm run build
```

## Ideias de contribuições bem-vindas

- Testes e ajustes finos em diferentes modelos de impressoras térmicas 58mm e 80mm.
- Suporte a impressão via USB OTG, TCP/IP (rede/Wi-Fi) e Bluetooth Low Energy (BLE) para iOS.
- Novos helpers de layout no `EscPosBuilder` (tabelas, cupons fiscais/não fiscais, etiquetas).
- Exemplos prontos para bares, restaurantes, delivery e bilheteria.

## Fluxo de Pull Request

1. Faça um *fork* do repositório e crie uma branch (`git checkout -b feat/minha-melhoria`).
2. Adicione ou atualize testes unitários quando alterar o `EscPosBuilder` ou o `KukaPrinterClient`.
3. Garanta que `npm run typecheck`, `npm test` e `npm run build` passem sem erros.
4. Abra o *Pull Request* descrevendo claramente o que foi melhorado e, se possível, o modelo da impressora testada.
