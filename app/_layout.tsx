import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as NavigationBar from 'expo-navigation-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

void SplashScreen.preventAutoHideAsync().catch(() => {
  // Ignore duplicate calls during fast refresh.
});

export default function RootLayout() {
  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }

    const hideNavigationBar = async () => {
      try {
        await NavigationBar.setVisibilityAsync('hidden');
      } catch {
        // Ignore unsupported devices and keep the app usable.
      }
    };

    void hideNavigationBar();

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void hideNavigationBar();
      }
    });

    return () => {
      subscription.remove();
    };
  }, []);

  return (
    <>
      <Stack screenOptions={{ animation: 'none', contentStyle: { backgroundColor: '#ffffff' } }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
      </Stack>
      <StatusBar hidden />
    </>
  );
}
