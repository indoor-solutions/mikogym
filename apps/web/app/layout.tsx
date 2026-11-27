import type { ReactNode } from "react";

// Minimal root layout: the SPA is static output served from public/, so this is never rendered for users.
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
