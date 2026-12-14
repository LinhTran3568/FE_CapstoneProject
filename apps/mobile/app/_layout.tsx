import React, { useEffect } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { BeVietnamPro_400Regular } from '@expo-google-fonts/be-vietnam-pro/400Regular';
import { BeVietnamPro_500Medium } from '@expo-google-fonts/be-vietnam-pro/500Medium';
import { BeVietnamPro_600SemiBold } from '@expo-google-fonts/be-vietnam-pro/600SemiBold';
import { BeVietnamPro_700Bold } from '@expo-google-fonts/be-vietnam-pro/700Bold';
import { BeVietnamPro_800ExtraBold } from '@expo-google-fonts/be-vietnam-pro/800ExtraBold';
import { theme } from '../src/theme';
import { useAuthStore } from '../src/stores/authStore';
import { FintechShieldLogo } from '../src/components/FintechShieldLogo';
import { Text } from '../src/components/AppText';
import { TicketChat } from '../src/components/TicketChat';
import { styles } from '../src/styles/root-layout.styles';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
    },
  },
});

// Keep the splash screen visible while resources & auth session load
SplashScreen.preventAutoHideAsync().catch(() => {
  // Ignore if running in unsupported environment
});

function AuthNavigationCoordinator() {
  const segments = useSegments();
  const router = useRouter();
  const { isAuthenticated, isLoading, loadStoredAuth, checkAuth } = useAuthStore();

  useEffect(() => {
    (loadStoredAuth || checkAuth)();
  }, []);

  useEffect(() => {
    if (isLoading) return;

    // Protected Route Guard: Intercept navigation based on authentication status
    const inAuthGroup = segments[0] === '(auth)';

    if (!isAuthenticated && !inAuthGroup) {
      // Unauthenticated user attempting to access protected screens -> redirect to login
      router.replace('/(auth)/login');
    } else if (isAuthenticated && inAuthGroup) {
      // Marketplace is the app entry point after authentication.
      router.replace('/(tabs)/marketplace');
    }
  }, [isAuthenticated, isLoading, segments]);

  if (isLoading) {
    return (
      <View style={styles.splashContainer}>
        <StatusBar style="light" />
        <FintechShieldLogo size={64} showSubtitle={false} />
        <ActivityIndicator size="large" color={theme.colors.primary} style={styles.spinner} />
        <Text style={styles.loadingText}>Securing TicketShield session...</Text>
      </View>
    );
  }

  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: theme.colors.background },
          headerTintColor: theme.colors.text,
          headerTitleStyle: {
            fontFamily: theme.typography.families.bold,
            fontSize: theme.typography.sizes.lg,
          },
          contentStyle: { backgroundColor: theme.colors.background },
        }}
      >
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="ticket/[id]" options={{ title: 'Digital Pass' }} />
        <Stack.Screen name="verify" options={{ title: 'Verify Ticket' }} />
        <Stack.Screen name="payout-accounts" options={{ title: 'Payout Accounts' }} />
        <Stack.Screen name="support/index" options={{ title: 'Support Requests' }} />
        <Stack.Screen name="support/new" options={{ title: 'New Request' }} />
        <Stack.Screen name="support/[id]" options={{ title: 'Support' }} />
      </Stack>
      {isAuthenticated && segments[0] === '(tabs)' && <TicketChat />}
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    BeVietnamPro_400Regular,
    BeVietnamPro_500Medium,
    BeVietnamPro_600SemiBold,
    BeVietnamPro_700Bold,
    BeVietnamPro_800ExtraBold,
  });

  const isLoading = useAuthStore((state) => state.isLoading);

  useEffect(() => {
    if ((fontsLoaded || fontError) && !isLoading) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError, isLoading]);

  if (!fontsLoaded && !fontError) {
    return (
      <View style={styles.splashContainer}>
        <StatusBar style="light" />
        <ActivityIndicator size="large" color={theme.colors.primary} />
      </View>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      <AuthNavigationCoordinator />
    </QueryClientProvider>
  );
}
