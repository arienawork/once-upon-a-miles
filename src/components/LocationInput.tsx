import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  formatCatalogLocation,
  searchCatalogSuggestions,
  type LocationSuggestion,
} from '../lib/resolveLocation';
import type { CatalogDestination, Location } from '../types/trip';

interface LocationInputProps {
  photoIndex: number;
  value: string;
  inheritedLabel: string | null;
  isFirstPhoto: boolean;
  hasError: boolean;
  catalog: CatalogDestination[];
  /** Commit typed text (Enter or blur) */
  onCommitText: (rawText: string) => void;
  /** Commit an explicitly picked suggestion */
  onSelectLocation: (location: Location, inputText: string) => void;
}

export function LocationInput({
  photoIndex,
  value,
  inheritedLabel,
  isFirstPhoto,
  hasError,
  catalog,
  onCommitText,
  onSelectLocation,
}: LocationInputProps) {
  const [draft, setDraft] = useState(value);
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const skipBlurCommitRef = useRef(false);
  const listboxId = useId();

  // Keep draft synced with committed state (including after Undo, Sample load, or rejected 6th group!)
  useEffect(() => {
    setDraft(value);
  }, [value]);

  const suggestions = useMemo(() => {
    const trimmed = draft.trim();
    // Don't show district/city suggestions when user is typing decimal coordinates
    if (/^[+-]?\d+(\.\d*)?\s*,/.test(trimmed)) return [];
    return searchCatalogSuggestions(catalog, trimmed, 24);
  }, [catalog, draft]);

  useEffect(() => {
    setHighlightedIdx(draft.trim() ? 0 : -1);
  }, [draft, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen]);

  const handleChooseSuggestion = (suggestion: LocationSuggestion) => {
    skipBlurCommitRef.current = true;
    const loc = formatCatalogLocation(suggestion.destination, suggestion.matchedViaState);
    setDraft(loc.label);
    setIsOpen(false);
    onSelectLocation(loc, loc.label);
    setTimeout(() => {
      skipBlurCommitRef.current = false;
    }, 0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && suggestions.length > 0) {
      e.preventDefault();
      setIsOpen(true);
      setHighlightedIdx((prev) => Math.min(suggestions.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp' && suggestions.length > 0) {
      e.preventDefault();
      setHighlightedIdx((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (isOpen && highlightedIdx >= 0 && suggestions[highlightedIdx]) {
        handleChooseSuggestion(suggestions[highlightedIdx]);
      } else {
        setIsOpen(false);
        onCommitText(draft);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setDraft(value);
    }
  };

  const handleBlur = () => {
    if (skipBlurCommitRef.current) return;
    setIsOpen(false);
    // Commit on blur only if text actually changed or was non-empty
    if (draft !== value) {
      onCommitText(draft);
    }
  };

  const shortInherited = inheritedLabel ? inheritedLabel.split(',')[0].trim() : null;
  const placeholder = isFirstPhoto
    ? 'District, city, or lat, lon'
    : shortInherited
      ? `Same as ${shortInherited}`
      : 'District or blank';

  return (
    <div ref={containerRef} className="relative">
      <input
        type="text"
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setIsOpen(true);
        }}
        onFocus={() => {
          setIsOpen(true);
        }}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        aria-label={`Location for photo ${photoIndex + 1}`}
        aria-expanded={isOpen && suggestions.length > 0}
        aria-controls={listboxId}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        className={`w-full rounded-lg border-2 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2E2360] transition placeholder:text-[#8E86AE] focus:border-[#4A3B8F] focus:bg-[#E6F5FC]/45 focus:outline-none ${
          hasError ? 'border-[#C62828] bg-[#FCE6F4]/50' : 'border-[#4A3B8F]/50'
        }`}
      />

      {isOpen && suggestions.length > 0 && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={`Malaysian district and city suggestions for photo ${photoIndex + 1}`}
          className="map-scroll absolute left-0 right-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border-2 border-[#4A3B8F] bg-white py-1 shadow-[4px_4px_0_rgba(74,59,143,0.18)]"
        >
          {suggestions.map((item, idx) => {
            const active = idx === highlightedIdx;
            return (
              <li key={item.destination.id} role="option" aria-selected={active}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleChooseSuggestion(item);
                  }}
                  onMouseEnter={() => setHighlightedIdx(idx)}
                  className={`block w-full px-2.5 py-1.5 text-left text-[11px] transition ${
                    active ? 'bg-[#4A3B8F] text-white' : 'text-[#2E2360] hover:bg-[#E6F5FC]'
                  }`}
                >
                  <span className="block truncate font-bold">{item.displayLabel}</span>
                  <span
                    className={`block truncate text-[10px] ${
                      active ? 'text-[#F2A2D4]' : 'text-[#6C638F]'
                    }`}
                  >
                    {item.subtitle}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
