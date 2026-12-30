import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconAlert,
  IconCheck,
  IconChevronDown,
  IconCopy,
  IconEdit,
  IconPlus,
  IconSplit,
  IconTrash,
} from '../../components/Icons';
import { formatWhatsAppTabText } from '../../data/accounting.ts';
import { formatSelectedOptionsSummary, formatToboProgressSummary } from '../../data/options.ts';
import type { OpenTab, Product, TabItem, TabServiceType } from '../../types.ts';
import { copyPlainText } from '../../utils/clipboard.ts';
import {
  formatBs,
  formatUsd,
  parseDecimalInput,
  round2,
  usdToBs,
} from '../../utils/format.ts';
import {
  productHasModifiers,
  type ComandaConfirmedLine,
  type ComandaDraftLine,
  type ModifyingTarget,
} from './comandaHelpers';

interface ComandaTicketColumnProps {
  businessName: string;
  activeTab: OpenTab | null;
  openTabsCount: number;
  productMap: Map<string, Product>;
  draftLines: ComandaDraftLine[];
  draftUnits: number;
  confirmedLines: ComandaConfirmedLine[];
  stockWarningsCount: number;
  tabTotalUsd: number;
  tabTotalBs: number;
  bcvRate: number;
  canCharge: boolean;
  waiterLockedAfterFirstRound?: boolean;
  defaultDeliveryFeeUsd: number;
  canUpdateLineModifiers: boolean;
  onNotify: (message: string, tone?: 'success' | 'warn' | 'danger' | 'neutral') => void;
  onOpenNewTab: () => void;
  onOpenRename: () => void;
  onOpenDelete: () => void;
  onOpenSplit: (preselectLineKey?: string) => void;
  onOpenCheckout: () => void;
  onEditLineModifiers: (target: Extract<ModifyingTarget, { mode: 'edit' }>) => void;
  onUpdateTabService?: (tabId: string, serviceType: TabServiceType, deliveryFeeUsd?: number) => void;
  onUpdateDraftQty: (tabId: string, productId: string, delta: number) => void;
  onDiscardDraft: (tabId: string) => void;
  onRepeatLastRound: (tabId: string) => void;
  onCommitDraftRound: (tabId: string) => void;
  onSetConfirmedItemQty: (tabId: string, productId: string, nextQty: number) => void;
  onRequestRemoveSentLine?: (tab: OpenTab, item: TabItem, lineKey: string) => void;
  onOpenToboDelivery?: (tabId: string, item: TabItem, lineKey: string) => void;
}

export function ComandaTicketColumn({
  businessName,
  activeTab,
  openTabsCount,
  productMap,
  draftLines,
  draftUnits,
  confirmedLines,
  stockWarningsCount,
  tabTotalUsd,
  tabTotalBs,
  bcvRate,
  canCharge,
  waiterLockedAfterFirstRound = false,
  defaultDeliveryFeeUsd,
  canUpdateLineModifiers,
  onNotify,
  onOpenNewTab,
  onOpenRename,
  onOpenDelete,
  onOpenSplit,
  onOpenCheckout,
  onEditLineModifiers,
  onUpdateTabService,
  onUpdateDraftQty,
  onDiscardDraft,
  onRepeatLastRound,
  onCommitDraftRound,
  onSetConfirmedItemQty,
  onRequestRemoveSentLine,
  onOpenToboDelivery,
}: ComandaTicketColumnProps) {
  const [draftTrayExpanded, setDraftTrayExpanded] = useState(true);
  const [deliveryFeeDraft, setDeliveryFeeDraft] = useState<string | null>(null);
  const deliveryTimerRef = useRef<number | null>(null);
  const deliveryPendingRef = useRef<{ tabId: string; fee: number } | null>(null);
  const onUpdateTabServiceRef = useRef(onUpdateTabService);

  useEffect(() => {
    onUpdateTabServiceRef.current = onUpdateTabService;
  }, [onUpdateTabService]);

  const flushDeliveryFee = () => {
    if (deliveryTimerRef.current !== null) {
      window.clearTimeout(deliveryTimerRef.current);
      deliveryTimerRef.current = null;
    }
    const pending = deliveryPendingRef.current;
    if (pending) {
      deliveryPendingRef.current = null;
      onUpdateTabServiceRef.current?.(pending.tabId, 'delivery', pending.fee);
    }
  };

  useEffect(() => {
    return () => {
      if (deliveryTimerRef.current !== null) {
        window.clearTimeout(deliveryTimerRef.current);
      }
      const pending = deliveryPendingRef.current;
      if (pending) {
        deliveryPendingRef.current = null;
        onUpdateTabServiceRef.current?.(pending.tabId, 'delivery', pending.fee);
      }
    };
  }, []);

  const draftTotalUsd = useMemo(
    () => round2(draftLines.reduce((sum, l) => sum + l.subtotalUsd, 0)),
    [draftLines],
  );
  const draftTotalBs = useMemo(() => usdToBs(draftTotalUsd, bcvRate), [draftTotalUsd, bcvRate]);

  const lastRoundSummary = useMemo(() => {
    const items = activeTab?.lastRoundItems ?? [];
    if (items.length === 0) return null;
    const units = items.reduce((sum, i) => sum + i.cantidad, 0);
    const preview = items.map((i) => `${i.cantidad}× ${i.nombre}`).join(', ');
    return { units, preview };
  }, [activeTab]);

  return (
    <div className="comanda-ticket-col">
      {!activeTab ? (
        <div
          className="empty-state"
          id={openTabsCount > 0 ? 'comanda-neutral-state' : 'comanda-empty-state'}
        >
          <h2 className="empty-state-title">
            {openTabsCount > 0 ? 'Ninguna cuenta seleccionada' : 'Sin cuentas abiertas'}
          </h2>
          <p className="empty-state-text">
            {openTabsCount > 0
              ? `Elige una cuenta arriba (${openTabsCount} abierta${openTabsCount === 1 ? '' : 's'}) o crea una nueva.`
              : 'Crea una cuenta para empezar a tomar pedidos.'}
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onOpenNewTab}
            style={{ marginTop: 6 }}
          >
            <IconPlus size={18} />
            <span>Nueva cuenta</span>
          </button>
        </div>
      ) : (
        <>
          <div className="active-tab-bar">
            <div className="active-tab-title-wrap">
              <h2 className="active-tab-title">{activeTab.nombre}</h2>
              <span className="status-pill neutral tabular">
                {confirmedLines.reduce((sum, l) => sum + l.cantidad, 0)} uds
              </span>
            </div>
            <div className="active-tab-actions">
              {confirmedLines.length > 0 && (
                <>
                  <button
                    type="button"
                    id="btn-copy-tab"
                    className="icon-btn"
                    style={{ width: 38, height: 38 }}
                    onClick={async () => {
                      const text = formatWhatsAppTabText({
                        businessName,
                        tabName: activeTab.nombre,
                        items: confirmedLines.map((l) => ({
                          nombre: l.nombre,
                          cantidad: l.cantidad,
                          subtotalUsd: l.subtotalUsd,
                        })),
                        totalUsd: tabTotalUsd,
                        totalBs: tabTotalBs,
                        bcvRate,
                      });
                      const ok = await copyPlainText(text);
                      onNotify(
                        ok ? 'Cuenta copiada para WhatsApp.' : 'No se pudo copiar.',
                        ok ? 'success' : 'warn',
                      );
                    }}
                    aria-label="Copiar cuenta para WhatsApp"
                    title="Copiar cuenta"
                  >
                    <IconCopy size={16} />
                  </button>
                  {!waiterLockedAfterFirstRound && (
                    <button
                      type="button"
                      id="btn-split-tab"
                      className="btn btn-xs btn-secondary"
                      style={{ minHeight: 38, padding: '0 10px' }}
                      onClick={() => onOpenSplit()}
                      aria-label="Separar cuenta"
                      title="Separar cuenta"
                    >
                      <IconSplit size={16} />
                      <span>Separar</span>
                    </button>
                  )}
                </>
              )}
              {!waiterLockedAfterFirstRound && (
                <>
                  <button
                    type="button"
                    id="btn-rename-tab"
                    className="icon-btn"
                    style={{ width: 38, height: 38 }}
                    onClick={onOpenRename}
                    aria-label="Renombrar cuenta"
                    title="Renombrar cuenta"
                  >
                    <IconEdit size={16} />
                  </button>
                  <button
                    type="button"
                    id="btn-delete-tab"
                    className="icon-btn"
                    style={{ width: 38, height: 38, color: 'var(--danger-text)' }}
                    onClick={onOpenDelete}
                    aria-label="Cancelar cuenta"
                    title="Cancelar cuenta"
                  >
                    <IconTrash size={16} />
                  </button>
                </>
              )}
            </div>
          </div>

          {waiterLockedAfterFirstRound && (
            <div className="banner neutral" id="waiter-hybrid-banner" style={{ marginBottom: 8 }}>
              <span>
                Primer pedido enviado: solo podés sumar cervezas/tobos. Otros cambios los registra Caja.
              </span>
            </div>
          )}

          {onUpdateTabService && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                flexWrap: 'wrap',
                marginBottom: 8,
              }}
            >
              {(
                [
                  ['local', 'En local'],
                  ['llevar', 'Para llevar'],
                  ['delivery', 'Delivery'],
                ] as const
              ).map(([svc, label]) => {
                const active = (activeTab.serviceType ?? 'local') === svc;
                return (
                  <button
                    key={svc}
                    type="button"
                    className={`filter-chip ${active ? 'active' : ''}`}
                    onClick={() =>
                      onUpdateTabService(
                        activeTab.id,
                        svc,
                        svc === 'delivery'
                          ? (activeTab.deliveryFeeUsd ?? defaultDeliveryFeeUsd)
                          : 0,
                      )
                    }
                  >
                    {label}
                  </button>
                );
              })}
              {activeTab.serviceType === 'delivery' && (
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span>Envío $:</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="field-input tabular"
                    style={{ width: 68, minHeight: 32, padding: '0 8px', fontSize: '0.82rem' }}
                    value={
                      deliveryFeeDraft ??
                      String(activeTab.deliveryFeeUsd ?? defaultDeliveryFeeUsd)
                    }
                    onChange={(e) => {
                      const raw = e.target.value;
                      setDeliveryFeeDraft(raw);
                      const val = parseDecimalInput(raw);
                      const safeFee = Number.isFinite(val) && val >= 0 ? round2(val) : 0;
                      deliveryPendingRef.current = { tabId: activeTab.id, fee: safeFee };
                      if (deliveryTimerRef.current !== null) {
                        window.clearTimeout(deliveryTimerRef.current);
                      }
                      deliveryTimerRef.current = window.setTimeout(() => {
                        flushDeliveryFee();
                      }, 450);
                    }}
                    onBlur={() => {
                      flushDeliveryFee();
                      setDeliveryFeeDraft(null);
                    }}
                    aria-label="Costo de delivery en dólares"
                  />
                </label>
              )}
            </div>
          )}

          {stockWarningsCount > 0 && (
            <div className="banner danger">
              <IconAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                {stockWarningsCount === 1
                  ? '1 producto supera el stock disponible.'
                  : `${stockWarningsCount} productos superan el stock disponible.`}
              </span>
            </div>
          )}

          {/* 1-Tap Repeat Last Round Shortcut (when no draft active) */}
          {draftLines.length === 0 && lastRoundSummary && (
            <button
              type="button"
              id="btn-repeat-round"
              className="repeat-round-btn"
              onClick={() => onRepeatLastRound(activeTab.id)}
            >
              <div style={{ minWidth: 0 }}>
                <div>↻ Repetir última ronda (+{lastRoundSummary.units})</div>
                <div
                  style={{
                    fontSize: '0.75rem',
                    color: 'var(--text-secondary)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {lastRoundSummary.preview}
                </div>
              </div>
              <span className="status-pill ok">+1 toque</span>
            </button>
          )}

          {/* NUEVA RONDA TRAY (Pinned in thumb zone on mobile = ZERO layout shift; docked inline in ticket column on desktop) */}
          {draftLines.length > 0 && (
            <section
              className="draft-tray"
              id="draft-round-card"
              aria-label="Nueva ronda por confirmar"
            >
              <div className="draft-round-head">
                <button
                  type="button"
                  id="btn-toggle-draft-tray"
                  className="draft-round-title tabular"
                  onClick={() => setDraftTrayExpanded((v) => !v)}
                  aria-expanded={draftTrayExpanded}
                >
                  <span>Nueva ronda</span>
                  <span className="status-pill debt">+{draftUnits}</span>
                  <IconChevronDown
                    size={15}
                    style={{
                      transform: draftTrayExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                      transition: 'transform 0.15s ease',
                    }}
                  />
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="tabular" style={{ fontSize: '0.84rem', fontWeight: 800 }}>
                    {formatUsd(draftTotalUsd)}{' '}
                    <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                      ({formatBs(draftTotalBs)})
                    </span>
                  </span>
                  <button
                    type="button"
                    id="btn-discard-round"
                    className="btn btn-xs btn-ghost"
                    onClick={() => onDiscardDraft(activeTab.id)}
                  >
                    Descartar
                  </button>
                </div>
              </div>

              {draftTrayExpanded && (
                <div className="draft-tray-items">
                  {draftLines.map((line) => {
                    const modParts = [
                      line.mixerLabel ? `Con ${line.mixerLabel}` : '',
                      line.removed?.length ? `Sin ${line.removed.join(', ')}` : '',
                      line.extras?.length
                        ? `+ ${line.extras.map((e) => e.label).join(', ')}`
                        : '',
                      line.note ? line.note : '',
                    ].filter(Boolean);
                    return (
                      <div
                        key={line.lineKey}
                        id={`draft-line-${line.lineKey}`}
                        className={`draft-line-row ${line.exceedsStock ? 'stock-warn' : ''}`}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                            {line.nombre}
                          </div>
                          {modParts.length > 0 && (
                            <div
                              style={{
                                fontSize: '0.72rem',
                                color: 'var(--teal-accent)',
                                fontWeight: 600,
                              }}
                            >
                              {modParts.join(' · ')}
                            </div>
                          )}
                          <div
                            className="tabular"
                            style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}
                          >
                            {formatUsd(line.subtotalUsd)} · {formatBs(line.subtotalBs)}
                            {line.alreadyConfirmed > 0
                              ? ` · ya tiene ${line.alreadyConfirmed}`
                              : ''}
                          </div>
                        </div>
                        <div className="qty-stepper">
                          <button
                            type="button"
                            id={`draft-minus-${line.lineKey}`}
                            className={`qty-btn ${line.cantidad === 1 ? 'minus-remove' : ''}`}
                            style={{ width: 36, height: 34 }}
                            onClick={() =>
                              onUpdateDraftQty(activeTab.id, line.lineId ?? line.productId, -1)
                            }
                            aria-label={`Restar 1 ${line.nombre} de la ronda`}
                          >
                            −
                          </button>
                          <span className="qty-value tabular">{line.cantidad}</span>
                          <button
                            type="button"
                            id={`draft-plus-${line.lineKey}`}
                            className="qty-btn plus"
                            style={{ width: 36, height: 34 }}
                            onClick={() =>
                              onUpdateDraftQty(activeTab.id, line.lineId ?? line.productId, 1)
                            }
                            aria-label={`Sumar 1 ${line.nombre} a la ronda`}
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                id="btn-commit-round"
                className="btn btn-primary btn-block"
                onClick={() => onCommitDraftRound(activeTab.id)}
              >
                <IconCheck size={18} />
                <span>Confirmar ronda (+{draftUnits})</span>
              </button>
            </section>
          )}

          {/* EN CUENTA (Confirmed items — protected by confirmation prompt) */}
          {confirmedLines.length === 0 ? (
            <div className="empty-state">
              <h3 className="empty-state-title">Cuenta vacía</h3>
              <p className="empty-state-text">
                {draftLines.length > 0
                  ? 'Confirma la nueva ronda para sumarla.'
                  : 'Busca arriba o toca un producto.'}
              </p>
            </div>
          ) : (
            <section aria-label="Productos en cuenta" className="form-stack" style={{ gap: 8 }}>
              <div className="section-header">
                <span className="mono-kicker">En cuenta</span>
                <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  Toca − / + para corregir
                </span>
              </div>
              <div className="order-lines" id="active-order-lines">
                {confirmedLines.map((line) => {
                  const hasStockIssue = line.exceedsOwnStock || line.exceedsCombinedStock;
                  const unitBs = usdToBs(line.unitUsd, bcvRate);
                  const modParts = [
                    formatSelectedOptionsSummary(line.selectedOptions),
                    line.isTobo
                      ? formatToboProgressSummary(line.toboDelivered ?? 0, line.toboTotal ?? 10)
                      : '',
                    line.mixerLabel ? `Con ${line.mixerLabel}` : '',
                    line.removed?.length ? `Sin ${line.removed.join(', ')}` : '',
                    line.extras?.length
                      ? `+ ${line.extras.map((e) => e.label).join(', ')}`
                      : '',
                    line.note ? line.note : '',
                  ].filter(Boolean);
                  const targetKey = line.lineId ?? line.productId;
                  return (
                    <div
                      key={line.lineKey}
                      className={`order-line ${hasStockIssue ? 'stock-warn' : ''}`}
                      id={`order-line-${line.lineKey}`}
                    >
                      <div className="order-line-top">
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: 9,
                            minWidth: 0,
                            flex: 1,
                          }}
                        >
                          <span className="confirmed-qty-chip">{line.cantidad}×</span>
                          <div className="order-line-info">
                            <div className="order-line-name">
                              {line.nombre}
                              {line.isTobo && (
                                <span
                                  className={`status-pill tabular ${
                                    (line.toboDelivered ?? 0) >= (line.toboTotal ?? 10)
                                      ? 'ok'
                                      : 'debt'
                                  }`}
                                  style={{ marginLeft: 6, fontSize: '0.68rem' }}
                                >
                                  {line.toboDelivered ?? 0}/{line.toboTotal ?? 10}
                                </span>
                              )}
                              {line.prepStatus === 'ready' && (
                                <span
                                  className="status-pill ok"
                                  style={{ marginLeft: 6, fontSize: '0.68rem' }}
                                >
                                  Listo
                                </span>
                              )}
                            </div>
                            {modParts.length > 0 && (
                              <div
                                style={{
                                  fontSize: '0.74rem',
                                  color: 'var(--teal-accent)',
                                  fontWeight: 600,
                                  marginTop: 2,
                                }}
                              >
                                {modParts.join(' · ')}
                              </div>
                            )}
                            <div className="order-line-unit tabular">
                              {formatUsd(line.unitUsd)} · {formatBs(unitBs)} c/u
                            </div>
                          </div>
                        </div>
                        <div className="order-line-subtotal tabular">
                          <div className="order-line-usd">{formatUsd(line.subtotalUsd)}</div>
                          <div className="order-line-bs">{formatBs(line.subtotalBs)}</div>
                        </div>
                      </div>

                      <div className="order-line-bottom">
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          {!waiterLockedAfterFirstRound && (
                            <div className="qty-stepper">
                              <button
                                type="button"
                                id={`qty-minus-${line.lineKey}`}
                                className={`qty-btn ${line.cantidad === 1 ? 'minus-remove' : ''}`}
                                onClick={() => {
                                  if (
                                    onRequestRemoveSentLine &&
                                    (line.stockDeducted || line.prepStatus)
                                  ) {
                                    onRequestRemoveSentLine(activeTab, line, targetKey);
                                  } else {
                                    onSetConfirmedItemQty(
                                      activeTab.id,
                                      targetKey,
                                      Math.max(0, line.cantidad - 1),
                                    );
                                  }
                                }}
                                aria-label={`Restar 1 ${line.nombre} de la cuenta`}
                              >
                                −
                              </button>
                              <span className="qty-value tabular">{line.cantidad}</span>
                              <button
                                type="button"
                                id={`qty-plus-${line.lineKey}`}
                                className="qty-btn plus"
                                onClick={() =>
                                  onSetConfirmedItemQty(
                                    activeTab.id,
                                    targetKey,
                                    line.cantidad + 1,
                                  )
                                }
                                aria-label={`Sumar 1 ${line.nombre} en la cuenta`}
                              >
                                +
                              </button>
                            </div>
                          )}
                          {!waiterLockedAfterFirstRound &&
                            (() => {
                              const prod = productMap.get(line.productId);
                              const showOptionsLabel =
                                productHasModifiers(prod) || modParts.length > 0;
                              if (!prod || !canUpdateLineModifiers) return null;
                              return (
                                <button
                                  type="button"
                                  id={`line-options-${line.lineKey}`}
                                  className="btn btn-xs btn-secondary"
                                  onClick={() =>
                                    onEditLineModifiers({
                                      mode: 'edit',
                                      tabId: activeTab.id,
                                      lineKey: targetKey,
                                      product: prod,
                                      initialSelection: {
                                        quantity: line.cantidad,
                                        removed: line.removed,
                                        extras: line.extras,
                                        selectedOptions: line.selectedOptions,
                                        mixerLabel: line.mixerLabel,
                                        note: line.note,
                                      },
                                    })
                                  }
                                >
                                  {showOptionsLabel ? 'Opciones' : 'Nota'}
                                </button>
                              );
                            })()}
                          {line.isTobo &&
                            (line.toboDelivered ?? 0) < (line.toboTotal ?? 10) &&
                            onOpenToboDelivery && (
                              <button
                                type="button"
                                className="btn btn-xs btn-lagoon"
                                onClick={() => onOpenToboDelivery(activeTab.id, line, targetKey)}
                              >
                                + Tanda
                              </button>
                            )}
                          {!waiterLockedAfterFirstRound && (
                            <button
                              type="button"
                              id={`qty-split-${line.lineKey}`}
                              className="btn btn-xs btn-ghost"
                              onClick={() => onOpenSplit(line.lineKey)}
                            >
                              Separar
                            </button>
                          )}
                        </div>

                        {hasStockIssue ? (
                          <span className="stock-alert-inline tabular">
                            <IconAlert size={14} />
                            {line.availableStock === 0
                              ? 'Sin stock'
                              : line.exceedsOwnStock
                                ? `Supera stock (${line.availableStock} disp.)`
                                : `${line.totalReserved} en mesas / ${line.availableStock} disp.`}
                          </span>
                        ) : (
                          <span className="status-pill neutral tabular">
                            Stock: {line.availableStock}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Checkout Bar (Sticky bottom on mobile when no draft active; always docked inside right ticket on desktop) */}
          {confirmedLines.length > 0 && (
            <div
              className={`checkout-bar ${draftLines.length > 0 ? 'desktop-only' : ''}`}
              id="comanda-checkout-bar"
            >
              <div className="checkout-totals tabular">
                <div className="checkout-label">Total · {activeTab.nombre}</div>
                <div className="checkout-usd">{formatUsd(tabTotalUsd)}</div>
                <div className="checkout-bs">{formatBs(tabTotalBs)}</div>
              </div>
              {canCharge && (
                <button
                  type="button"
                  id="btn-open-checkout"
                  className="checkout-cta"
                  onClick={onOpenCheckout}
                >
                  <IconCheck size={20} />
                  <span>Cobrar</span>
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
