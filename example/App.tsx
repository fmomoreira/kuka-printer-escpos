import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as ImagePicker from 'expo-image-picker';
import * as SecureStore from 'expo-secure-store';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  EscPosBuilder,
  KukaPrinter,
  KukaPrinterError,
  PAPER_SPECS,
  guessThermalPrinter,
  requestBluetoothPermissions,
  type BluetoothDevice,
  type ImageProtocol,
  type PaperSize,
  type PrintSpeed,
  type TextAlign,
} from '@kuka-printer/escpos';

const STORE_PRINTER_KEY = 'kuka.demo.saved_printer.v1';
const STORE_PAPER_KEY = 'kuka.demo.paper_size.v1';

interface SavedPrinter {
  name: string;
  mac: string;
}

interface SelectedPhoto {
  uri: string;
  base64: string;
  width: number;
  height: number;
}

const C = {
  bg: '#F4F6F5',
  card: '#FFFFFF',
  primary: '#0F766E',
  primaryDark: '#115E59',
  primarySoft: '#CCFBF1',
  text: '#111827',
  muted: '#4B5563',
  border: '#E5E7EB',
  danger: '#B91C1C',
  amber: '#B45309',
  amberBg: '#FEF3C7',
  green: '#15803D',
  greenBg: '#DCFCE7',
};

function formatError(err: unknown): string {
  if (err instanceof KukaPrinterError) {
    return `[${err.code}] ${err.message}`;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

function DemoScreen() {
  // Conexão Bluetooth
  const [connected, setConnected] = useState(false);
  const [autoConnecting, setAutoConnecting] = useState(false);
  const [savedPrinter, setSavedPrinter] = useState<SavedPrinter | null>(null);
  const [printerModalOpen, setPrinterModalOpen] = useState(false);
  const [pairedDevices, setPairedDevices] = useState<BluetoothDevice[]>([]);
  const [nearbyDevices, setNearbyDevices] = useState<BluetoothDevice[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [connectingMac, setConnectingMac] = useState<string | null>(null);
  const [btHint, setBtHint] = useState<string | null>(null);

  // Configurações 58mm / 80mm e protocolo
  const [paper, setPaper] = useState<PaperSize>('58mm');
  const [protocol, setProtocol] = useState<ImageProtocol>('gs_v_0');
  const [speed, setSpeed] = useState<PrintSpeed>('turbo');
  const [dithering, setDithering] = useState(true);
  const [removeAccents, setRemoveAccents] = useState(false);

  // Texto
  const [textValue, setTextValue] = useState(
    'Teste @kuka-printer/escpos!\nImpressão térmica funcionando.',
  );
  const [textAlign, setTextAlign] = useState<TextAlign>('left');
  const [textBold, setTextBold] = useState(false);
  const [textLarge, setTextLarge] = useState(false);

  // Imagem (Galeria ou Câmera)
  const [photo, setPhoto] = useState<SelectedPhoto | null>(null);
  const [photoScalePct, setPhotoScalePct] = useState<50 | 75 | 100>(100);
  const [photoAlign, setPhotoAlign] = useState<TextAlign>('center');

  // Estado de impressão
  const [printing, setPrinting] = useState(false);
  const [lastFeedback, setLastFeedback] = useState<string | null>(null);

  const savedPrinterRef = useRef<SavedPrinter | null>(null);
  savedPrinterRef.current = savedPrinter;
  const printingRef = useRef(false);

  const syncConnection = useCallback(async () => {
    const ok = await KukaPrinter.isConnected();
    setConnected(ok);
    return ok;
  }, []);

  const tryAutoConnect = useCallback(async (knownSaved?: SavedPrinter | null) => {
    if (!KukaPrinter.isAvailable()) return false;
    setAutoConnecting(true);
    try {
      if (await KukaPrinter.isConnected()) {
        setConnected(true);
        return true;
      }

      const granted = await requestBluetoothPermissions();
      if (!granted) return false;
      const enabled = await KukaPrinter.isBluetoothEnabled();
      if (!enabled) return false;

      const target = knownSaved ?? savedPrinterRef.current;
      if (target) {
        const ok = await KukaPrinter.connect(target.mac);
        setConnected(ok);
        return ok;
      }

      // Primeira abertura: tenta achar automaticamente uma impressora já pareada
      const paired = await KukaPrinter.getPairedDevices();
      const guessed = guessThermalPrinter(paired);
      if (guessed) {
        const ok = await KukaPrinter.connect(guessed.mac);
        if (ok) {
          const next = { name: guessed.name, mac: guessed.mac };
          setSavedPrinter(next);
          await SecureStore.setItemAsync(STORE_PRINTER_KEY, JSON.stringify(next));
          setConnected(true);
          return true;
        }
      }
      return false;
    } catch {
      return false;
    } finally {
      setAutoConnecting(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [rawPrinter, rawPaper] = await Promise.all([
          SecureStore.getItemAsync(STORE_PRINTER_KEY),
          SecureStore.getItemAsync(STORE_PAPER_KEY),
        ]);
        if (!alive) return;
        if (rawPaper === '58mm' || rawPaper === '80mm') {
          setPaper(rawPaper);
        }
        let parsed: SavedPrinter | null = null;
        if (rawPrinter) {
          const obj = JSON.parse(rawPrinter) as Partial<SavedPrinter>;
          if (obj.mac) {
            parsed = { name: obj.name ?? '', mac: obj.mac };
            setSavedPrinter(parsed);
          }
        }
        await tryAutoConnect(parsed);
      } catch {
        // Ignora erro de leitura inicial
      }
    })();

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !printingRef.current) {
        void tryAutoConnect();
      }
    });

    return () => {
      alive = false;
      sub.remove();
    };
  }, [tryAutoConnect]);

  async function selectPaper(next: PaperSize) {
    setPaper(next);
    try {
      await SecureStore.setItemAsync(STORE_PAPER_KEY, next);
    } catch {
      // Ignora
    }
  }

  const loadDevices = useCallback(async () => {
    setLoadingDevices(true);
    setBtHint(null);
    try {
      const granted = await requestBluetoothPermissions();
      if (!granted) {
        setBtHint('Permissão de Bluetooth negada. Autorize nas configurações do celular.');
        setPairedDevices([]);
        return;
      }
      const enabled = await KukaPrinter.isBluetoothEnabled();
      if (!enabled) {
        setBtHint('Bluetooth desligado. Ligue o Bluetooth e toque em Atualizar.');
        setPairedDevices([]);
        return;
      }
      await syncConnection();
      const list = await KukaPrinter.getPairedDevices();
      setPairedDevices(list);
      if (list.length === 0) {
        setBtHint('Nenhuma impressora pareada. Use "Buscar novas" ou "Config. BT".');
      }
    } catch (err) {
      setBtHint(formatError(err));
    } finally {
      setLoadingDevices(false);
    }
  }, [syncConnection]);

  function openPrinterModal() {
    setNearbyDevices([]);
    setPrinterModalOpen(true);
    void loadDevices();
  }

  async function handleDiscover() {
    setDiscovering(true);
    setBtHint('Buscando impressoras próximas (5s)...');
    try {
      const found = await KukaPrinter.discoverDevices(5000);
      const pairedMacs = new Set(pairedDevices.map((d) => d.mac));
      const newOnes = found.filter((d) => !d.bonded && !pairedMacs.has(d.mac));
      setNearbyDevices(newOnes);
      setBtHint(
        newOnes.length === 0
          ? 'Nenhum dispositivo novo encontrado por perto.'
          : `${newOnes.length} dispositivo(s) encontrado(s). Toque em Conectar.`,
      );
    } catch (err) {
      setBtHint(formatError(err));
    } finally {
      setDiscovering(false);
    }
  }

  async function handleConnectDevice(device: BluetoothDevice) {
    setConnectingMac(device.mac);
    setBtHint(`Conectando em ${device.name || device.mac}...`);
    try {
      const ok = await KukaPrinter.connect(device.mac, { force: true });
      if (ok) {
        const next: SavedPrinter = { name: device.name, mac: device.mac };
        setSavedPrinter(next);
        setConnected(true);
        await SecureStore.setItemAsync(STORE_PRINTER_KEY, JSON.stringify(next));
        setBtHint(`Conectado em ${device.name || device.mac}!`);
        const refreshed = await KukaPrinter.getPairedDevices();
        setPairedDevices(refreshed);
        setNearbyDevices((prev) => prev.filter((d) => d.mac !== device.mac));
      } else {
        setConnected(false);
        setBtHint('Falha ao conectar. Verifique se a impressora está ligada e próxima.');
      }
    } catch (err) {
      setConnected(false);
      setBtHint(formatError(err));
    } finally {
      setConnectingMac(null);
    }
  }

  async function handleDisconnect() {
    await KukaPrinter.disconnect();
    setConnected(false);
    setBtHint('Impressora desconectada.');
  }

  async function ensurePrinterReady(): Promise<boolean> {
    if (!KukaPrinter.isAvailable()) {
      Alert.alert(
        'Módulo nativo indisponível',
        'Rode em um build nativo Android (Expo Dev Client / APK). Não funciona no Expo Go.',
      );
      return false;
    }

    let ok = await syncConnection();
    if (!ok && savedPrinterRef.current) {
      ok = await tryAutoConnect();
    }
    if (!ok) {
      openPrinterModal();
      return false;
    }
    return true;
  }

  function computePhotoWidthPx(): number {
    const paperPx = PAPER_SPECS[paper].widthPx;
    const raw = Math.round((paperPx * photoScalePct) / 100);
    return Math.max(64, Math.floor(raw / 8) * 8);
  }

  async function handlePickFromGallery() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permissão necessária', 'Autorize o acesso à galeria para escolher uma foto.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      base64: true,
      quality: 0.85,
    });

    if (result.canceled || !result.assets[0]?.base64) return;
    const asset = result.assets[0];
    setPhoto({
      uri: asset.uri,
      base64: asset.base64!,
      width: asset.width,
      height: asset.height,
    });
    setLastFeedback(null);
  }

  async function handleTakePhoto() {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permissão necessária', 'Autorize o acesso à câmera para tirar uma foto.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      base64: true,
      quality: 0.85,
    });

    if (result.canceled || !result.assets[0]?.base64) return;
    const asset = result.assets[0];
    setPhoto({
      uri: asset.uri,
      base64: asset.base64!,
      width: asset.width,
      height: asset.height,
    });
    setLastFeedback(null);
  }

  async function runPrintJob(label: string, job: () => Promise<boolean>) {
    if (printingRef.current) return;
    const ready = await ensurePrinterReady();
    if (!ready) return;

    printingRef.current = true;
    setPrinting(true);
    setLastFeedback(null);
    const t0 = Date.now();

    try {
      const ok = await job();
      await syncConnection();
      const secs = ((Date.now() - t0) / 1000).toFixed(2);
      if (ok) {
        setLastFeedback(`${label} impresso em ${secs}s (${paper} · ${speed})`);
      } else {
        Alert.alert(
          'Falha ao imprimir',
          'Não foi possível enviar para a impressora. Confira se ela está ligada e com papel.',
        );
      }
    } catch (err) {
      Alert.alert('Erro na impressão', formatError(err));
    } finally {
      printingRef.current = false;
      setPrinting(false);
    }
  }

  async function handlePrintTest() {
    await runPrintJob('Teste', async () => {
      const spec = PAPER_SPECS[paper];
      const builder = new EscPosBuilder({ paper, removeAccents })
        .init()
        .align('center')
        .bold(true)
        .size(1, 2)
        .line('KUKA PRINTER DEMO')
        .resetStyle()
        .hr('=')
        .columns('Biblioteca:', '@kuka-printer/escpos')
        .columns('Papel:', `${paper} (${spec.cols} cols)`)
        .columns('Largura px:', `${spec.widthPx} px`)
        .columns('Protocolo:', protocol)
        .columns('Velocidade:', speed)
        .hr('-')
        .align('center')
        .line('Acentos: áéíóú ãõ ç ÁÉÍÓÚ')
        .qrcode('https://github.com/fmomoreira/kuka-printer-escpos', { size: 5 })
        .align('center')
        .bold(true)
        .line('Homenagem ao grande Kuka!')
        .feed(4);

      return KukaPrinter.printBuilder(builder, {
        speed,
        autoReconnectMac: savedPrinterRef.current?.mac,
      });
    });
  }

  async function handlePrintText() {
    if (!textValue.trim()) {
      Alert.alert('Texto vazio', 'Digite algum texto antes de imprimir.');
      return;
    }

    await runPrintJob('Texto', async () => {
      const builder = new EscPosBuilder({ paper, removeAccents })
        .init()
        .align(textAlign)
        .bold(textBold)
        .size(textLarge ? 2 : 1, textLarge ? 2 : 1)
        .text(textValue)
        .resetStyle()
        .feed(4);

      return KukaPrinter.printBuilder(builder, {
        speed,
        autoReconnectMac: savedPrinterRef.current?.mac,
      });
    });
  }

  async function handlePrintPhotoOnly() {
    if (!photo) {
      Alert.alert('Sem imagem', 'Escolha uma foto da galeria ou tire uma foto primeiro.');
      return;
    }

    await runPrintJob('Foto', async () => {
      return KukaPrinter.printImageBase64(photo.base64, {
        paper,
        maxWidthPx: computePhotoWidthPx(),
        align: photoAlign,
        dithering,
        protocol,
        speed,
        feedLines: 4,
        autoReconnectMac: savedPrinterRef.current?.mac,
      });
    });
  }

  async function handlePrintTextAndPhoto() {
    if (!textValue.trim() && !photo) {
      Alert.alert('Nada para imprimir', 'Digite um texto ou selecione uma foto.');
      return;
    }

    await runPrintJob('Texto + Foto', async () => {
      const builder = new EscPosBuilder({ paper, removeAccents }).init();

      if (textValue.trim()) {
        builder
          .align(textAlign)
          .bold(textBold)
          .size(textLarge ? 2 : 1, textLarge ? 2 : 1)
          .text(textValue)
          .resetStyle()
          .line('');
      }

      if (photo) {
        const rasterBytes = await KukaPrinter.encodeImageBase64(photo.base64, {
          paper,
          maxWidthPx: computePhotoWidthPx(),
          align: photoAlign,
          dithering,
          protocol,
          speed,
        });
        builder.raw(rasterBytes);
      }

      builder.feed(4);

      return KukaPrinter.printBuilder(builder, {
        speed,
        autoReconnectMac: savedPrinterRef.current?.mac,
      });
    });
  }

  const paperSpec = PAPER_SPECS[paper];
  const photoKb = photo ? (photo.base64.length / 1024).toFixed(1) : null;

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.titleRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.appTitle}>Kuka Printer Demo</Text>
            <Text style={styles.appSub}>
              @kuka-printer/escpos · {paper} ({paperSpec.cols} cols · {paperSpec.widthPx}px)
            </Text>
          </View>
          <Pressable
            style={[styles.testPill, printing && styles.disabled]}
            onPress={() => void handlePrintTest()}
            disabled={printing}
          >
            <Text style={styles.testPillText}>Teste</Text>
          </Pressable>
        </View>

        {/* Barra de conexão Bluetooth */}
        <Pressable
          style={[
            styles.btBar,
            connected ? styles.btBarConnected : styles.btBarDisconnected,
          ]}
          onPress={openPrinterModal}
        >
          {autoConnecting ? (
            <ActivityIndicator size="small" color={C.primary} />
          ) : (
            <View
              style={[
                styles.dot,
                { backgroundColor: connected ? C.green : C.amber },
              ]}
            />
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.btBarTitle} numberOfLines={1}>
              {connected
                ? `Conectada: ${savedPrinter?.name || 'Impressora Bluetooth'}`
                : autoConnecting
                  ? 'Reconectando na impressora padrão...'
                  : savedPrinter
                    ? `Offline: ${savedPrinter.name || savedPrinter.mac}`
                    : 'Nenhuma impressora conectada'}
            </Text>
            <Text style={styles.btBarSub}>
              {connected
                ? `${savedPrinter?.mac ?? ''} · Toque para trocar ou testar`
                : 'Toque aqui para buscar e conectar via Bluetooth'}
            </Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>

        {lastFeedback ? (
          <View style={styles.feedbackBox}>
            <Text style={styles.feedbackText}>✓ {lastFeedback}</Text>
          </View>
        ) : null}

        {/* Card 1: Configuração 58mm / 80mm */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>1. Largura da Bobina e Ajustes</Text>

          <View style={styles.rowGap}>
            {(['58mm', '80mm'] as PaperSize[]).map((size) => {
              const active = paper === size;
              const spec = PAPER_SPECS[size];
              return (
                <Pressable
                  key={size}
                  style={[styles.paperBtn, active && styles.paperBtnActive]}
                  onPress={() => void selectPaper(size)}
                >
                  <Text
                    style={[
                      styles.paperBtnTitle,
                      active && styles.paperBtnTitleActive,
                    ]}
                  >
                    {size}
                  </Text>
                  <Text
                    style={[
                      styles.paperBtnSub,
                      active && styles.paperBtnSubActive,
                    ]}
                  >
                    {spec.cols} colunas · {spec.widthPx}px
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.fieldLabel}>Protocolo gráfico</Text>
          <View style={styles.rowGap}>
            {(
              [
                { id: 'gs_v_0', label: 'GS v 0 (Padrão)' },
                { id: 'esc_star', label: 'ESC * (24 pts)' },
              ] as const
            ).map((opt) => (
              <Pressable
                key={opt.id}
                style={[styles.chip, protocol === opt.id && styles.chipActive]}
                onPress={() => setProtocol(opt.id)}
              >
                <Text
                  style={[
                    styles.chipText,
                    protocol === opt.id && styles.chipTextActive,
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.fieldLabel}>Velocidade Bluetooth</Text>
          <View style={styles.rowGap}>
            {(
              [
                { id: 'turbo', label: 'Turbo' },
                { id: 'normal', label: 'Normal' },
                { id: 'safe', label: 'Seguro' },
              ] as const
            ).map((opt) => (
              <Pressable
                key={opt.id}
                style={[styles.chip, speed === opt.id && styles.chipActive]}
                onPress={() => setSpeed(opt.id)}
              >
                <Text
                  style={[
                    styles.chipText,
                    speed === opt.id && styles.chipTextActive,
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.switchLabel}>Modo Foto (Dithering)</Text>
              <Text style={styles.switchSub}>
                Pontilhado Floyd-Steinberg para fotos e logos coloridos
              </Text>
            </View>
            <Switch
              value={dithering}
              onValueChange={setDithering}
              trackColor={{ true: C.primary, false: C.border }}
              thumbColor="#fff"
            />
          </View>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.switchLabel}>Remover acentos (ASCII)</Text>
              <Text style={styles.switchSub}>
                Ative apenas se a impressora trocar acentos por símbolos
              </Text>
            </View>
            <Switch
              value={removeAccents}
              onValueChange={setRemoveAccents}
              trackColor={{ true: C.primary, false: C.border }}
              thumbColor="#fff"
            />
          </View>
        </View>

        {/* Card 2: Imprimir Texto */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardTitle}>2. Imprimir Texto</Text>
            {textValue.length > 0 ? (
              <Pressable onPress={() => setTextValue('')}>
                <Text style={styles.clearLink}>Limpar</Text>
              </Pressable>
            ) : null}
          </View>

          <TextInput
            style={styles.textInput}
            multiline
            value={textValue}
            onChangeText={setTextValue}
            placeholder="Digite o texto para imprimir..."
            placeholderTextColor="#9CA3AF"
            textAlignVertical="top"
          />

          <View style={styles.rowWrap}>
            {(
              [
                { id: 'left', label: 'Esq.' },
                { id: 'center', label: 'Centro' },
                { id: 'right', label: 'Dir.' },
              ] as const
            ).map((opt) => (
              <Pressable
                key={opt.id}
                style={[styles.smallChip, textAlign === opt.id && styles.chipActive]}
                onPress={() => setTextAlign(opt.id)}
              >
                <Text
                  style={[
                    styles.chipText,
                    textAlign === opt.id && styles.chipTextActive,
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            ))}

            <Pressable
              style={[styles.smallChip, textBold && styles.chipActive]}
              onPress={() => setTextBold((v) => !v)}
            >
              <Text style={[styles.chipText, textBold && styles.chipTextActive]}>
                Negrito
              </Text>
            </Pressable>

            <Pressable
              style={[styles.smallChip, textLarge && styles.chipActive]}
              onPress={() => setTextLarge((v) => !v)}
            >
              <Text style={[styles.chipText, textLarge && styles.chipTextActive]}>
                Grande 2x
              </Text>
            </Pressable>
          </View>

          <Pressable
            style={[styles.primaryBtn, printing && styles.disabled]}
            onPress={() => void handlePrintText()}
            disabled={printing}
          >
            {printing ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryBtnText}>Imprimir Texto ({paper})</Text>
            )}
          </Pressable>
        </View>

        {/* Card 3: Foto da Galeria ou Câmera */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardTitle}>3. Foto (Galeria ou Câmera)</Text>
            {photo ? (
              <Pressable onPress={() => setPhoto(null)}>
                <Text style={styles.clearLink}>Remover</Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.rowGap}>
            <Pressable
              style={styles.secondaryBtn}
              onPress={() => void handlePickFromGallery()}
              disabled={printing}
            >
              <Text style={styles.secondaryBtnText}>🖼 Galeria</Text>
            </Pressable>
            <Pressable
              style={styles.secondaryBtn}
              onPress={() => void handleTakePhoto()}
              disabled={printing}
            >
              <Text style={styles.secondaryBtnText}>📷 Tirar Foto</Text>
            </Pressable>
          </View>

          {photo ? (
            <>
              <View style={styles.previewWrap}>
                <Image
                  source={{ uri: photo.uri }}
                  style={styles.previewImage}
                  resizeMode="contain"
                />
                <Text style={styles.previewMeta}>
                  {photo.width}×{photo.height} · Base64: {photoKb} KB · Impressão:{' '}
                  {computePhotoWidthPx()}px ({paper})
                </Text>
              </View>

              <Text style={styles.fieldLabel}>Largura da foto na bobina</Text>
              <View style={styles.rowGap}>
                {([50, 75, 100] as const).map((pct) => (
                  <Pressable
                    key={pct}
                    style={[
                      styles.chip,
                      photoScalePct === pct && styles.chipActive,
                    ]}
                    onPress={() => setPhotoScalePct(pct)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        photoScalePct === pct && styles.chipTextActive,
                      ]}
                    >
                      {pct}%
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.fieldLabel}>Alinhamento da foto</Text>
              <View style={styles.rowGap}>
                {(
                  [
                    { id: 'left', label: 'Esquerda' },
                    { id: 'center', label: 'Centro' },
                    { id: 'right', label: 'Direita' },
                  ] as const
                ).map((opt) => (
                  <Pressable
                    key={opt.id}
                    style={[
                      styles.chip,
                      photoAlign === opt.id && styles.chipActive,
                    ]}
                    onPress={() => setPhotoAlign(opt.id)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        photoAlign === opt.id && styles.chipTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Pressable
                style={[styles.primaryBtn, printing && styles.disabled]}
                onPress={() => void handlePrintPhotoOnly()}
                disabled={printing}
              >
                {printing ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.primaryBtnText}>
                    Imprimir Foto ({computePhotoWidthPx()}px)
                  </Text>
                )}
              </Pressable>

              <Pressable
                style={[styles.outlinePrimaryBtn, printing && styles.disabled]}
                onPress={() => void handlePrintTextAndPhoto()}
                disabled={printing}
              >
                <Text style={styles.outlinePrimaryBtnText}>
                  Imprimir Texto + Foto Juntos
                </Text>
              </Pressable>
            </>
          ) : (
            <Text style={styles.emptyPhotoHint}>
              Selecione uma imagem da galeria ou tire uma foto agora para imprimir na bobina {paper}.
            </Text>
          )}
        </View>
      </ScrollView>

      {/* Modal de seleção Bluetooth */}
      <Modal
        visible={printerModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPrinterModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.modalTitle}>Impressoras Bluetooth</Text>
              <Pressable onPress={() => setPrinterModalOpen(false)} hitSlop={10}>
                <Text style={styles.clearLink}>Fechar</Text>
              </Pressable>
            </View>

            {connected && savedPrinter ? (
              <View style={styles.connectedCard}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.connectedTitle}>
                    {savedPrinter.name || 'Impressora Conectada'}
                  </Text>
                  <Text style={styles.connectedSub}>{savedPrinter.mac}</Text>
                </View>
                <Pressable
                  style={styles.disconnectBtn}
                  onPress={() => void handleDisconnect()}
                >
                  <Text style={styles.disconnectBtnText}>Desconectar</Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.rowGap}>
              <Pressable
                style={[styles.smallActionBtn, discovering && styles.disabled]}
                onPress={() => void handleDiscover()}
                disabled={discovering || loadingDevices}
              >
                {discovering ? (
                  <ActivityIndicator size="small" color={C.primary} />
                ) : (
                  <Text style={styles.smallActionBtnText}>Buscar novas</Text>
                )}
              </Pressable>
              <Pressable
                style={styles.smallActionBtn}
                onPress={() => void loadDevices()}
                disabled={loadingDevices}
              >
                <Text style={styles.smallActionBtnText}>Atualizar</Text>
              </Pressable>
              <Pressable
                style={styles.smallActionBtn}
                onPress={() => void KukaPrinter.openBluetoothSettings()}
              >
                <Text style={styles.smallActionBtnText}>Config. BT</Text>
              </Pressable>
            </View>

            {btHint ? <Text style={styles.btHintText}>{btHint}</Text> : null}

            <ScrollView
              style={styles.deviceScroll}
              contentContainerStyle={{ gap: 8 }}
            >
              {loadingDevices ? (
                <ActivityIndicator color={C.primary} style={{ marginVertical: 20 }} />
              ) : (
                <>
                  {pairedDevices.length > 0 ? (
                    <Text style={styles.fieldLabel}>Pareadas no aparelho</Text>
                  ) : null}
                  {pairedDevices.map((d) => {
                    const isCurrent = connected && savedPrinter?.mac === d.mac;
                    const busy = connectingMac === d.mac;
                    return (
                      <View
                        key={d.mac}
                        style={[
                          styles.deviceRow,
                          isCurrent && styles.deviceRowActive,
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.deviceName} numberOfLines={1}>
                            {d.name || 'Sem nome'}
                          </Text>
                          <Text style={styles.deviceMac}>{d.mac}</Text>
                        </View>
                        {busy ? (
                          <ActivityIndicator color={C.primary} />
                        ) : isCurrent ? (
                          <Text style={styles.activeBadge}>Ativa</Text>
                        ) : (
                          <Pressable
                            style={styles.connectBtn}
                            disabled={connectingMac !== null}
                            onPress={() => void handleConnectDevice(d)}
                          >
                            <Text style={styles.connectBtnText}>Conectar</Text>
                          </Pressable>
                        )}
                      </View>
                    );
                  })}

                  {nearbyDevices.length > 0 ? (
                    <Text style={[styles.fieldLabel, { marginTop: 8 }]}>
                      Encontradas por perto (toque para parear)
                    </Text>
                  ) : null}
                  {nearbyDevices.map((d) => {
                    const busy = connectingMac === d.mac;
                    return (
                      <View key={d.mac} style={styles.deviceRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.deviceName} numberOfLines={1}>
                            {d.name || 'Sem nome'}
                          </Text>
                          <Text style={styles.deviceMac}>{d.mac}</Text>
                        </View>
                        {busy ? (
                          <ActivityIndicator color={C.primary} />
                        ) : (
                          <Pressable
                            style={styles.connectBtn}
                            disabled={connectingMac !== null}
                            onPress={() => void handleConnectDevice(d)}
                          >
                            <Text style={styles.connectBtnText}>Parear</Text>
                          </Pressable>
                        )}
                      </View>
                    );
                  })}
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <DemoScreen />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  scroll: { padding: 16, gap: 14, paddingBottom: 40 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  appTitle: { fontSize: 22, fontWeight: '800', color: C.text },
  appSub: { fontSize: 12.5, color: C.muted, marginTop: 2 },
  testPill: {
    backgroundColor: C.primary,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  testPillText: { color: '#fff', fontWeight: '700', fontSize: 13 },

  btBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
  },
  btBarConnected: { backgroundColor: C.greenBg, borderColor: '#86EFAC' },
  btBarDisconnected: { backgroundColor: C.amberBg, borderColor: '#FCD34D' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  btBarTitle: { fontSize: 14, fontWeight: '700', color: C.text },
  btBarSub: { fontSize: 12, color: C.muted, marginTop: 1 },
  chevron: { fontSize: 22, color: C.muted, fontWeight: '700' },

  feedbackBox: {
    backgroundColor: C.greenBg,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  feedbackText: { color: C.green, fontWeight: '700', fontSize: 13 },

  card: {
    backgroundColor: C.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
    padding: 15,
    gap: 10,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardTitle: { fontSize: 16, fontWeight: '800', color: C.text },
  clearLink: { color: C.primary, fontWeight: '700', fontSize: 13 },

  rowGap: { flexDirection: 'row', gap: 8 },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },

  paperBtn: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: C.border,
    backgroundColor: C.bg,
    paddingVertical: 12,
    alignItems: 'center',
  },
  paperBtnActive: {
    backgroundColor: C.primary,
    borderColor: C.primary,
  },
  paperBtnTitle: { fontSize: 18, fontWeight: '800', color: C.text },
  paperBtnTitleActive: { color: '#fff' },
  paperBtnSub: { fontSize: 11.5, color: C.muted, marginTop: 2 },
  paperBtnSubActive: { color: C.primarySoft },

  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: C.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  chip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.bg,
    alignItems: 'center',
  },
  smallChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.bg,
  },
  chipActive: { backgroundColor: C.primary, borderColor: C.primary },
  chipText: { fontSize: 13, fontWeight: '700', color: C.text },
  chipTextActive: { color: '#fff' },

  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 2,
  },
  switchLabel: { fontSize: 14, fontWeight: '700', color: C.text },
  switchSub: { fontSize: 12, color: C.muted, marginTop: 1 },

  textInput: {
    minHeight: 92,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.bg,
    padding: 12,
    fontSize: 15,
    color: C.text,
  },

  primaryBtn: {
    backgroundColor: C.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  outlinePrimaryBtn: {
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: C.primary,
    paddingVertical: 13,
    alignItems: 'center',
  },
  outlinePrimaryBtnText: { color: C.primary, fontWeight: '800', fontSize: 14 },

  secondaryBtn: {
    flex: 1,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  secondaryBtnText: { fontSize: 14, fontWeight: '700', color: C.text },

  previewWrap: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.bg,
    padding: 10,
    alignItems: 'center',
    gap: 6,
  },
  previewImage: { width: '100%', height: 200, borderRadius: 8 },
  previewMeta: { fontSize: 12, color: C.muted, textAlign: 'center' },
  emptyPhotoHint: {
    fontSize: 13,
    color: C.muted,
    textAlign: 'center',
    paddingVertical: 8,
  },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: C.card,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 18,
    paddingBottom: 28,
    gap: 12,
    maxHeight: '84%',
  },
  modalTitle: { fontSize: 18, fontWeight: '800', color: C.text },
  connectedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: C.greenBg,
    borderRadius: 12,
    padding: 12,
  },
  connectedTitle: { fontSize: 14, fontWeight: '800', color: C.text },
  connectedSub: { fontSize: 12, color: C.muted },
  disconnectBtn: {
    borderWidth: 1,
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  disconnectBtnText: { color: C.danger, fontWeight: '700', fontSize: 12 },

  smallActionBtn: {
    flex: 1,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  smallActionBtnText: { color: C.primary, fontWeight: '700', fontSize: 12.5 },
  btHintText: { fontSize: 12.5, color: C.muted, fontWeight: '600' },

  deviceScroll: { maxHeight: 320 },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.bg,
  },
  deviceRowActive: { backgroundColor: C.greenBg, borderColor: '#86EFAC' },
  deviceName: { fontSize: 14, fontWeight: '700', color: C.text },
  deviceMac: { fontSize: 12, color: C.muted, marginTop: 2 },
  activeBadge: {
    fontSize: 12,
    fontWeight: '700',
    color: C.green,
    paddingHorizontal: 8,
  },
  connectBtn: {
    backgroundColor: C.primary,
    borderRadius: 8,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  connectBtnText: { color: '#fff', fontWeight: '700', fontSize: 12.5 },

  disabled: { opacity: 0.55 },
});
