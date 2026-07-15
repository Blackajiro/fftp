import { useEffect, useRef } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { backend } from "./api";

export default function Terminal({ connectionId }: { connectionId: string }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!container.current) return;
    const terminal = new XTerm({
      cursorBlink: true,
      fontFamily: "SFMono-Regular, Menlo, Monaco, Consolas, monospace",
      fontSize: 12,
      theme: {
        background: "#07090c",
        foreground: "#f2f3f5",
        cursor: "#584bf7",
        selectionBackground: "rgba(88, 75, 247, 0.3)"
      }
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.loadAddon(new WebLinksAddon());
    terminal.open(container.current);
    fit.fit();
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const input = terminal.onData((data) => void backend.terminalWrite(connectionId, [...encoder.encode(data)]));
    let disposed = false;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const bytes = await backend.terminalRead(connectionId);
        if (bytes.length) terminal.write(decoder.decode(new Uint8Array(bytes)));
        if (!disposed) timer = window.setTimeout(() => void poll(), 30);
      } catch (error) {
        if (!disposed) terminal.writeln(`\r\n${String(error)}`);
      }
    };
    void backend.terminalOpen(connectionId, terminal.cols, terminal.rows)
      .then(() => poll())
      .catch((error) => terminal.writeln(`\r\n${String(error)}`));
    const observer = new ResizeObserver(() => {
      fit.fit();
      void backend.terminalResize(connectionId, terminal.cols, terminal.rows).catch(() => undefined);
    });
    observer.observe(container.current);
    return () => { disposed = true; observer.disconnect(); if (timer) window.clearTimeout(timer); input.dispose(); terminal.dispose(); };
  }, [connectionId]);

  return (
    <div className="terminal">
      <div ref={container} style={{ width: "100%", height: "100%" }} />
    </div>
  );
}
