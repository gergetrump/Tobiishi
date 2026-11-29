/* Rows of upload items with status, progress and retry. Used by the drop zone tray and MaterialPicker. */
import type { UploadItem } from "./useUploads";

export interface UploadListProps {
  items: UploadItem[];
  onRetry(id: string): void;
  onDismiss(id: string): void;
  showCourse?: boolean;
}

export default function UploadList({ items, onRetry, onDismiss, showCourse = true }: UploadListProps) {
  return (
    <ul className="dz-rows">
      {items.map(item => (
        <li key={item.id} className="dz-row" data-status={item.status}>
          <div className="dz-row-main">
            <span className="dz-row-name" title={item.name}>{item.name}</span>
            <span className="dz-row-meta">
              <span className="dz-kind">{item.kind}</span>
              {showCourse && <span className="dz-row-course" title={item.islandTitle}>{item.islandTitle}</span>}
            </span>
            <span className="dz-row-status">
              {item.status === "uploading" && item.percent !== undefined ? `${item.label} ${item.percent}%` : item.label}
              {item.error ? `: ${item.error}` : ""}
            </span>
            {(item.status === "uploading" || item.status === "queued") && (
              <span className="dz-bar" aria-hidden="true"><span style={{ width: `${item.percent ?? (item.status === "queued" ? 0 : 4)}%` }} /></span>
            )}
          </div>
          <div className="dz-row-actions">
            {item.status === "failed" && <button type="button" className="dz-btn dz-btn-retry" onClick={() => onRetry(item.id)}>Retry</button>}
            {item.status !== "uploading" && (
              <button type="button" className="dz-btn dz-btn-x" aria-label={`Dismiss ${item.name}`} onClick={() => onDismiss(item.id)}>×</button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
