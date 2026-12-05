import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';

const filename = 'medivault-account-export.json';
const mimeType = 'application/json';
const cacheDirectory = () => new Directory(Paths.cache, 'medivault-account-exports');

export function cleanupAccountExportCache() {
  if (Platform.OS === 'web') return;
  try {
    const directory = cacheDirectory();
    if (directory.exists) directory.delete();
  } catch {
    // The app cache may already have been cleared by the OS.
  }
}

export async function shareAccountExport(bytes: ArrayBuffer, isCurrentSession: () => boolean) {
  if (Platform.OS === 'web') {
    if (!isCurrentSession()) return;
    const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  if (!await Sharing.isAvailableAsync()) throw new Error('File sharing is unavailable on this device.');
  if (!isCurrentSession()) return;
  const directory = new Directory(cacheDirectory(), randomUUID());
  directory.create({ intermediates: true });
  try {
    const file = new File(directory, filename);
    file.write(new Uint8Array(bytes));
    await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: 'Save readable account export' });
  } finally {
    if (directory.exists) directory.delete();
  }
}
