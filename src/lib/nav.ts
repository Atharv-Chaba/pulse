import { router } from 'expo-router';

/** Go back, or to Today when the screen was opened directly (deep link, web reload). */
export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
