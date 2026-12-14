import React, { useState } from 'react';
import {
  View,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  NativeModules,
} from 'react-native';
import { Text } from '../../src/components/AppText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Mail, Lock, ShieldCheck } from 'lucide-react-native';
import { theme } from '../../src/theme';
import { useAuthStore } from '../../src/stores/authStore';
import { FintechShieldLogo } from '../../src/components/FintechShieldLogo';
import { FintechInput } from '../../src/components/FintechInput';
import { FintechButton } from '../../src/components/FintechButton';
import { GatewayStatusBadge } from '../../src/components/GatewayStatusBadge';
import { GoogleIcon } from '../../src/components/GoogleIcon';
import { styles } from '../../src/styles/login.styles';

declare const process: { env: Record<string, string | undefined> };

const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '';

type GoogleSigninModule = typeof import('@react-native-google-signin/google-signin');

function getGoogleSigninModule(): GoogleSigninModule | null {
  if (!NativeModules?.RNGoogleSignin) {
    return null;
  }
  try {
    return require('@react-native-google-signin/google-signin') as GoogleSigninModule;
  } catch {
    return null;
  }
}

const googleSigninMod = getGoogleSigninModule();
if (googleSigninMod?.GoogleSignin) {
  googleSigninMod.GoogleSignin.configure({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    offlineAccess: false,
  });
}

export default function LoginScreen() {
  const router = useRouter();
  const { login, googleLogin, isLoading, error, clearError } = useAuthStore();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [validationErrors, setValidationErrors] = useState<{ email?: string; password?: string }>(
    {}
  );
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  const handleGoogleSignIn = async () => {
    clearError();
    setIsGoogleLoading(true);
    try {
      const mod = getGoogleSigninModule();
      if (!mod?.GoogleSignin) {
        throw new Error('Google Sign-In requires a native Android/iOS build (unavailable in Expo Go).');
      }
      if (!GOOGLE_WEB_CLIENT_ID) {
        throw new Error('Google Web Client ID is not configured.');
      }

      await mod.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      // Clear the native Google session before starting a new login so Android
      // shows the account chooser instead of silently reusing the last account.
      await mod.GoogleSignin.signOut();
      const userInfo = await mod.GoogleSignin.signIn();

      if (!userInfo.idToken) {
        throw new Error('Google did not return an ID token.');
      }

      await googleLogin(userInfo.idToken);
    } catch (err: any) {
      console.log('[GoogleSignIn] Info:', err);
      const cancelledCode = getGoogleSigninModule()?.statusCodes?.SIGN_IN_CANCELLED;
      if (!cancelledCode || err?.code !== cancelledCode) {
        Alert.alert(
          'Google sign-in failed',
          err?.message || 'Unable to sign in with Google. Please try again.'
        );
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const validate = (): boolean => {
    const errors: { email?: string; password?: string } = {};
    if (!email.trim()) {
      errors.email = 'Please enter your email address';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = 'Please enter a valid email address';
    }

    if (!password) {
      errors.password = 'Please enter your password';
    } else if (password.length < 6) {
      errors.password = 'Password must be at least 6 characters';
    }

    setValidationErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleLogin = async () => {
    clearError();
    if (!validate()) return;

    await login({
      email: email.trim(),
      password,
    });
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.gatewaySlot}>
            <GatewayStatusBadge />
          </View>

          <FintechShieldLogo size={68} subtitle="Secure Ticket Exchange & Escrow" />

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>Sign In</Text>
            </View>

            {error && (
              <View style={styles.errorBox}>
                <Text style={styles.errorBoxText}>{error}</Text>
              </View>
            )}

            <FintechInput
              label="Email Address"
              placeholder="name@example.com"
              value={email}
              onChangeText={(text) => {
                setEmail(text);
                if (validationErrors.email) {
                  setValidationErrors((prev) => ({ ...prev, email: undefined }));
                }
              }}
              keyboardType="email-address"
              autoComplete="email"
              icon={<Mail size={18} color={theme.colors.textSecondary} />}
              error={validationErrors.email}
            />

            <FintechInput
              label="Password"
              placeholder="Enter your password"
              value={password}
              onChangeText={(text) => {
                setPassword(text);
                if (validationErrors.password) {
                  setValidationErrors((prev) => ({ ...prev, password: undefined }));
                }
              }}
              isPassword
              icon={<Lock size={18} color={theme.colors.textSecondary} />}
              error={validationErrors.password}
            />

            <View style={styles.forgotRow}>
              <TouchableOpacity
                onPress={() => {
                  clearError();
                  router.push('/(auth)/forgot-password');
                }}
                activeOpacity={0.7}
                accessibilityRole="button"
              >
                <Text style={styles.forgotText}>Forgot password?</Text>
              </TouchableOpacity>
            </View>

            <FintechButton
              title="Sign In"
              onPress={handleLogin}
              loading={isLoading}
              icon={<ShieldCheck size={18} color={theme.colors.onPrimary} />}
              style={styles.submitBtn}
            />

            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>Or continue with</Text>
              <View style={styles.dividerLine} />
            </View>

            <TouchableOpacity
              style={[styles.googleBtn, (isGoogleLoading || isLoading) && styles.googleBtnDisabled]}
              onPress={handleGoogleSignIn}
              disabled={isGoogleLoading || isLoading}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Continue with Google"
            >
              {isGoogleLoading ? (
                <ActivityIndicator size="small" color={theme.colors.text} />
              ) : (
                <GoogleIcon size={19} />
              )}
              <Text style={styles.googleBtnText}>
                {isGoogleLoading ? 'Signing in with Google...' : 'Continue with Google'}
              </Text>
            </TouchableOpacity>

            <View style={styles.registerRow}>
              <Text style={styles.registerText}>Don't have an account?</Text>
              <TouchableOpacity
                onPress={() => {
                  clearError();
                  router.push('/(auth)/register');
                }}
                activeOpacity={0.7}
                accessibilityRole="button"
              >
                <Text style={styles.registerHighlight}>Sign Up</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
