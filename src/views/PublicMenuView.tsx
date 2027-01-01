import { useEffect, useMemo, useState } from 'react';
import { BrandLogo } from '../components/BrandLogo';
import { IconSearch } from '../components/Icons';
import { sortCategoriesByMenuOrder } from '../data/menuCatalog.ts';
import {
  buildPublicMenuDocument,
  resolvePublicBrandName,
  sortPublicMenuItems,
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
          setError('No se pudo cargar el menú. Revisa tu conexión.');
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const brandName = resolvePublicBrandName(menu?.businessName);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${brandName} — Menú Digital`;
    return () => {
      document.title = previousTitle;
    };
  }, [brandName]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of menu?.items ?? []) {
      if (item.categoria) set.add(item.categoria);
    }
    return sortCategoriesByMenuOrder(set);
  }, [menu]);

  useEffect(() => {
    if (!menu || menu.items.length === 0) return;
    const sectionsMap = new Map<string, typeof menu.items>();
    for (const item of menu.items) {
      const list = sectionsMap.get(item.categoria) ?? [];
      list.push(item);
      sectionsMap.set(item.categoria, list);
    }
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'CafeOrCoffeeShop',
      name: brandName,
      url: 'https://laeoon.github.io/comanda-local/?menu=1',
      hasMenu: {
        '@type': 'Menu',
        name: `${brandName} — Menú`,
        hasMenuSection: sortCategoriesByMenuOrder(sectionsMap.keys()).map((cat) => ({
          '@type': 'MenuSection',
          name: cat,
          hasMenuItem: sortPublicMenuItems(sectionsMap.get(cat) ?? []).map((item) => ({
            '@type': 'MenuItem',
            name: item.nombre,
            ...(item.description ? { description: item.description } : {}),
            offers: {
              '@type': 'Offer',
              priceCurrency: 'USD',
              price: item.precioUsd.toFixed(2),
            },
          })),
        })),
      },
    };
    const scriptId = 'play-cafe-menu-jsonld';
    let script = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.type = 'application/ld+json';
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify(jsonLd);
    return () => {
      document.getElementById(scriptId)?.remove();
    };
  }, [menu, brandName]);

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
      items: sortPublicMenuItems(map.get(cat) ?? []),
    }));
  }, [menu, category, query]);

  return (
    <div className="pm-shell" id="public-menu-view">
      <div className="pm-container">
        <header className="pm-header">
          <div className="pm-header-logo" aria-hidden="true">
            <BrandLogo size={36} />
          </div>
          <div className="pm-header-copy">
            <h1 className="pm-brand">{brandName}</h1>
            <p className="pm-subtitle">Cócteles · Burgers · Cervezas</p>
          </div>
        </header>

        {loading && !menu ? (
          <div className="pm-state-box">
            <h2 className="pm-state-title">Cargando…</h2>
          </div>
        ) : error ? (
          <div className="pm-state-box" role="alert">
            <h2 className="pm-state-title">No se pudo cargar</h2>
            <p style={{ margin: 0 }}>{error}</p>
          </div>
        ) : (
          <>
            <div className="pm-sticky-bar">
              <div className="pm-search-wrap">
                <span className="pm-search-icon" aria-hidden="true">
                  <IconSearch size={16} />
                </span>
                <input
                  id="public-menu-search"
                  type="search"
                  className="pm-search-input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar en el menú..."
                  aria-label="Buscar en el menú"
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

              <div className="pm-cats-mask">
                <div className="pm-cats" role="tablist" aria-label="Categorías">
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
            </div>

            {groupedItems.length === 0 ? (
              <div className="pm-state-box">
                <h2 className="pm-state-title">Sin resultados</h2>
              </div>
            ) : (
              <main className="pm-sections">
                {groupedItems.map((section) => (
                  <section key={section.categoria} aria-label={section.categoria}>
                    <div className="pm-section-head">
                      <h2 className="pm-section-title">{section.categoria}</h2>
                      <span className="pm-section-accent" aria-hidden="true" />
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
              <BrandLogo size={18} />
              <span>{brandName}</span>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
