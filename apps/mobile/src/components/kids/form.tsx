/** Form parts shared by the staff Kids screens, in the studio's own style. */
import React from "react";
import { View, Text, TextInput, Pressable } from "react-native";
import { useTokens } from "~/theme/useTokens";
import { Button } from "~/components/ui";

export function FormButtons({ label, busy, onSave, onCancel }: { label: string; busy: boolean; onSave: () => void; onCancel: () => void }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      <Button label={label} busy={busy} onPress={onSave} />
      <Button label="Cancel" variant="ghost" disabled={busy} onPress={onCancel} />
    </View>
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  const { theme } = useTokens();
  return <Text style={{ fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 1.6, fontSize: 9.5, color: theme.ink.tertiary }}>{children}</Text>;
}

export function Field({ label, value, onChange, placeholder, numeric }: { label: string; value: string; onChange: (text: string) => void; placeholder?: string; numeric?: boolean }) {
  const { theme, radius } = useTokens();
  return (
    <View style={{ gap: 6 }}>
      <Label>{label}</Label>
      <TextInput value={value} onChangeText={onChange} accessibilityLabel={label} maxLength={120}
        placeholder={placeholder} placeholderTextColor={theme.ink.tertiary} keyboardType={numeric ? "numbers-and-punctuation" : "default"}
        style={{ minHeight: 46, paddingHorizontal: 14, borderWidth: 1, borderColor: theme.border.default, borderRadius: radius.xs, backgroundColor: theme.surface.raised, color: theme.ink.primary, fontSize: 15 }} />
    </View>
  );
}

export function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: readonly T[]; value: T; onChange: (value: T) => void }) {
  const { theme, radius } = useTokens();
  return (
    <View style={{ gap: 8 }}>
      <Label>{label}</Label>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {options.map((o) => {
          const on = o === value;
          return (
            <Pressable key={o} onPress={() => onChange(o)} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={o}
              style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 14, justifyContent: "center", borderWidth: 1, borderRadius: radius.xs, borderColor: on ? theme.border.gold : theme.border.default, backgroundColor: on ? theme.brand.goldMuted : "transparent" }}>
              <Text style={{ fontFamily: "Inter_500Medium", fontSize: 12.5, color: on ? theme.brand.gold : theme.ink.secondary }}>{o}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
