import "./style.css";
export const metadata = {
  title: "MediChronicle • Personal health records",
  description: "One Patient. One Medical History. Every Doctor Connected.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
