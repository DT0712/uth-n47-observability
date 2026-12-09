// Hiển thị runbook (Markdown). react-markdown không chạy HTML nhúng nên an toàn với nội dung từ file.
import { isValidElement, type ComponentPropsWithoutRef, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Runbook } from "../types";
import { CopyButton } from "./CopyButton";

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return extractText(node.props.children);
  return "";
}

function CodeBlock({ children, ...rest }: ComponentPropsWithoutRef<"pre">) {
  const raw = extractText(children).replace(/\n$/, "");
  return (
    <div className="code-block-wrap">
      <pre {...rest}>{children}</pre>
      {raw && <CopyButton value={raw} label="lệnh" className="code-copy-btn" />}
    </div>
  );
}

export function RunbookView({ runbook }: { runbook: Runbook }) {
  return (
    <article className="markdown" aria-label={`Runbook ${runbook.alertname}`}>
      <div className="runbook-meta">
        <span className={`badge-sm ${runbook.status === "reviewed" ? "st-closed" : "st-acknowledged"}`}>
          {runbook.status === "reviewed" ? "Đã duyệt" : "Bản nháp"}
        </span>
        <span className="muted">{runbook.source_path}</span>
      </div>
      {/* Hạ cấp tiêu đề: trang đã có h1 riêng, runbook không được thêm h1 thứ hai */}
      <Markdown remarkPlugins={[remarkGfm]} components={{ h1: "h3", h2: "h4", h3: "h5", pre: CodeBlock }}>{runbook.body_md}</Markdown>
    </article>
  );
}
