import { Alert, Platform } from 'react-native';

/** Asks before something that can't be undone, then runs it. */
export function confirmThen(title: string, detail: string, action: string, run: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n${detail}`)) run();
    return;
  }
  Alert.alert(title, detail, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: 'destructive', onPress: run },
  ]);
}
