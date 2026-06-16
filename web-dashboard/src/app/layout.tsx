import type { Metadata } from "next";
import { ThemeProvider } from "../components/ThemeProvider";
import { I18nProvider } from "../components/I18nProvider";
import { OpsStyleProvider } from "../components/OpsStyleProvider";
import { ToastProvider } from "../components/ui/toast-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "stock helper",
  description: "stock helper investment dashboard",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-TW" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var n=sessionStorage.getItem("stock-helper-nav-transition");if(n){document.documentElement.style.backgroundColor="#050505";document.body.style.backgroundColor="#050505";var shield=document.createElement("div");shield.id="stock-helper-nav-shield";shield.setAttribute("style","position:fixed;inset:0;z-index:2147483646;background:#050505");document.documentElement.appendChild(shield);}var theme=localStorage.getItem("golem-theme");if(theme==="dark"||theme==="light"){document.documentElement.classList.add(theme);}else if(theme==="system"||!theme){if(window.matchMedia("(prefers-color-scheme: dark)").matches){document.documentElement.classList.add("dark");}else{document.documentElement.classList.add("light");}}}catch(e){}})();`,
          }}
        />
      </head>
      <body className="antialiased">
        <ThemeProvider>
          <I18nProvider>
            <OpsStyleProvider>
              <ToastProvider>{children}</ToastProvider>
            </OpsStyleProvider>
          </I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
