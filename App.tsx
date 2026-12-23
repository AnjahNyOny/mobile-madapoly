import React, { useCallback, useEffect } from 'react';
import { StyleSheet, View, Platform } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from '@expo-google-fonts/inter/useFonts';
// Un import par graisse : l'index du paquet embarque les 18 variantes (6 Mo)
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { Inter_900Black } from '@expo-google-fonts/inter/900Black';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { GameScreen } from './src/screens/GameScreen';
import { LobbyScreen } from './src/screens/LobbyScreen';
import { COLORS } from './src/styles/theme';
import { useGameStore } from './src/store/useGameStore';
import { preloadSounds } from './src/utils/soundEffects';
import { startAutoSave } from './src/utils/soloSave';

// Keep the splash screen visible while we fetch resources
SplashScreen.preventAutoHideAsync();

export default function App() {
  const appScreen = useGameStore((s) => s.appScreen);

  useEffect(() => startAutoSave(), []);

  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_900Black,
  });

  const onLayoutRootView = useCallback(async () => {
    if (fontsLoaded) {
      preloadSounds(); // en arrière-plan : ne retarde pas l'ouverture
      await SplashScreen.hideAsync();
    }
  }, [fontsLoaded]);

  if (!fontsLoaded) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#07070F' }}>
      <View style={styles.container} onLayout={onLayoutRootView}>
        <StatusBar style="light" />
        {appScreen === 'lobby' ? <LobbyScreen /> : <GameScreen />}
      </View>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
    // Ordinateur : colonne centrée, même largeur que SCREEN_WIDTH (mathHelpers)
    ...(Platform.OS === 'web' && { width: '100%', maxWidth: 480, alignSelf: 'center', overflow: 'hidden' }),
  },
});
