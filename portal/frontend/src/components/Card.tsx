import type { ReactNode } from "react";
import { Help, type TermKey } from "./Term";

export function Card({ title, sub, help, children, actions }: {
  title: string; sub?: string; help?: TermKey; children: ReactNode; actions?: ReactNode;
}) {
  return (
    <section className="card" aria-label={title}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <div style={{ flex: 1 }}>
          {/* nút chú giải đứng cạnh, không nằm trong h2: tên tiêu đề giữ nguyên với trình đọc màn hình */}
          {help ? <div className="card-title"><h2>{title}</h2><Help term={help} /></div> : <h2>{title}</h2>}
          {sub && <p className="sub">{sub}</p>}
        </div>
        {actions}
      </div>
      {!sub && <div style={{ height: 8 }} />}
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <div className="error-box" role="alert">
      {children}
    </div>
  );
}
