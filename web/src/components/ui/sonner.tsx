import type * as React from "react";
import { Toaster as Sonner, toast, type ToasterProps } from "sonner";

/**
 * 全局 Toast：已在 AppShell 里挂了一个，业务代码直接
 *   import { toast } from "@/components/ui/sonner";
 *   toast.success("已保存"); toast.error(message, { action: { label: "重试", onClick } });
 * 不要重复挂 <Toaster />。
 */
function Toaster({ theme = "system", ...props }: ToasterProps) {
  return (
    <Sonner
      theme={theme}
      position="bottom-right"
      closeButton
      toastOptions={{
        style: {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
        } as React.CSSProperties,
      }}
      {...props}
    />
  );
}

export { Toaster, toast };
