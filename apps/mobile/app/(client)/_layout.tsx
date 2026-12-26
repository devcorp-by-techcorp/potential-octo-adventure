import { AppShell, NavItem } from "~/components/AppShell";
import { SessionGate } from "~/components/SessionGate";

export default function ClientLayout() {
  const items: NavItem[] = [
    { name: "home", label: "Home", icon: "sparkle", href: "/(client)/home" },
    { name: "gallery", label: "Gallery", icon: "image", href: "/(client)/gallery" },
    { name: "inbox", label: "Inbox", icon: "inbox", href: "/(client)/inbox" },
    { name: "documents", label: "Docs", icon: "doc", href: "/(client)/documents" },
    { name: "prints", label: "Prints", icon: "gallery", href: "/(client)/prints" },
  ];
  return (
    <SessionGate require="client">
      <AppShell items={items} roleLabel="Client Portal" maxTabs={4} />
    </SessionGate>
  );
}
