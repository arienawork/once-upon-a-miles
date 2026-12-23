import { useEffect, useRef } from 'react';
import { Check, MapPin, X } from 'lucide-react';
import type { AutoSelectionPlan } from '../lib/autoSelectMedia';

interface AutoSelectReviewModalProps {
  plan: AutoSelectionPlan | null;
  isApplying: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function AutoSelectReviewModal({
  plan,
  isApplying,
  onConfirm,
  onCancel,
}: AutoSelectReviewModalProps) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!plan) return;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isApplying) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [plan, isApplying, onCancel]);

  if (!plan) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="autoselect-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isApplying) onCancel();
      }}
    >
      <div className="crt-chassis flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b-2 border-[#050505] bg-[#050505] px-5 py-3">
          <h2 id="autoselect-title" className="font-pixel text-xl font-bold text-[#00E86B]">
            Review Auto-Selected_
          </h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={isApplying}
            aria-label="Close review"
            className="border border-[#00E86B] p-1 text-[#00E86B] hover:bg-[#00E86B] hover:text-[#050505]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <p className="text-xs leading-relaxed text-[#202124]">{plan.summary}</p>
          {plan.skippedCount > 0 && (
            <p className="text-[11px] text-[#5F6368]">
              {plan.skippedCount} additional file(s) were omitted to keep your journey concise.
            </p>
          )}

          {plan.selected.length > 0 && (
            <ol className="divide-y divide-[#EEEEEE] rounded-md border border-[#EEEEEE]">
              {plan.selected.map((item, idx) => (
                <li
                  key={`${item.file.name}-${idx}`}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="font-mono text-[11px] text-[#5F6368]">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="truncate font-medium text-[#202124]">{item.file.name}</span>
                  </span>
                  <span className="shrink-0 text-[11px] text-[#5F6368]">
                    {item.suggestedLocationText ? (
                      <span className="inline-flex items-center gap-1 font-medium text-[#3D6C62]">
                        <MapPin className="h-3 w-3" aria-hidden="true" />
                        {item.suggestedLocationText}
                      </span>
                    ) : item.detectedLocation ? (
                      <span>Same as above</span>
                    ) : (
                      <span>Manual location</span>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          )}

          {plan.rejectedReasons.length > 0 && (
            <div className="rounded-md border border-[#B3261E]/30 bg-[#FDF7F6] p-2.5 text-[11px] text-[#B3261E]">
              <p className="font-medium">Skipped unsupported files:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {plan.rejectedReasons.slice(0, 5).map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t-2 border-[#050505] bg-[#E7E1C6] px-5 py-3">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={isApplying}
            className="font-pixel min-h-[36px] border-2 border-[#050505] bg-[#F3EEDB] px-3.5 py-1 text-xs font-semibold text-[#050505] hover:bg-[#050505] hover:text-[#00E86B]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isApplying || plan.selected.length === 0}
            className="crt-enter-btn font-pixel inline-flex min-h-[36px] items-center gap-1.5 px-3.5 py-1 text-xs font-bold disabled:opacity-45"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isApplying ? 'Applying...' : `Use ${plan.selected.length} Items`}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
