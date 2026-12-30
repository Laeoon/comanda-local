import { useEffect, useMemo, useRef, useState } from 'react';
import { AccountCombobox } from '../../components/AccountCombobox';
import { IconGrid, IconPlus } from '../../components/Icons';
import { SearchInput } from '../../components/SearchInput';
import type { OpenTab, Product } from '../../types.ts';
import { isDesktopViewport } from '../../utils/alerts.ts';
import { formatBs, formatUsd, normalizeText, usdToBs } from '../../utils/format.ts';

function isEditableElement(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return el.isContentEditable;
}

function hasOpenModal(): boolean {
  return Boolean(document.querySelector('[role="dialog"], .sheet-backdrop, [data-panel="drawer"]'));
}

interface ComandaStickyBarProps {
  products: Product[];
  openTabs: OpenTab[];
  activeTab: OpenTab | null;
  bcvRate: number;
  onGoToMesas: () => void;
  onSelectTab: (tabId: string) => void;
  onQuickCreateTab: (name: string) => void;
  onOpenDetailedSale: () => void;
  onOpenNewTab: () => void;
  onPickProduct: (product: Product) => void;
}

export function ComandaStickyBar({
  products,
  openTabs,
  activeTab,
  bcvRate,
  onGoToMesas,
  onSelectTab,
  onQuickCreateTab,
  onOpenDetailedSale,
  onOpenNewTab,
  onPickProduct,
}: ComandaStickyBarProps) {
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const rawQueryRef = useRef('');
  const [rawQuery, setRawQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const activeTabId = activeTab?.id ?? null;

  useEffect(() => {
    rawQueryRef.current = rawQuery;
  }, [rawQuery]);

  // Smart PC keyboard capture: when an account is selected, typing searches products directly.
  // (When no account is selected, AccountCombobox captures typing to search/create an account.)
  useEffect(() => {
    if (!activeTabId || !isDesktopViewport()) return;
    const timer = window.setTimeout(() => {
      if (hasOpenModal() || isEditableElement(document.activeElement)) return;
      searchInputRef.current?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeTabId]);

  useEffect(() => {
    if (!activeTabId) return;
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (!isDesktopViewport()) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length !== 1) return;
      if (hasOpenModal()) return;
      if (isEditableElement(document.activeElement)) return;
      const input = searchInputRef.current;
      if (!input) return;
      e.preventDefault();
      input.focus({ preventScroll: true });
      setSearchFocused(true);
      const next = (rawQueryRef.current + e.key).slice(0, 48);
      rawQueryRef.current = next;
      setRawQuery(next);
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [activeTabId]);

  // Lightweight debounce (65ms) for smooth thumb typing
  useEffect(() => {
    const trimmed = rawQuery.trim();
    const timer = window.setTimeout(
      () => {
        setDebouncedQuery(trimmed);
      },
      trimmed ? 65 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [rawQuery]);

  // Auto-scroll active tab pill into view so 3rd+ tables never hide offscreen
  useEffect(() => {
    if (!activeTab) return;
    const el = document.getElementById(`tab-pill-${activeTab.id}`);
    el?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [activeTab]);

  // Accent-insensitive, case-insensitive partial match (max 5 suggestions)
  const suggestions = useMemo(() => {
    const q = normalizeText(debouncedQuery);
    if (!q) return [];
    return products
      .filter((p) => normalizeText(p.nombre).includes(q))
      .sort((a, b) => {
        const aStarts = normalizeText(a.nombre).startsWith(q) ? 1 : 0;
        const bStarts = normalizeText(b.nombre).startsWith(q) ? 1 : 0;
        if (aStarts !== bStarts) return bStarts - aStarts;
        return b.usageCount - a.usageCount || a.nombre.localeCompare(b.nombre, 'es');
      })
      .slice(0, 5);
  }, [products, debouncedQuery]);

  const showDropdown = debouncedQuery.length > 0 && searchFocused;

  const handleSelectSuggestion = (product: Product) => {
    onPickProduct(product);
    rawQueryRef.current = '';
    setRawQuery('');
    setDebouncedQuery('');
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  };

  return (
    <div className="comanda-sticky">
      <div className="tabs-strip-row">
        <div className="comanda-strip-primary">
          <button
            type="button"
            id="btn-back-mesas"
            className="icon-btn mobile-only comanda-back-mesas-btn"
            onClick={onGoToMesas}
            aria-label="Ver todas las mesas"
            title="Todas las mesas"
          >
            <IconGrid size={19} />
          </button>

          <div className="comanda-account-search-wrap">
            <AccountCombobox
              id="comanda-account-search"
              openTabs={openTabs}
              activeTabId={activeTab?.id ?? null}
              autoFocusDesktop={!activeTab}
              captureTypingOnDesktop={!activeTab}
              onSelectTab={onSelectTab}
              onCreateTab={onQuickCreateTab}
              placeholder="Buscar o crear cuenta…"
              ariaLabel="Buscar o crear cuenta abierta"
            />
          </div>

          <button
            type="button"
            id="btn-new-tab"
            className="btn btn-primary btn-sm tab-new-btn"
            onClick={onOpenNewTab}
            aria-label="Nueva cuenta"
          >
            <IconPlus size={16} />
            <span>Nueva</span>
          </button>
        </div>

        <div className="comanda-strip-secondary">
          {openTabs.length > 0 && (
            <div className="tabs-scroll comanda-tabs-rail" role="tablist" aria-label="Cuentas abiertas">
              {openTabs.map((tab) => {
                const confirmedCount = tab.items.reduce((sum, i) => sum + i.cantidad, 0);
                const pendingCount = (tab.draftItems ?? []).reduce((sum, i) => sum + i.cantidad, 0);
                const isActive = activeTab?.id === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    id={`tab-pill-${tab.id}`}
                    aria-selected={isActive}
                    className={`tab-pill ${isActive ? 'active' : ''}`}
                    onClick={() => onSelectTab(tab.id)}
                  >
                    <span>{tab.nombre}</span>
                    <span className="tab-pill-count tabular">{confirmedCount}</span>
                    {pendingCount > 0 && (
                      <span className="tab-pill-draft tabular">+{pendingCount}</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            id="btn-comanda-detallado"
            className="tab-subtle-btn comanda-detallado-btn"
            onClick={onOpenDetailedSale}
            aria-label="Venta al detallado"
            title="Venta rápida al detallado"
          >
            <span>Detallado</span>
          </button>
        </div>
      </div>

      {/* Fast Lazy Autocomplete Search Bar */}
      <div
        className="autocomplete-wrap"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && suggestions.length > 0 && showDropdown) {
            e.preventDefault();
            handleSelectSuggestion(suggestions[0]);
          }
          if (e.key === 'Escape') {
            setRawQuery('');
            setDebouncedQuery('');
          }
        }}
      >
        <SearchInput
          id="comanda-search"
          inputRef={searchInputRef}
          value={rawQuery}
          onChange={(val) => {
            setRawQuery(val);
            setSearchFocused(true);
          }}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => {
            window.setTimeout(() => setSearchFocused(false), 120);
          }}
          placeholder="Buscar producto..."
          ariaLabel="Buscar producto para agregar"
        />

        {showDropdown && (
          <div
            className="autocomplete-dropdown"
            id="comanda-autocomplete-list"
            role="listbox"
            aria-label="Sugerencias de productos"
          >
            {suggestions.length === 0 ? (
              <div className="autocomplete-empty">
                Sin coincidencias para &ldquo;{debouncedQuery}&rdquo;
              </div>
            ) : (
              suggestions.map((product) => {
                const isUnavailable = product.available === false;
                const isOut = product.stock === 0 || isUnavailable;
                const isLow =
                  !isUnavailable && product.stock > 0 && product.stock <= product.stockMinimo;
                const priceBs = usdToBs(product.precioUsd, bcvRate);
                return (
                  <button
                    key={product.id}
                    type="button"
                    role="option"
                    id={`suggest-${product.id}`}
                    className="autocomplete-item"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelectSuggestion(product)}
                  >
                    <div className="autocomplete-item-main">
                      <div className="autocomplete-item-name">{product.nombre}</div>
                      <div className="autocomplete-item-meta">
                        <span>{product.categoria}</span>
                        <span
                          className={`status-pill tabular ${isOut ? 'out' : isLow ? 'low' : 'ok'}`}
                        >
                          {isUnavailable
                            ? 'OFF'
                            : isOut
                              ? 'Agotado'
                              : isLow
                                ? `Stock bajo: ${product.stock}`
                                : `Stock: ${product.stock}`}
                        </span>
                      </div>
                    </div>
                    <div className="autocomplete-item-prices tabular">
                      <div className="autocomplete-price-usd">{formatUsd(product.precioUsd)}</div>
                      <div className="autocomplete-price-bs">{formatBs(priceBs)}</div>
                    </div>
                    <span className="autocomplete-plus" aria-hidden="true">
                      +1
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
