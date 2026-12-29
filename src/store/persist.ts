// Native persistence: on-device SQLite key-value storage.
import Storage from 'expo-sqlite/kv-store';

export function readSaved(key: string): string | null {
  return Storage.getItemSync(key);
}

export function writeSaved(key: string, value: string) {
  Storage.setItemAsync(key, value).catch(() => {});
}
