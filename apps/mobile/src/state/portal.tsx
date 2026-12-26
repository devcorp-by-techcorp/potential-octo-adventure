/**
 * Sample portal state for the client screens the backend does not serve yet: gallery selections.
 * Home, Profile, Inbox and Documents read the backend (~/api/clientPortal).
 */
import React, { createContext, useCallback, useContext, useMemo, useState } from "react";

interface PortalValue {
  selections: Record<string, boolean>;
  toggleSelection: (id: string) => void;
}

const PortalContext = createContext<PortalValue | null>(null);

export const PortalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [selections, setSelections] = useState<Record<string, boolean>>({ p02: true, p05: true, p15: true });

  const toggleSelection = useCallback((id: string) => {
    setSelections((s) => { const n = { ...s }; if (n[id]) delete n[id]; else n[id] = true; return n; });
  }, []);

  const value = useMemo<PortalValue>(
    () => ({ selections, toggleSelection }),
    [selections, toggleSelection]
  );
  return <PortalContext.Provider value={value}>{children}</PortalContext.Provider>;
};

export const usePortal = (): PortalValue => {
  const ctx = useContext(PortalContext);
  if (!ctx) throw new Error("usePortal must be used inside PortalProvider");
  return ctx;
};
