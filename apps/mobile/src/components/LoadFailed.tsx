/** A failed load, with its retry. */
import React from "react";
import { View } from "react-native";
import { Alert } from "~/components/BookingDetail";
import { Button } from "~/components/ui";

export const LoadFailed: React.FC<{ text: string; busy: boolean; onRetry: () => void }> = ({ text, busy, onRetry }) => (
  <View style={{ gap: 10, alignItems: "flex-start" }}>
    <Alert text={text} />
    <Button label="Try again" variant="ghost" busy={busy} onPress={onRetry} />
  </View>
);
