import React, { useCallback, useEffect } from 'react';
import { StyleSheet, View, Platform } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from '@expo-google-fonts/barlow-condensed/useFonts';
// Un import par graisse : l'index du paquet embarque toutes les variantes
import { BarlowCondensed_500Medium } from '@expo-google-fonts/barlow-condensed/500Medium';
import { BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed/700Bold';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { GameScreen } from './src/screens/GameScreen';
import { LobbyScreen } from './src/screens/LobbyScreen';
import { useGameLayout } from './src/hooks/useGameLayout';
import { COLORS } from './src/styles/theme';
import { useGameStore } from './src/store/useGameStore';
import { preloadSounds } from './src/utils/soundEffects';
import { startAutoSave } from './src/utils/soloSave';

// Keep the splash screen visible while we fetch resources
SplashScreen.preventAutoHideAsync();

export default function App() {
  const appScreen = useGameStore((s) => s.appScreen);

  const { isWide } = useGameLayout();

  useEffect(() => startAutoSave(), []);

  const [fontsLoaded] = useFonts({
    BarlowCondensed_500Medium,
    BarlowCondensed_700Bold,
    ...MaterialCommunityIcons.font,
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
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: COLORS.cloth }}>
      <View style={[styles.container, isWide && styles.containerWide]} onLayout={onLayoutRootView}>
        <StatusBar style="light" />
        {appScreen === 'lobby' ? <LobbyScreen /> : <GameScreen />}
      </View>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.cloth,
    // Web : colonne centrée. Sur ordinateur, le jeu prend toute la fenêtre
    ...(Platform.OS === 'web' && { width: '100%', maxWidth: 480, alignSelf: 'center', overflow: 'hidden' }),
  },
  containerWide: { maxWidth: '100%' },
});
