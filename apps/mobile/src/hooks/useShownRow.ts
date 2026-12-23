/**
 * Which record a wide screen's pane shows while the user has chosen none: the list's first row, kept.
 *
 * Without the "kept", a list that reorders or loses that row (a stage move out of the filter, a
 * colleague's edit, a new enquiry) would put another client's record under the same buttons.
 * `scope` names what the user is looking through (the filter and search, not the page): while it is
 * the same the record stays; when it changes, the new list's first row takes over.
 *
 * It is held apart from the user's own choice, so narrowing the window never opens a sheet for it.
 */
import { useState } from "react";

export function useShownRow(scope: string, firstRowId: string | null, wide: boolean): string | null {
  const [shown, setShown] = useState<{ scope: string; id: string } | null>(null);
  if (!wide) return null;
  if (shown && shown.scope === scope) return shown.id;
  // Set while rendering, so no frame shows one record and the next frame another.
  if (firstRowId) setShown({ scope, id: firstRowId });
  return firstRowId;
}
