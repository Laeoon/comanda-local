import { useMemo, useRef, useState } from 'react';
import type { OpenTab } from '../types.ts';
import { normalizeText } from '../utils/format.ts';
import { IconPlus, IconSearch } from './Icons';

interface AccountComboboxProps {
  id: string;
  openTabs: OpenTab[];
  activeTabId?: string | null;
  placeholder?: string;
  ariaLabel?: string;
  onSelectTab: (tabId: string) => void;
  onCreateTab: (name: string) => void;
  onQueryChange?: (query: string) => void;
}

export function AccountCombobox({
  id,
  openTabs,
  activeTabId = null,
  placeholder = 'Buscar o crear cuenta…',
  ariaLabel = 'Buscar o crear cuenta',
  onSelectTab,
  onCreateTab,
  onQueryChange,
}: AccountComboboxProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);

  const trimmed = query.trim();
  const normalizedQuery = useMemo(() => normalizeText(trimmed), [trimmed]);

  const matches = useMemo(() => {
    if (!normalizedQuery) return [];
    return openTabs
      .filter((t) => normalizeText(t.nombre).includes(normalizedQuery))
      .sort((a, b) => {
        const aNorm = normalizeText(a.nombre);
        const bNorm = normalizeText(b.nombre);
        const aExact = aNorm === normalizedQuery ? 1 : 0;
        const bExact = bNorm === normalizedQuery ? 1 : 0;
        if (aExact !== bExact) return bExact - aExact;
        const aStarts = aNorm.startsWith(normalizedQuery) ? 1 : 0;
        const bStarts = bNorm.startsWith(normalizedQuery) ? 1 : 0;
        if (aStarts !== bStarts) return bStarts - aStarts;
        return a.nombre.localeCompare(b.nombre, 'es');
      })
      .slice(0, 6);
  }, [openTabs, normalizedQuery]);

  const hasExactMatch = useMemo(() => {
    if (!normalizedQuery) return false;
    return openTabs.some((t) => normalizeText(t.nombre) === normalizedQuery);
  }, [openTabs, normalizedQuery]);

  const showDropdown = focused && trimmed.length > 0;
  const canCreate = trimmed.length > 0 && !hasExactMatch;

  const updateQuery = (next: string) => {
    setQuery(next);
    onQueryChange?.(next);
  };

  const handleSelect = (tabId: string) => {
    onSelectTab(tabId);
    updateQuery('');
    setFocused(false);
    inputRef.current?.blur();
  };

  const handleCreate = () => {
    if (!trimmed) return;
    onCreateTab(trimmed.slice(0, 32));
    updateQuery('');
    setFocused(false);
    inputRef.current?.blur();
  };

  return (
    <div
      className="account-combobox"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && trimmed.length > 0) {
          e.preventDefault();
          if (matches.length > 0) {
            handleSelect(matches[0].id);
          } else if (canCreate) {
            handleCreate();
          }
        } else if (e.key === 'Escape') {
          updateQuery('');
          setFocused(false);
          inputRef.current?.blur();
        }
      }}
    >
      <div className="account-combobox-field">
        <span className="account-combobox-icon" aria-hidden="true">
          <IconSearch size={17} />
        </span>
        <input
          ref={inputRef}
          id={id}
          type="search"
          inputMode="search"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls={`${id}-listbox`}
          aria-autocomplete="list"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={32}
          className="account-combobox-input"
          value={query}
          onChange={(e) => {
            updateQuery(e.target.value);
            setFocused(true);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            window.setTimeout(() => setFocused(false), 130);
          }}
          placeholder={placeholder}
          aria-label={ariaLabel}
        />
        {query.length > 0 && (
          <button
            type="button"
            id={`${id}-clear`}
            className="account-combobox-clear"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              updateQuery('');
              inputRef.current?.focus();
            }}
            aria-label="Limpiar búsqueda de cuenta"
          >
            ×
          </button>
        )}
      </div>

      {showDropdown && (
        <div
          id={`${id}-listbox`}
          role="listbox"
          className="autocomplete-dropdown account-combobox-list"
          aria-label="Cuentas abiertas"
        >
          {matches.map((tab) => {
            const units = tab.items.reduce((sum, i) => sum + i.cantidad, 0);
            const isActive = activeTabId === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="option"
                aria-selected={isActive}
                id={`${id}-opt-${tab.id}`}
                className={`account-combobox-option ${isActive ? 'is-active' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleSelect(tab.id)}
              >
                <span className="account-combobox-option-name">{tab.nombre}</span>
                <span className="status-pill neutral tabular">{units} uds</span>
              </button>
            );
          })}

          {canCreate && (
            <button
              type="button"
              role="option"
              aria-selected={false}
              id={`${id}-create`}
              className="account-combobox-option is-create"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleCreate}
            >
              <span className="account-combobox-create-main">
                <IconPlus size={16} />
                <span>
                  Crear cuenta <strong>&ldquo;{trimmed}&rdquo;</strong>
                </span>
              </span>
              {matches.length === 0 && <span className="account-combobox-kbd">Enter</span>}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
