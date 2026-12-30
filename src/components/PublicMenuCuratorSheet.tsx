import { useMemo, useState } from 'react';
import { BottomSheet } from './BottomSheet';
import { IconEdit } from './Icons';
import { SearchInput } from './SearchInput';
import { sortCategoriesByMenuOrder } from '../data/menuCatalog.ts';
import { sortPublicMenuItems } from '../data/publicMenu.ts';
import type { PublicMenuProductPatch } from '../firebase/db.ts';
import type { Product } from '../types.ts';
import { normalizeText } from '../utils/format.ts';

type VisibilityFilter = 'all' | 'visible' | 'hidden';

interface PublicMenuCuratorSheetProps {
  open: boolean;
  products: Product[];
  onClose: () => void;
  onApplyPatches: (patches: PublicMenuProductPatch[], feedbackMessage?: string) => void;
  onOpenQrModal?: () => void;
}

export function PublicMenuCuratorSheet({
  open,
  products,
  onClose,
  onApplyPatches,
  onOpenQrModal,
}: PublicMenuCuratorSheetProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('__all__');
  const [visFilter, setVisFilter] = useState<VisibilityFilter>('all');
  const [editingDescId, setEditingDescId] = useState<string | null>(null);
  const [descDraft, setDescDraft] = useState('');

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.categoria) set.add(p.categoria);
    }
    return sortCategoriesByMenuOrder(set);
  }, [products]);

  const stats = useMemo(() => {
    let visible = 0;
    let hidden = 0;
    let visibleButCajaOff = 0;
    for (const p of products) {
      if (p.showInPublicMenu === false) {
        hidden += 1;
      } else {
        visible += 1;
        if (p.available === false) visibleButCajaOff += 1;
      }
    }
    return { visible, hidden, visibleButCajaOff };
  }, [products]);

  const sortedByCategory = useMemo(() => {
    const map = new Map<string, Product[]>();
    for (const p of products) {
      const list = map.get(p.categoria) ?? [];
      list.push(p);
      map.set(p.categoria, list);
    }
    for (const [cat, list] of map.entries()) {
      map.set(cat, sortPublicMenuItems(list));
    }
    return map;
  }, [products]);

  const sections = useMemo(() => {
    const q = normalizeText(query);
    const activeCats =
      category === '__all__' ? categories : categories.filter((c) => c === category);

    return activeCats
      .map((cat) => {
        const fullCatList = sortedByCategory.get(cat) ?? [];
        const filtered = fullCatList.filter((p) => {
          const isVisible = p.showInPublicMenu !== false;
          if (visFilter === 'visible' && !isVisible) return false;
          if (visFilter === 'hidden' && isVisible) return false;
          if (!q) return true;
          return (
            normalizeText(p.nombre).includes(q) ||
            normalizeText(p.description ?? '').includes(q) ||
            normalizeText(p.categoria).includes(q)
          );
        });
        return {
          categoria: cat,
          totalCount: fullCatList.length,
          visibleCount: fullCatList.filter((p) => p.showInPublicMenu !== false).length,
          items: filtered,
        };
      })
      .filter((s) => s.items.length > 0);
  }, [categories, category, query, sortedByCategory, visFilter]);

  const canReorder = !query.trim() && visFilter === 'all';

  const handleToggleProduct = (product: Product) => {
    const nextShow = product.showInPublicMenu === false;
    onApplyPatches(
      [{ id: product.id, showInPublicMenu: nextShow }],
      nextShow
        ? `"${product.nombre}" ahora sale en el menú QR.`
        : `"${product.nombre}" oculto del menú QR (sigue en Caja).`,
    );
  };

  const handleBulkCategory = (cat: string, show: boolean) => {
    const list = sortedByCategory.get(cat) ?? [];
    const patches = list
      .filter((p) => (p.showInPublicMenu !== false) !== show)
      .map((p) => ({ id: p.id, showInPublicMenu: show }));
    if (patches.length === 0) return;
    onApplyPatches(
      patches,
      show
        ? `${cat}: ${patches.length} productos visibles en menú QR.`
        : `${cat}: ${patches.length} productos ocultos del menú QR.`,
    );
  };

  const handleMove = (cat: string, productId: string, direction: -1 | 1) => {
    const list = sortedByCategory.get(cat) ?? [];
    const idx = list.findIndex((p) => p.id === productId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;

    const reordered = [...list];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);

    const patches: PublicMenuProductPatch[] = [];
    reordered.forEach((p, pos) => {
      const nextOrder = (pos + 1) * 10;
      if (p.sortOrder !== nextOrder) {
        patches.push({ id: p.id, sortOrder: nextOrder });
      }
    });
    if (patches.length > 0) {
      onApplyPatches(patches);
    }
  };

  const openDescEditor = (product: Product) => {
    if (editingDescId === product.id) {
      setEditingDescId(null);
      return;
    }
    setEditingDescId(product.id);
    setDescDraft(product.description ?? '');
  };

  const saveDescEditor = (product: Product) => {
    const nextDesc = descDraft.trim().slice(0, 200);
    onApplyPatches(
      [{ id: product.id, description: nextDesc }],
      nextDesc ? 'Descripción actualizada.' : 'Descripción quitada.',
    );
    setEditingDescId(null);
  };

  const selectedCatList = category !== '__all__' ? (sortedByCategory.get(category) ?? []) : null;
  const selectedCatVisibleCount = selectedCatList
    ? selectedCatList.filter((p) => p.showInPublicMenu !== false).length
    : 0;

  return (
    <BottomSheet
      open={open}
      title="Menú QR"
      onClose={onClose}
      id="public-menu-curator-sheet"
      variant="drawer"
    >
      <div className="form-stack" style={{ gap: 12 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <p className="section-subtitle tabular" style={{ margin: 0 }}>
            {stats.visible} en menú · {stats.hidden} ocultos
            {stats.visibleButCajaOff > 0 ? ` · ${stats.visibleButCajaOff} OFF en Caja` : ''}
          </p>
          {onOpenQrModal && (
            <button
              type="button"
              id="btn-curator-open-qr"
              className="btn btn-xs btn-secondary"
              onClick={onOpenQrModal}
            >
              Ver QR
            </button>
          )}
        </div>

        <p style={{ margin: 0, fontSize: '0.79rem', color: 'var(--text-muted)', lineHeight: 1.38 }}>
          Lo que ocultes aquí sigue disponible en Caja (ideal para cigarros, maní o tobos de eventos).
        </p>

        <SearchInput
          id="curator-search"
          value={query}
          onChange={setQuery}
          placeholder="Buscar producto..."
          ariaLabel="Buscar productos para el menú QR"
        />

        <div className="segmented cols-3" role="tablist" aria-label="Filtrar visibilidad QR">
          <button
            type="button"
            role="tab"
            aria-selected={visFilter === 'all'}
            className={`segmented-btn ${visFilter === 'all' ? 'active' : ''}`}
            onClick={() => setVisFilter('all')}
          >
            Todos
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={visFilter === 'visible'}
            className={`segmented-btn ${visFilter === 'visible' ? 'active' : ''}`}
            onClick={() => setVisFilter('visible')}
          >
            En QR ({stats.visible})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={visFilter === 'hidden'}
            className={`segmented-btn ${visFilter === 'hidden' ? 'active' : ''}`}
            onClick={() => setVisFilter('hidden')}
          >
            Ocultos ({stats.hidden})
          </button>
        </div>

        <div className="chips-scroll-wrap">
          <div className="chips-scroll" role="group" aria-label="Categorías del menú QR">
            <button
              type="button"
              className={`filter-chip ${category === '__all__' ? 'active' : ''}`}
              onClick={() => setCategory('__all__')}
            >
              Todas
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`filter-chip ${category === cat ? 'active' : ''}`}
                onClick={() => setCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {selectedCatList && selectedCatList.length > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              paddingBottom: 6,
              borderBottom: '1px solid var(--border-subtle)',
            }}
          >
            <span className="tabular" style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
              {category}: {selectedCatVisibleCount}/{selectedCatList.length} en QR
            </span>
            <div style={{ display: 'inline-flex', gap: 6 }}>
              <button
                type="button"
                id="btn-curator-show-cat"
                className="btn btn-xs btn-secondary"
                disabled={selectedCatVisibleCount === selectedCatList.length}
                onClick={() => handleBulkCategory(category, true)}
              >
                Mostrar cat.
              </button>
              <button
                type="button"
                id="btn-curator-hide-cat"
                className="btn btn-xs btn-ghost"
                disabled={selectedCatVisibleCount === 0}
                onClick={() => handleBulkCategory(category, false)}
              >
                Ocultar cat.
              </button>
            </div>
          </div>
        )}

        {sections.length === 0 ? (
          <div className="empty-state" style={{ padding: '22px 12px' }}>
            <h3 className="empty-state-title">Sin productos en esta vista</h3>
          </div>
        ) : (
          <div className="form-stack" style={{ gap: 16 }}>
            {sections.map((section) => (
              <section key={section.categoria} aria-label={section.categoria}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    justifyContent: 'space-between',
                    gap: 8,
                    paddingBottom: 6,
                    borderBottom: '1px solid var(--border-default)',
                  }}
                >
                  <h3
                    style={{
                      margin: 0,
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      letterSpacing: '0.04em',
                      textTransform: 'uppercase',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {section.categoria}
                  </h3>
                  <span className="tabular" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                    {section.visibleCount}/{section.totalCount}
                  </span>
                </div>

                <div>
                  {section.items.map((product, index) => {
                    const isShown = product.showInPublicMenu !== false;
                    const isCajaOff = product.available === false;
                    const isEditingDesc = editingDescId === product.id;

                    return (
                      <div
                        key={product.id}
                        style={{
                          padding: '9px 0',
                          borderBottom: '1px solid var(--border-subtle)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                                flexWrap: 'wrap',
                              }}
                            >
                              <span
                                style={{
                                  fontSize: '0.88rem',
                                  fontWeight: 600,
                                  color: isShown ? 'var(--text-primary)' : 'var(--text-muted)',
                                }}
                              >
                                {product.nombre}
                              </span>
                              {isCajaOff && (
                                <span className="status-pill out" style={{ fontSize: '0.67rem' }}>
                                  Caja OFF
                                </span>
                              )}
                            </div>
                            {product.description?.trim() && !isEditingDesc && (
                              <div
                                style={{
                                  fontSize: '0.75rem',
                                  color: 'var(--text-muted)',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  marginTop: 2,
                                }}
                              >
                                {product.description}
                              </div>
                            )}
                          </div>

                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                            {canReorder && (
                              <>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  style={{ width: 28, height: 28, fontSize: '0.78rem' }}
                                  disabled={index === 0}
                                  onClick={() => handleMove(section.categoria, product.id, -1)}
                                  aria-label={`Subir ${product.nombre}`}
                                  title="Subir orden"
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  style={{ width: 28, height: 28, fontSize: '0.78rem' }}
                                  disabled={index === section.items.length - 1}
                                  onClick={() => handleMove(section.categoria, product.id, 1)}
                                  aria-label={`Bajar ${product.nombre}`}
                                  title="Bajar orden"
                                >
                                  ↓
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 30, height: 30 }}
                              onClick={() => openDescEditor(product)}
                              aria-label={`Editar descripción de ${product.nombre}`}
                              title="Descripción corta"
                            >
                              <IconEdit size={14} />
                            </button>
                            <button
                              type="button"
                              id={`curator-toggle-${product.id}`}
                              className={`toggle-pill ${isShown ? 'on' : ''}`}
                              style={{ minWidth: 56, height: 30, fontSize: '0.69rem' }}
                              aria-pressed={isShown}
                              onClick={() => handleToggleProduct(product)}
                            >
                              {isShown ? 'En QR' : 'Oculto'}
                            </button>
                          </div>
                        </div>

                        {isEditingDesc && (
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            <input
                              type="text"
                              className="field-input"
                              style={{ height: 34, fontSize: '0.82rem', flex: 1 }}
                              value={descDraft}
                              onChange={(e) => setDescDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  saveDescEditor(product);
                                }
                              }}
                              placeholder="Descripción corta (opcional)..."
                              maxLength={200}
                              autoFocus
                            />
                            <button
                              type="button"
                              className="btn btn-xs btn-primary"
                              onClick={() => saveDescEditor(product)}
                            >
                              OK
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
