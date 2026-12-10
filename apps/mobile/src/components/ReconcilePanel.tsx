/**
 * Shown when a revision-checked save was refused because the record changed (409). The user's
 * draft is kept; they choose to keep it against the latest saved version (it rebases onto that
 * revision, and they save again) or to replace it with the saved version. Used by the enquiry
 * detail (Task 6) and the booking detail (Task 7).
 */
import React from "react";
import { View } from "react-native";
import { Body, Button, Card, Eyebrow } from "~/components/ui";

export function ReconcilePanel({ savedSummary, onKeepDraft, onUseSaved, busy = false }: {
  savedSummary: string;
  onKeepDraft(): void;
  onUseSaved(): void;
  /** The latest version is still loading: the choices wait for it. */
  busy?: boolean;
}) {
  return (
    <View testID="reconcile-panel" accessibilityLiveRegion="polite">
      <Card gold style={{ padding: 16, gap: 10 }}>
        <View accessibilityRole="alert">
          <Eyebrow>Your draft is kept</Eyebrow>
          <Body size={13.5} style={{ marginTop: 6 }}>This changed. Review the latest version.</Body>
        </View>
        <Body muted size={12.5}>{savedSummary}</Body>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          <Button label="Keep my draft against the latest" onPress={onKeepDraft} disabled={busy} />
          <Button label="Use the saved version" variant="ghost" onPress={onUseSaved} disabled={busy} />
        </View>
      </Card>
    </View>
  );
}
