import { useColorScheme } from 'react-native';
import { useMediVaultStore } from '../store/useMediVaultStore';
import { lightTheme, darkTheme } from './colors';

export function useAppTheme() {
  const themeMode = useMediVaultStore((s) => s.profile.themeMode);
  const systemScheme = useColorScheme();
  const isDark = themeMode === 'DARK' || (themeMode === 'SYSTEM' && systemScheme === 'dark');
  const theme = isDark ? darkTheme : lightTheme;
  return { theme, isDark, themeMode };
}
