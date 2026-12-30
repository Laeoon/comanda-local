import { useEffect, useMemo, useState } from 'react';
import { BrandLogo } from '../components/BrandLogo';
import { IconCheck } from '../components/Icons';
import { SearchInput } from '../components/SearchInput';
import { sortCategoriesByMenuOrder } from '../data/menuCatalog.ts';
import {
  buildPublicMenuDocument,
  type PublicMenuDocument,
} from '../data/publicMenu.ts';
import { loadState } from '../data/storage.ts';
import { fetchPublicMenuDoc } from '../firebase/db.ts';
import { formatBs, formatRate, formatUsd, normalizeText, usdToBs } from '../utils/format.ts';

export function PublicMenuView() {
  const [menu, setMenu] = useState<PublicMenuDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('__all__');
  const [query, setQuery] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let active = true;
    fetchPublicMenuDoc()
      .then((doc) => {
        if (!active) return;
        if (doc) {
          setMenu(doc);
          setError('');
        } else {
          // Graceful fallback to local catalog if cloud public menu hasn't been synced yet
          const fallback = loadState();
          setMenu(buildPublicMenuDocument(fallback.settings, fallback.products, []));
          setError('');
        }
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        const fallback = loadState();
        if (fallback.products.length > 0) {
          setMenu(buildPublicMenuDocument(fallback.settings, fallback.products, []));
          setError('');
        } else {
          setError('No se pudo cargar el menú. Revisa tu conexión e intenta de nuevo.');
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of menu?.items ?? []) {
      if (item.categoria) set.add(item.categoria);
    }
    return sortCategoriesByMenuOrder(set);
  }, [menu]);

  const groupedItems = useMemo(() => {
    if (!menu) return [];
    const q = normalizeText(query);
    const filtered = menu.items.filter((item) => {
      if (category !== '__all__' && item.categoria !== category) return false;
      if (
        q &&
        !normalizeText(item.nombre).includes(q) &&
        !normalizeText(item.description ?? '').includes(q) &&
        !normalizeText(item.categoria).includes(q)
      ) {
        return false;
      }
      return true;
    });

    const map = new Map<string, typeof filtered>();
    for (const item of filtered) {
      const list = map.get(item.categoria) ?? [];
      list.push(item);
      map.set(item.categoria, list);
    }
    return sortCategoriesByMenuOrder(map.keys()).map((cat) => ({
      categoria: cat,
      items: map.get(cat) ?? [],
    }));
  }, [menu, category, query]);

  return (
    <div
      className="view-section"
      id="public-menu-view"
      style={{ maxWidth: 720, margin: '0 auto', padding: '16px 14px 48px' }}
    >
      <header
        className="card"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="brand-mark" style={{ width: 42, height: 42 }}>
            <BrandLogo size={38} />
          </div>
          <div>
            <h1 className="section-title" style={{ fontSize: '1.18rem', margin: 0 }}>
              {menu?.businessName ?? 'PLAY · CAFÉ'}
            </h1>
            <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Menú en vivo · Precios en $ y Bs
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {menu && (
            <span className="bcv-badge tabular" style={{ pointerEvents: 'none' }}>
              BCV Bs {formatRate(menu.bcvRate)}
            </span>
          )}
          <button
            type="button"
            id="btn-refresh-public-menu"
            className="btn btn-xs btn-secondary"
            onClick={() => {
              setLoading(true);
              setRefreshTick((n) => n + 1);
            }}
          >
            Actualizar
          </button>
        </div>
      </header>

      {loading && !menu ? (
        <div className="empty-state" style={{ padding: '40px 16px' }}>
          <h2 className="empty-state-title">Cargando menú…</h2>
        </div>
      ) : error ? (
        <div className="banner danger" role="alert">
          <span>{error}</span>
        </div>
      ) : (
        <>
          <SearchInput
            id="public-menu-search"
            value={query}
            onChange={setQuery}
            placeholder="Buscar plato, trago o cerveza..."
          />

          <div className="chips-scroll" role="tablist" aria-label="Categorías del menú">
            <button
              type="button"
              role="tab"
              aria-selected={category === '__all__'}
              className={`filter-chip ${category === '__all__' ? 'active' : ''}`}
              onClick={() => setCategory('__all__')}
            >
              Todo
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={category === cat}
                className={`filter-chip ${category === cat ? 'active' : ''}`}
                onClick={() => setCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>

          {groupedItems.length === 0 ? (
            <div className="empty-state">
              <h3 className="empty-state-title">Sin productos disponibles en este filtro</h3>
            </div>
          ) : (
            groupedItems.map((section) => (
              <section key={section.categoria} className="form-stack" style={{ gap: 8 }}>
                <h2
                  className="section-title"
                  style={{ fontSize: '1rem', marginTop: 6, color: 'var(--accent-strong)' }}
                >
                  {section.categoria}
                </h2>
                <div className="form-stack" style={{ gap: 8 }}>
                  {section.items.map((item) => {
                    const priceBs = menu ? usdToBs(item.precioUsd, menu.bcvRate) : 0;
                    return (
                      <article key={item.id} className="card form-stack" style={{ gap: 6 }}>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                            gap: 12,
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <strong style={{ fontSize: '0.98rem' }}>{item.nombre}</strong>
                            {item.description && (
                              <p
                                style={{
                                  margin: '3px 0 0',
                                  fontSize: '0.82rem',
                                  color: 'var(--text-secondary)',
                                  lineHeight: 1.35,
                                }}
                              >
                                {item.description}
                              </p>
                            )}
                          </div>
                          <div className="tabular" style={{ textAlign: 'right', flexShrink: 0 }}>
                            <div style={{ fontWeight: 900, fontSize: '1rem' }}>
                              {formatUsd(item.precioUsd)}
                            </div>
                            <div
                              style={{
                                fontSize: '0.78rem',
                                fontWeight: 700,
                                color: 'var(--lagoon-strong)',
                              }}
                            >
                              {formatBs(priceBs)}
                            </div>
                          </div>
                        </div>

                        {item.optionGroups && item.optionGroups.length > 0 && (
                          <div className="form-stack" style={{ gap: 4, marginTop: 2 }}>
                            {item.optionGroups.map((g) => (
                              <div
                                key={g.label}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  flexWrap: 'wrap',
                                  fontSize: '0.75rem',
                                  color: 'var(--text-muted)',
                                }}
                              >
                                <strong>{g.label}:</strong>
                                {g.choices.map((c) => (
                                  <span key={c.label} className="status-pill neutral">
                                    {c.label}
                                    {c.priceDeltaUsd ? ` +${formatUsd(c.priceDeltaUsd)}` : ''}
                                  </span>
                                ))}
                              </div>
                            ))}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            ))
          )}

          <footer
            style={{
              textAlign: 'center',
              fontSize: '0.76rem',
              color: 'var(--text-muted)',
              paddingTop: 12,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <IconCheck size={14} />
            <span>Carta digital actualizada automáticamente</span>
          </footer>
        </>
      )}
    </div>
  );
}
