declare module 'react-native' {
  export const NativeModules: Record<string, unknown>;
  export const Platform: {
    OS: 'ios' | 'android' | 'windows' | 'macos' | 'web';
    Version: number | string;
  };
  export const PermissionsAndroid: {
    PERMISSIONS: {
      BLUETOOTH_CONNECT: string;
      BLUETOOTH_SCAN: string;
      ACCESS_FINE_LOCATION: string;
    };
    RESULTS: {
      GRANTED: 'granted';
      DENIED: 'denied';
      NEVER_ASK_AGAIN: 'never_ask_again';
    };
    request(permission: string): Promise<'granted' | 'denied' | 'never_ask_again'>;
    requestMultiple(
      permissions: string[],
    ): Promise<Record<string, 'granted' | 'denied' | 'never_ask_again'>>;
  };
}
