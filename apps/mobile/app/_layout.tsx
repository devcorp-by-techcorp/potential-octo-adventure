/**
 * Root layout — providers, fonts, and the top-level Stack.
 * Order matters: SafeAreaProvider → Theme → Session → Query → Studio → Records → Portal → Kids → Luma → Stack.
 * Studio sits above Luma and the shell: both address the user by the identity
 * held in Site Content. Query sits directly inside Session: its cache is keyed by, and cleared
 * on every change of, the signed-in identity.
 */
import React, { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from "@expo-google-fonts/inter";
import { CormorantGaramond_500Medium, CormorantGaramond_600SemiBold, CormorantGaramond_600SemiBold_Italic, CormorantGaramond_700Bold } from "@expo-google-fonts/cormorant-garamond";
import { Cinzel_600SemiBold } from "@expo-google-fonts/cinzel";
import { JetBrainsMono_400Regular, JetBrainsMono_500Medium } from "@expo-google-fonts/jetbrains-mono";
import { ThemeProvider } from "~/theme/ThemeProvider";
import { SessionProvider } from "~/state/session";
import { QueryProvider } from "~/query/QueryProvider";
import { StudioProvider } from "~/state/studio";
import { PortalProvider } from "~/state/portal";
import { KidsProvider } from "~/state/kids";
import { RecordsProvider } from "~/state/records";
import { LumaProvider } from "~/components/Luma";

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded] = useFonts({
    Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold,
    CormorantGaramond_500Medium, CormorantGaramond_600SemiBold, CormorantGaramond_600SemiBold_Italic, CormorantGaramond_700Bold,
    Cinzel_600SemiBold, JetBrainsMono_400Regular, JetBrainsMono_500Medium,
  });

  useEffect(() => { if (loaded) SplashScreen.hideAsync(); }, [loaded]);
  if (!loaded) return null;

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <SessionProvider>
          <QueryProvider>
          <StudioProvider>
          <RecordsProvider>
            <PortalProvider>
              <KidsProvider>
                <LumaProvider>
                  <StatusBar style="dark" />
                  <Stack screenOptions={{ headerShown: false, animation: "fade" }} />
                </LumaProvider>
              </KidsProvider>
            </PortalProvider>
          </RecordsProvider>
          </StudioProvider>
          </QueryProvider>
        </SessionProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
