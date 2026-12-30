import { useEffect, useMemo, useState } from 'react';
import { BrandLogo } from '../components/BrandLogo';
import { IconCheck, IconSearch } from '../components/Icons';
import { sortCategoriesByMenuOrder } from '../data/menuCatalog.ts';
import {
  buildPublicMenuDocument,
  type PublicMenuDocument,
} from '../data/publicMenu.ts';
import { loadState } from '../data/storage.ts';
import { fetchPublicMenuDoc } from '../firebase/db.ts';
import '../styles/public-menu.css';
import { formatBs, formatUsd, normalizeText, usdToBs } from '../utils/format.ts';

function getItemBadgeLabel(categoria: string, nombre: string): string | null {
  const cat = normalizeText(categoria);
  const name = normalizeText(nombre);
  if (cat === 'tobos' || name.includes('tobo')) return 'Por rondas';
  if (cat === 'servicios' || name.startsWith('servicio ')) return 'Servicio';
  return null;
}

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
          setError('No se pudo cargar la carta. Revisa tu conexión e intenta de nuevo.');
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
    <div className="pm-shell" id="public-menu-view">
      <div className="pm-container">
        <header className="pm-hero">
          <div className="pm-emblem">
            <BrandLogo size={42} />
          </div>
          <h1 className="pm-title">{menu?.businessName ?? 'PLAY · CAFÉ'}</h1>
          <p className="pm-tagline">Cócteles · Hamburguesas · Cervezas</p>
          <span className="pm-live-pill">
            <span className="pm-live-dot" aria-hidden="true" />
            <span>Carta en vivo · Precios en $ y Bs</span>
          </span>
        </header>

        {loading && !menu ? (
          <div className="pm-state-box">
            <h2 className="pm-state-title">Cargando carta…</h2>
            <p style={{ margin: 0, fontSize: '0.88rem' }}>
              Preparando platos y bebidas disponibles.
            </p>
          </div>
        ) : error ? (
          <div className="pm-state-box" role="alert">
            <h2 className="pm-state-title">No se pudo abrir la carta</h2>
            <p style={{ margin: '0 0 14px', fontSize: '0.88rem' }}>{error}</p>
            <button
              type="button"
              id="btn-refresh-public-menu"
              className="pm-refresh-btn"
              onClick={() => {
                setLoading(true);
                setRefreshTick((n) => n + 1);
              }}
            >
              Reintentar
            </button>
          </div>
        ) : (
          <>
            <div className="pm-controls">
              <div className="pm-search-wrap">
                <span className="pm-search-icon" aria-hidden="true">
                  <IconSearch size={17} />
                </span>
                <input
                  id="public-menu-search"
                  type="search"
                  className="pm-search-input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar plato, cóctel, cerveza…"
                  aria-label="Buscar en la carta"
                />
                {query && (
                  <button
                    type="button"
                    className="pm-search-clear"
                    onClick={() => setQuery('')}
                    aria-label="Limpiar búsqueda"
                  >
                    ×
                  </button>
                )}
              </div>

              <div className="pm-cats" role="tablist" aria-label="Categorías de la carta">
                <button
                  type="button"
                  role="tab"
                  aria-selected={category === '__all__'}
                  className={`pm-cat-chip ${category === '__all__' ? 'is-active' : ''}`}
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
                    className={`pm-cat-chip ${category === cat ? 'is-active' : ''}`}
                    onClick={() => setCategory(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {groupedItems.length === 0 ? (
              <div className="pm-state-box">
                <h2 className="pm-state-title">Sin resultados</h2>
                <p style={{ margin: 0, fontSize: '0.88rem' }}>
                  No hay productos disponibles con esa búsqueda.
                </p>
              </div>
            ) : (
              <main className="pm-sections">
                {groupedItems.map((section) => (
                  <section key={section.categoria} aria-label={section.categoria}>
                    <div className="pm-section-head">
                      <h2 className="pm-section-title">{section.categoria}</h2>
                      <span className="pm-section-count">
                        {section.items.length}{' '}
                        {section.items.length === 1 ? 'opción' : 'opciones'}
                      </span>
                    </div>

                    <div className="pm-list">
                      {section.items.map((item) => {
                        const priceBs = menu ? usdToBs(item.precioUsd, menu.bcvRate) : 0;
                        const badge = getItemBadgeLabel(item.categoria, item.nombre);
                        return (
                          <article key={item.id} className="pm-item">
                            <div className="pm-item-main">
                              <div className="pm-item-info">
                                <div className="pm-item-title-row">
                                  <h3 className="pm-item-name">{item.nombre}</h3>
                                  {badge && <span className="pm-item-badge">{badge}</span>}
                                </div>
                                {item.description && (
                                  <p className="pm-item-desc">{item.description}</p>
                                )}
                              </div>

                              <div className="pm-price-col">
                                <div className="pm-price-usd">{formatUsd(item.precioUsd)}</div>
                                <div className="pm-price-bs">{formatBs(priceBs)}</div>
                              </div>
                            </div>

                            {item.optionGroups && item.optionGroups.length > 0 && (
                              <div className="pm-options">
                                {item.optionGroups.map((g) => (
                                  <div key={g.label} className="pm-option-row">
                                    <span className="pm-option-label">{g.label}:</span>
                                    {g.choices.map((c) => (
                                      <span key={c.label} className="pm-option-chip">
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
                ))}
              </main>
            )}

            <footer className="pm-footer">
              <div className="pm-footer-note">
                <IconCheck size={14} />
                <span>Carta digital actualizada al momento</span>
              </div>
              <button
                type="button"
                id="btn-refresh-public-menu"
                className="pm-refresh-btn"
                onClick={() => {
                  setLoading(true);
                  setRefreshTick((n) => n + 1);
                }}
              >
                {loading ? 'Actualizando…' : 'Actualizar carta'}
              </button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
