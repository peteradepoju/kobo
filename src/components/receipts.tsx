import { useEffect, useState } from "react";
import { FileText, X } from "lucide-react";
import { fileRec, fileUrl } from "../lib/files";
import { Modal } from "./ui";

/** The receipts on an entry: thumbnails you can tap to see full size. */
export function Receipts({ ids, onRemove }: { ids: string[]; onRemove?: (id: string) => void }) {
  const [big, setBig] = useState<string | null>(null);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {ids.map(id => <Thumb key={id} id={id} onOpen={() => setBig(id)} onRemove={onRemove && (() => onRemove(id))} />)}
      </div>
      <Modal open={!!big} onClose={() => setBig(null)} title="Receipt" wide>
        {big && <Big id={big} />}
      </Modal>
    </>
  );
}

function useBlobUrl(id: string) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let dead = false;
    let made: string | null = null;
    void fileUrl(id).then(u => { if (dead) { if (u) URL.revokeObjectURL(u); return; } made = u; setUrl(u); });
    return () => { dead = true; if (made) URL.revokeObjectURL(made); };
  }, [id]);
  return url;
}

function Thumb({ id, onOpen, onRemove }: { id: string; onOpen: () => void; onRemove?: () => void }) {
  const url = useBlobUrl(id);
  const rec = fileRec(id);
  const isImage = (rec?.type ?? "").startsWith("image/");
  return (
    <span className="relative">
      <button type="button" onClick={onOpen} className="grid size-16 place-items-center overflow-hidden rounded-xl border border-border bg-surface-2">
        {isImage && url
          ? <img src={url} alt={rec?.name ?? "Receipt"} className="size-full object-cover" />
          : <FileText size={20} className="text-muted" />}
      </button>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label="Remove this receipt"
          className="absolute -right-1.5 -top-1.5 grid size-6 place-items-center rounded-full border border-border bg-surface text-muted shadow-soft hover:text-danger">
          <X size={12} />
        </button>
      )}
    </span>
  );
}

function Big({ id }: { id: string }) {
  const url = useBlobUrl(id);
  const rec = fileRec(id);
  if (!url) return <p className="py-8 text-center text-[13px] text-muted">Fetching the receipt…</p>;
  return (rec?.type ?? "").startsWith("image/")
    ? <img src={url} alt={rec?.name ?? "Receipt"} className="max-h-[70vh] w-full rounded-xl object-contain" />
    : <a href={url} download={rec?.name} className="block py-8 text-center text-[13px] text-accent underline">Download {rec?.name}</a>;
}
