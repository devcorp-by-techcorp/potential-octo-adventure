/**
 * Shown when a revision-checked save was refused because the record changed (409). The user's
 * draft is kept; they choose to keep it against the latest saved version (it rebases onto that
 * revision, and they save again) or to replace it with the saved version. Used by the enquiry
 * detail (Task 6) and the booking detail (Task 7).
 *
 * Both choices act on the latest saved version, so they wait while it loads, and stay disabled if it
 * could not be loaded (the cached copy is the stale one): the panel then shows why, with a retry,
 * and, where the screen offers it, a way to drop the draft so the user is never stuck.
 */
import React from "react";
import { View } from "react-native";
import { Body, Button, Card, Eyebrow } from "~/components/ui";
import { useTokens } from "~/theme/useTokens";

export function ReconcilePanel({ savedSummary, onKeepDraft, onUseSaved, busy = false, loadError, onRetry, onDiscard }: {
  savedSummary: string;
  onKeepDraft(): void;
  onUseSaved(): void;
  /** The latest version is still loading: the choices wait for it. */
  busy?: boolean;
  /** Why the latest version could not be loaded. While set, both choices are disabled. */
  loadError?: string;
  /** Loads the latest version again (shown with loadError). */
  onRetry?(): void;
  /** Drops the draft and the conflict (shown with loadError): the way out while loading keeps failing. */
  onDiscard?(): void;
}) {
  const { theme, radius } = useTokens();
  const blocked = busy || !!loadError;
  return (
    <View testID="reconcile-panel" accessibilityLiveRegion="polite">
      <Card gold style={{ padding: 16, gap: 10 }}>
        <View accessibilityRole="alert">
          <Eyebrow>Your draft is kept</Eyebrow>
          <Body size={13.5} style={{ marginTop: 6 }}>This changed. Review the latest version.</Body>
        </View>
        {loadError ? (
          <View style={{ gap: 10 }}>
            <View accessibilityRole="alert" style={{ paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.xs, borderWidth: 1, borderColor: theme.status.warning, backgroundColor: theme.surface.inset }}>
              <Body size={12.5}>{loadError}</Body>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              {onRetry ? <Button label="Try again" variant="ghost" onPress={onRetry} busy={busy} /> : null}
              {onDiscard ? <Button label="Discard my draft" variant="ghost" onPress={onDiscard} /> : null}
            </View>
          </View>
        ) : (
          <Body muted size={12.5}>{savedSummary}</Body>
        )}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          <Button label="Keep my draft against the latest" onPress={onKeepDraft} disabled={blocked} />
          <Button label="Use the saved version" variant="ghost" onPress={onUseSaved} disabled={blocked} />
        </View>
      </Card>
    </View>
  );
}
