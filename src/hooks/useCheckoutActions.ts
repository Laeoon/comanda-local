import { useRef, type Dispatch, type SetStateAction } from 'react';
import type { PendingReceiptUpload } from '../components/PaymentCollector';
import {
  normalizeBalancedAllocations,
  updateClosedTabPayments,
  type JuridicoPaymentEntry,
} from '../data/accounting.ts';
import {
  closeOpenTabAtomicDoc,
  decrementProductsStockTx,
  fetchPaymentReceiptDoc,
  partialPayOpenTabAtomicDoc,
  saveClosedTabDoc,
  saveJuridicoCheckDoc,
  settleClosedTabDebtDoc,
  voidClosedTabDebtDoc,
} from '../firebase/db.ts';
import type {
  AppSettings,
  AppState,
  AuditLogEntry,
  ClosedTab,
  JuridicoCheck,
  OpenTab,
  PaymentAllocation,
  PaymentChannelId,
  PaymentReceipt,
  Product,
  TabItem,
} from '../types.ts';
import {
  formatUsd,
  generateId,
  getBusinessDayKey,
  getChannelLabel,
  normalizeText,
  round2,
  usdToBs,
} from '../utils/format.ts';
import { buildPartialCheckoutPlan, buildTabItemNoteSummary } from '../utils/tabSplit.ts';
import type { AppPermissions, ShowToastFn } from './actionTypes.ts';

interface UseCheckoutActionsParams {
  useCloud: boolean;
  permissions: AppPermissions;
  actorUid: string;
  actorName: string;
  settings: AppSettings;
  products: Product[];
  openTabs: OpenTab[];
  closedTabs: ClosedTab[];
  localState: AppState;
  localReceipts: Record<string, PaymentReceipt>;
  setLocalState: Dispatch<SetStateAction<AppState>>;
  setLocalReceipts: Dispatch<SetStateAction<Record<string, PaymentReceipt>>>;
  setLocalJuridicoChecks: Dispatch<SetStateAction<Record<string, JuridicoCheck>>>;
  setSelectedTabId: Dispatch<SetStateAction<string | null>>;
  showToast: ShowToastFn;
}

export function useCheckoutActions({
  useCloud,
  permissions,
  actorUid,
  actorName,
  settings,
  products,
  openTabs,
  closedTabs,
  localState,
  localReceipts,
  setLocalState,
  setLocalReceipts,
  setLocalJuridicoChecks,
  setSelectedTabId,
  showToast,
}: UseCheckoutActionsParams) {
  const closingTabIdsRef = useRef<Set<string>>(new Set());

  // --- Pure helper for linking Pago Móvil receipts to payments (committed atomically with tab write) ---
  const prepareReceipts = (
    payments: PaymentAllocation[],
    receiptUploads: PendingReceiptUpload[] | undefined,
    meta: { dayKey: string; tabName: string; nowIso: string },
  ): { linkedPayments: PaymentAllocation[]; receipts: PaymentReceipt[] } => {
    if (!receiptUploads || receiptUploads.length === 0) {
      return { linkedPayments: payments, receipts: [] };
    }
    const uploadByIndex = new Map<number, PendingReceiptUpload>();
    const uploadQueueByChannel = new Map<PaymentChannelId, PendingReceiptUpload[]>();
    for (const u of receiptUploads) {
      if (typeof u.allocationIndex === 'number') {
        uploadByIndex.set(u.allocationIndex, u);
      } else {
        const list = uploadQueueByChannel.get(u.channelId) ?? [];
        list.push(u);
        uploadQueueByChannel.set(u.channelId, list);
      }
    }
    const receipts: PaymentReceipt[] = [];
    const linkedPayments = payments.map((p, idx) => {
      let upload = uploadByIndex.get(idx);
      if (!upload) {
        const queue = uploadQueueByChannel.get(p.channelId);
        if (queue && queue.length > 0) {
          upload = queue.shift();
        }
      }
      if (!upload) return p;
      const receiptId = generateId('rcpt');
      receipts.push({
        id: receiptId,
        dayKey: meta.dayKey,
        tabName: meta.tabName,
        channelId: p.channelId,
        channelLabel: p.labelSnapshot ?? getChannelLabel(p.channelId, settings.paymentChannels),
        amountBs: p.amountBs,
        amountUsd: p.amountUsd,
        reference: upload.reference || p.reference,
        dataUrl: upload.dataUrl,
        uploadedByUid: actorUid,
        uploadedByName: actorName,
        createdAt: meta.nowIso,
      });
      return {
        ...p,
        receiptId,
        reference: upload.reference || p.reference,
      };
    });
    return { linkedPayments, receipts };
  };

  const handleFetchReceipt = async (receiptId: string): Promise<PaymentReceipt | null> => {
    if (useCloud) {
      return fetchPaymentReceiptDoc(receiptId);
    }
    return localReceipts[receiptId] ?? null;
  };

  // --- Shared Closing Helper (Paid or Debt) ---
  const closeTabInternal = async (
    tabId: string,
    payload:
      | {
          status: 'paid';
          payments: PaymentAllocation[];
          tipUsd: number;
          tipBs: number;
          tipChannelId?: PaymentChannelId;
          receiptUploads?: PendingReceiptUpload[];
        }
      | {
          status: 'debt';
          debtNote: string;
        },
  ): Promise<boolean> => {
    if (closingTabIdsRef.current.has(tabId)) return false;
    const tab = openTabs.find((t) => t.id === tabId);
    if (!tab || tab.items.length === 0) return false;

    closingTabIdsRef.current.add(tabId);
    try {
      const now = new Date();
      const nowIso = now.toISOString();
      const dayKey = getBusinessDayKey(now, settings.shiftCutoffHour);
      const rateSnapshot = settings.bcvRate;
      const productMap = new Map(products.map((p) => [p.id, p]));

      const closedItems = tab.items.map((item) => {
        const liveProduct = productMap.get(item.productId);
        const extrasSum = (item.extras ?? []).reduce((s, e) => s + e.priceUsd, 0);
        const unitUsd = liveProduct ? round2(liveProduct.precioUsd + extrasSum) : item.precioUsd;
        const nombre = liveProduct ? liveProduct.nombre : item.nombre;
        const subtotalUsd = round2(unitUsd * item.cantidad);
        const subtotalBs = usdToBs(subtotalUsd, rateSnapshot);
        const noteSummary = buildTabItemNoteSummary(item);
        return {
          productId: item.productId,
          nombre,
          cantidad: item.cantidad,
          precioUnitarioUsd: unitUsd,
          subtotalUsd,
          subtotalBs,
          ...(noteSummary ? { noteSummary } : {}),
        };
      });

      const deliveryFeeUsd =
        tab.serviceType === 'delivery' ? round2(Math.max(0, tab.deliveryFeeUsd ?? 0)) : 0;
      const totalUsd = round2(
        closedItems.reduce((sum, i) => sum + i.subtotalUsd, 0) + deliveryFeeUsd,
      );
      const totalBs = usdToBs(totalUsd, rateSnapshot);

      const inheritedKind =
        tab.kind === 'detallado' || normalizeText(tab.nombre).startsWith('detallado')
          ? ('detallado' as const)
          : undefined;

      const sanitizedPayments =
        payload.status === 'paid'
          ? totalUsd === 0 && totalBs === 0
            ? []
            : normalizeBalancedAllocations(payload.payments, totalUsd, totalBs)
          : [];

      const { linkedPayments, receipts } =
        payload.status === 'paid' && sanitizedPayments.length > 0
          ? prepareReceipts(sanitizedPayments, payload.receiptUploads, {
              dayKey,
              tabName: tab.nombre,
              nowIso,
            })
          : { linkedPayments: [], receipts: [] };

      const closedRecord: ClosedTab =
        payload.status === 'debt'
          ? {
              id: generateId('debt'),
              nombre: tab.nombre,
              ...(inheritedKind ? { kind: inheritedKind } : {}),
              ...(tab.serviceType ? { serviceType: tab.serviceType } : {}),
              ...(deliveryFeeUsd > 0 ? { deliveryFeeUsd } : {}),
              closedAt: nowIso,
              dayKey,
              bcvRateSnapshot: rateSnapshot,
              status: 'debt',
              payments: [],
              tipUsd: 0,
              tipBs: 0,
              debtNote: payload.debtNote || undefined,
              closedByUid: actorUid,
              closedByName: actorName,
              totalUsd,
              totalBs,
              items: closedItems,
            }
          : {
              id: generateId('sale'),
              nombre: tab.nombre,
              ...(inheritedKind ? { kind: inheritedKind } : {}),
              ...(tab.serviceType ? { serviceType: tab.serviceType } : {}),
              ...(deliveryFeeUsd > 0 ? { deliveryFeeUsd } : {}),
              closedAt: nowIso,
              dayKey,
              bcvRateSnapshot: rateSnapshot,
              status: 'paid',
              payments: linkedPayments,
              tipUsd: round2(payload.tipUsd),
              tipBs: round2(payload.tipBs),
              tipChannelId: payload.tipChannelId,
              closedByUid: actorUid,
              closedByName: actorName,
              totalUsd,
              totalBs,
              items: closedItems,
            };

      // Deduct stock ONLY on closing (paid or debt) — including bottle service mixers!
      const soldQuantities = new Map<string, number>();
      for (const item of tab.items) {
        soldQuantities.set(item.productId, (soldQuantities.get(item.productId) ?? 0) + item.cantidad);
        for (const md of item.mixerDeductions ?? []) {
          soldQuantities.set(
            md.productId,
            (soldQuantities.get(md.productId) ?? 0) + md.qty * item.cantidad,
          );
        }
      }

      const remainingOpenTabs = openTabs.filter((t) => t.id !== tabId);
      const nextActiveTabId: string | null = null;
      const doneMsg =
        payload.status === 'debt'
          ? `Deuda registrada: ${tab.nombre} (${formatUsd(totalUsd)})`
          : `Cobrada ${tab.nombre}: ${formatUsd(totalUsd)}`;
      const doneTone = payload.status === 'debt' ? 'warn' : 'success';

      if (useCloud) {
        try {
          await closeOpenTabAtomicDoc(closedRecord, tabId, receipts);
          setSelectedTabId(nextActiveTabId);
          const txItems = Array.from(soldQuantities.entries()).map(([productId, sold]) => ({
            productId,
            sold,
          }));
          if (txItems.length > 0) {
            void decrementProductsStockTx(txItems).catch(() => undefined);
          }
          showToast(doneMsg, doneTone);
          return true;
        } catch (err: unknown) {
          console.error('[Comanda] closeOpenTabAtomicDoc:', err);
          const code =
            err && typeof err === 'object' && 'code' in err
              ? String((err as { code: unknown }).code)
              : '';
          showToast(
            code ? `No se pudo cerrar la cuenta (${code}).` : 'No se pudo cerrar la cuenta.',
            'danger',
          );
          return false;
        }
      }

      if (receipts.length > 0) {
        setLocalReceipts((prev) => {
          const next = { ...prev };
          for (const r of receipts) next[r.id] = r;
          return next;
        });
      }
      setSelectedTabId(nextActiveTabId);
      setLocalState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        products: prev.products.map((p) => {
          const sold = soldQuantities.get(p.id);
          return sold ? { ...p, stock: Math.max(0, p.stock - sold) } : p;
        }),
        openTabs: remainingOpenTabs,
        closedTabs: [closedRecord, ...prev.closedTabs],
        activeTabId: nextActiveTabId,
      }));
      showToast(doneMsg, doneTone);
      return true;
    } finally {
      closingTabIdsRef.current.delete(tabId);
    }
  };

  const handleCloseTabPaid = (
    tabId: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ): Promise<boolean> =>
    closeTabInternal(tabId, {
      status: 'paid',
      payments,
      tipUsd,
      tipBs,
      tipChannelId,
      receiptUploads,
    });

  const handleCloseTabAsDebt = (tabId: string, debtNote: string): Promise<boolean> =>
    closeTabInternal(tabId, { status: 'debt', debtNote });

  // Direct partial checkout ("Pago solo lo mío") without manually splitting the table
  const handlePartialPayTab = async (
    tabId: string,
    moves: ReadonlyArray<{ lineKey: string; quantity: number }>,
    payerName: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ): Promise<boolean> => {
    if (closingTabIdsRef.current.has(tabId)) return false;
    const tab = openTabs.find((t) => t.id === tabId);
    if (!tab || tab.items.length === 0) return false;

    const rateSnapshot = settings.bcvRate;
    const plan = buildPartialCheckoutPlan({
      tab,
      moves,
      products,
      bcvRate: rateSnapshot,
      payerName,
    });
    if (plan.totalMoved === 0) return false;

    closingTabIdsRef.current.add(tabId);
    try {
      const now = new Date();
      const nowIso = now.toISOString();
      const dayKey = getBusinessDayKey(now, settings.shiftCutoffHour);

      const normalizedPayments =
        plan.totalUsd === 0 && plan.totalBs === 0
          ? []
          : normalizeBalancedAllocations(payments, plan.totalUsd, plan.totalBs);

      const { linkedPayments, receipts } =
        normalizedPayments.length > 0
          ? prepareReceipts(normalizedPayments, receiptUploads, {
              dayKey,
              tabName: plan.ticketName,
              nowIso,
            })
          : { linkedPayments: [], receipts: [] };

      const inheritedKind =
        tab.kind === 'detallado' || normalizeText(tab.nombre).startsWith('detallado')
          ? ('detallado' as const)
          : undefined;

      const closedRecord: ClosedTab = {
        id: generateId('sale'),
        nombre: plan.ticketName,
        ...(inheritedKind ? { kind: inheritedKind } : {}),
        ...(tab.serviceType ? { serviceType: tab.serviceType } : {}),
        ...(plan.deliveryFeeUsd > 0 ? { deliveryFeeUsd: plan.deliveryFeeUsd } : {}),
        closedAt: nowIso,
        dayKey,
        bcvRateSnapshot: rateSnapshot,
        status: 'paid',
        payments: linkedPayments,
        tipUsd: round2(tipUsd),
        tipBs: round2(tipBs),
        tipChannelId: tipUsd > 0 ? tipChannelId : undefined,
        closedByUid: actorUid,
        closedByName: actorName,
        totalUsd: plan.totalUsd,
        totalBs: plan.totalBs,
        items: plan.closedItems,
      };

      const updatedOpenTab: OpenTab = {
        ...tab,
        updatedAt: nowIso,
        items: plan.nextSourceItems,
      };

      const remainingOpenTabs = plan.isFullClose
        ? openTabs.filter((t) => t.id !== tabId)
        : openTabs.map((t) => (t.id === tabId ? updatedOpenTab : t));
      const nextActiveTabId = plan.isFullClose ? null : tabId;
      const doneMsg = plan.isFullClose
        ? `Cobrada ${plan.ticketName}: ${formatUsd(plan.totalUsd)}`
        : `Cobro parcial: ${plan.ticketName} (${formatUsd(plan.totalUsd)})`;

      if (useCloud) {
        try {
          if (plan.isFullClose) {
            await closeOpenTabAtomicDoc(closedRecord, tabId, receipts);
            setSelectedTabId(nextActiveTabId);
          } else {
            await partialPayOpenTabAtomicDoc(closedRecord, updatedOpenTab, receipts);
          }
          if (plan.soldQuantities.length > 0) {
            void decrementProductsStockTx(plan.soldQuantities).catch(() => undefined);
          }
          showToast(doneMsg, 'success');
          return true;
        } catch (err: unknown) {
          console.error('[Comanda] partialPayOpenTab:', err);
          const code =
            err && typeof err === 'object' && 'code' in err
              ? String((err as { code: unknown }).code)
              : '';
          showToast(
            code ? `No se pudo cobrar (${code}).` : 'No se pudo registrar el cobro parcial.',
            'danger',
          );
          return false;
        }
      }

      if (receipts.length > 0) {
        setLocalReceipts((prev) => {
          const next = { ...prev };
          for (const r of receipts) next[r.id] = r;
          return next;
        });
      }
      const soldMap = new Map(plan.soldQuantities.map((s) => [s.productId, s.sold]));
      setSelectedTabId(nextActiveTabId);
      setLocalState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        products: prev.products.map((p) => {
          const sold = soldMap.get(p.id);
          return sold ? { ...p, stock: Math.max(0, p.stock - sold) } : p;
        }),
        openTabs: remainingOpenTabs,
        closedTabs: [closedRecord, ...prev.closedTabs],
        activeTabId: nextActiveTabId,
      }));
      showToast(doneMsg, 'success');
      return true;
    } finally {
      closingTabIdsRef.current.delete(tabId);
    }
  };

  // Immediate walk-up sale ("Detallado")
  const handleQuickDetailedSale = async (
    items: TabItem[],
    note: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ): Promise<boolean> => {
    if (items.length === 0) return false;

    const now = new Date();
    const nowIso = now.toISOString();
    const dayKey = getBusinessDayKey(now, settings.shiftCutoffHour);
    const rateSnapshot = settings.bcvRate;

    // Use the confirmed item price & label shown in DetailedSaleSheet so totals always
    // match the payment allocations the cashier just confirmed (avoiding rule mismatches
    // if a product price changed while the sheet was open).
    const closedItems = items.map((item) => {
      const unitUsd = round2(Math.max(0, item.precioUsd));
      const subtotalUsd = round2(unitUsd * item.cantidad);
      const subtotalBs = usdToBs(subtotalUsd, rateSnapshot);
      return {
        productId: item.productId,
        nombre: item.nombre,
        cantidad: item.cantidad,
        precioUnitarioUsd: unitUsd,
        subtotalUsd,
        subtotalBs,
      };
    });

    const totalUsd = round2(closedItems.reduce((sum, i) => sum + i.subtotalUsd, 0));
    const totalBs = usdToBs(totalUsd, rateSnapshot);
    const label = note ? `Detallado · ${note}` : 'Detallado';

    const sanitizedPayments =
      totalUsd === 0 && totalBs === 0
        ? []
        : normalizeBalancedAllocations(payments, totalUsd, totalBs);

    const { linkedPayments, receipts } =
      sanitizedPayments.length > 0
        ? prepareReceipts(sanitizedPayments, receiptUploads, {
            dayKey,
            tabName: label,
            nowIso,
          })
        : { linkedPayments: [], receipts: [] };

    const closedRecord: ClosedTab = {
      id: generateId('det'),
      nombre: label,
      kind: 'detallado',
      closedAt: nowIso,
      dayKey,
      bcvRateSnapshot: rateSnapshot,
      status: 'paid',
      payments: linkedPayments,
      tipUsd: round2(tipUsd),
      tipBs: round2(tipBs),
      tipChannelId,
      closedByUid: actorUid,
      closedByName: actorName,
      totalUsd,
      totalBs,
      items: closedItems,
    };

    const soldQty = new Map<string, number>();
    for (const item of items) {
      soldQty.set(item.productId, (soldQty.get(item.productId) ?? 0) + item.cantidad);
    }

    if (useCloud) {
      try {
        await saveClosedTabDoc(closedRecord, receipts);
        const txItems = Array.from(soldQty.entries()).map(([productId, sold]) => ({
          productId,
          sold,
          usageDelta: sold,
        }));
        if (txItems.length > 0) {
          void decrementProductsStockTx(txItems).catch(() => undefined);
        }
        showToast(`Detallado cobrado: ${formatUsd(totalUsd)}`, 'success');
        return true;
      } catch (err: unknown) {
        console.error('[Comanda] saveClosedTabDoc (detallado):', err);
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code: unknown }).code)
            : '';
        showToast(
          code === 'permission-denied'
            ? 'No se pudo registrar el detallado (sin permiso o validación).'
            : 'No se pudo registrar el detallado.',
          'danger',
        );
        return false;
      }
    }

    if (receipts.length > 0) {
      setLocalReceipts((prev) => {
        const next = { ...prev };
        for (const r of receipts) next[r.id] = r;
        return next;
      });
    }

    const prevProducts = localState.products;
    const prevClosedTabs = localState.closedTabs;
    setLocalState((prev) => ({
      ...prev,
      updatedAt: nowIso,
      products: prev.products.map((p) => {
        const sold = soldQty.get(p.id);
        if (!sold) return p;
        return {
          ...p,
          stock: Math.max(0, p.stock - sold),
          usageCount: p.usageCount + sold,
        };
      }),
      closedTabs: [closedRecord, ...prev.closedTabs],
    }));
    showToast(`Detallado cobrado: ${formatUsd(totalUsd)}`, 'success', () => {
      setLocalState((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        products: prevProducts,
        closedTabs: prevClosedTabs,
      }));
      showToast('Cobro detallado deshecho.', 'neutral');
    });
    return true;
  };

  // Manual invoicing verification toggle for juridical payments (Vzla Jurídico / Bancamiga Jurídico)
  const handleToggleJuridicoCheck = (entry: JuridicoPaymentEntry, checked: boolean) => {
    const record: JuridicoCheck = {
      id: entry.checkId,
      tabId: entry.tabId,
      dayKey: entry.dayKey,
      channelId: entry.channelId,
      checked,
      checkedAt: new Date().toISOString(),
      checkedByUid: actorUid,
      checkedByName: actorName,
    };

    if (useCloud) {
      void saveJuridicoCheckDoc(record)
        .then(() => {
          showToast(
            checked ? 'Marcado como facturado.' : 'Marcado como pendiente.',
            checked ? 'success' : 'neutral',
          );
        })
        .catch((err: unknown) => {
          console.error('[Comanda] saveJuridicoCheckDoc:', err);
          showToast('No se pudo actualizar el estado jurídico.', 'danger');
        });
    } else {
      setLocalJuridicoChecks((prev) => {
        const next = { ...prev, [record.id]: record };
        try {
          window.localStorage.setItem('comanda_local_juridico_checks_v1', JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
      showToast(
        checked ? 'Marcado como facturado.' : 'Marcado como pendiente.',
        checked ? 'success' : 'neutral',
      );
    }
  };

  // Settle an existing debt
  const handleSettleDebt = async (
    tabId: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ): Promise<boolean> => {
    if (closingTabIdsRef.current.has(tabId)) return false;
    const target = closedTabs.find((t) => t.id === tabId && t.status === 'debt');
    if (!target) return false;
    closingTabIdsRef.current.add(tabId);
    try {
      const nowIso = new Date().toISOString();
      const sanitizedPayments =
        target.totalUsd === 0 && target.totalBs === 0
          ? []
          : normalizeBalancedAllocations(payments, target.totalUsd, target.totalBs);
      const { linkedPayments, receipts } =
        sanitizedPayments.length > 0
          ? prepareReceipts(sanitizedPayments, receiptUploads, {
              dayKey: target.dayKey,
              tabName: target.nombre,
              nowIso,
            })
          : { linkedPayments: [], receipts: [] };

      const settled: ClosedTab = {
        ...target,
        status: 'paid',
        payments: linkedPayments,
        tipUsd: round2(target.tipUsd + tipUsd),
        tipBs: round2(target.tipBs + tipBs),
        tipChannelId: tipUsd > 0 ? tipChannelId : target.tipChannelId,
        settledAt: nowIso,
      };

      if (useCloud) {
        try {
          await settleClosedTabDebtDoc(
            tabId,
            {
              payments: linkedPayments,
              tipUsd: settled.tipUsd,
              tipBs: settled.tipBs,
              tipChannelId: settled.tipChannelId,
              settledAt: nowIso,
            },
            receipts,
          );
          showToast(`Deuda liquidada: ${target.nombre}.`, 'success');
          return true;
        } catch (err: unknown) {
          console.error('[Comanda] settleClosedTabDebtDoc:', err);
          const code =
            err && typeof err === 'object' && 'code' in err
              ? String((err as { code: unknown }).code)
              : '';
          showToast(
            code ? `No se pudo liquidar la deuda (${code}).` : 'No se pudo liquidar la deuda.',
            'danger',
          );
          return false;
        }
      }

      if (receipts.length > 0) {
        setLocalReceipts((prev) => {
          const next = { ...prev };
          for (const r of receipts) next[r.id] = r;
          return next;
        });
      }
      setLocalState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        closedTabs: prev.closedTabs.map((t) => (t.id === tabId ? settled : t)),
      }));
      showToast(`Deuda liquidada: ${target.nombre}.`, 'success');
      return true;
    } finally {
      closingTabIdsRef.current.delete(tabId);
    }
  };

  // Edit payment channel(s) on an already-paid closed tab (Boss/Admin or local mode)
  const handleUpdateClosedTabPayments = async (
    tabId: string,
    payments: PaymentAllocation[],
    tipUsd: number,
    tipBs: number,
    tipChannelId?: PaymentChannelId,
    receiptUploads?: PendingReceiptUpload[],
  ): Promise<boolean> => {
    if (!permissions.isAdmin) return false;
    const target = closedTabs.find((t) => t.id === tabId && t.status === 'paid');
    if (!target) return false;
    const nowIso = new Date().toISOString();
    const sanitizedPayments =
      target.totalUsd === 0 && target.totalBs === 0
        ? []
        : normalizeBalancedAllocations(payments, target.totalUsd, target.totalBs);
    const { linkedPayments, receipts } =
      sanitizedPayments.length > 0
        ? prepareReceipts(sanitizedPayments, receiptUploads, {
            dayKey: target.dayKey,
            tabName: target.nombre,
            nowIso,
          })
        : { linkedPayments: [], receipts: [] };
    const updated = updateClosedTabPayments(target, linkedPayments, {
      tipUsd,
      tipBs,
      tipChannelId,
    });

    if (useCloud) {
      try {
        await saveClosedTabDoc(updated, receipts);
        showToast(`Forma de pago actualizada: ${target.nombre}.`, 'success');
        return true;
      } catch (err: unknown) {
        console.error('[Comanda] saveClosedTabDoc (editPayment):', err);
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code: unknown }).code)
            : '';
        showToast(
          code
            ? `No se pudo guardar el cambio de pago (${code}).`
            : 'No se pudo guardar el cambio de pago.',
          'danger',
        );
        return false;
      }
    }

    if (receipts.length > 0) {
      setLocalReceipts((prev) => {
        const next = { ...prev };
        for (const r of receipts) next[r.id] = r;
        return next;
      });
    }
    setLocalState((prev) => ({
      ...prev,
      updatedAt: nowIso,
      closedTabs: prev.closedTabs.map((t) => (t.id === tabId ? updated : t)),
    }));
    showToast(`Forma de pago actualizada: ${target.nombre}.`, 'success');
    return true;
  };

  // Void an unpaid debt without impacting Fondo Caja or shift closure (Admin only + /auditLogs)
  const handleVoidDebt = async (
    tabId: string,
    reason: string,
    note: string,
  ): Promise<boolean> => {
    if (!permissions.isAdmin) {
      showToast('Solo Admin puede anular deudas.', 'warn');
      return false;
    }
    if (closingTabIdsRef.current.has(tabId)) return false;
    const target = closedTabs.find((t) => t.id === tabId && t.status === 'debt');
    if (!target) return false;
    const cleanReason = reason.trim().slice(0, 120);
    if (!cleanReason) return false;
    const cleanNote = note.trim().slice(0, 300);

    closingTabIdsRef.current.add(tabId);
    try {
      const nowIso = new Date().toISOString();
      const voidedTab: ClosedTab = {
        ...target,
        status: 'voided',
        payments: [],
        tipUsd: 0,
        tipBs: 0,
        voidReason: cleanReason,
        ...(cleanNote ? { voidNote: cleanNote } : {}),
        voidedAt: nowIso,
        voidedByUid: actorUid,
        voidedByName: actorName,
      };
      delete voidedTab.tipChannelId;
      delete voidedTab.settledAt;

      const auditEntry: AuditLogEntry = {
        id: generateId('audit'),
        action: 'void_debt',
        dayKey: target.dayKey,
        actorUid,
        actorName,
        targetId: target.id,
        targetLabel: target.nombre,
        reason: cleanReason,
        ...(cleanNote ? { note: cleanNote } : {}),
        amountUsd: target.totalUsd,
        amountBs: target.totalBs,
        createdAt: nowIso,
      };

      if (useCloud) {
        try {
          await voidClosedTabDebtDoc(
            tabId,
            {
              voidReason: cleanReason,
              ...(cleanNote ? { voidNote: cleanNote } : {}),
              voidedAt: nowIso,
              voidedByUid: actorUid,
              voidedByName: actorName,
            },
            auditEntry,
          );
          showToast(`Deuda anulada: ${target.nombre} (sin impacto en Caja).`, 'neutral');
          return true;
        } catch (err: unknown) {
          console.error('[Comanda] voidClosedTabDebtDoc:', err);
          const code =
            err && typeof err === 'object' && 'code' in err
              ? String((err as { code: unknown }).code)
              : '';
          showToast(
            code ? `No se pudo anular la deuda (${code}).` : 'No se pudo anular la deuda.',
            'danger',
          );
          return false;
        }
      }

      try {
        const raw = window.localStorage.getItem('comanda_local_audit_logs_v1');
        const prevLogs = raw ? (JSON.parse(raw) as AuditLogEntry[]) : [];
        window.localStorage.setItem(
          'comanda_local_audit_logs_v1',
          JSON.stringify([auditEntry, ...prevLogs].slice(0, 200)),
        );
      } catch {
        // Ignore storage quota errors
      }
      setLocalState((prev) => ({
        ...prev,
        updatedAt: nowIso,
        closedTabs: prev.closedTabs.map((t) => (t.id === tabId ? voidedTab : t)),
      }));
      showToast(`Deuda anulada: ${target.nombre} (sin impacto en Caja).`, 'neutral');
      return true;
    } finally {
      closingTabIdsRef.current.delete(tabId);
    }
  };

  return {
    handleFetchReceipt,
    handleCloseTabPaid,
    handleCloseTabAsDebt,
    handlePartialPayTab,
    handleQuickDetailedSale,
    handleToggleJuridicoCheck,
    handleSettleDebt,
    handleVoidDebt,
    handleUpdateClosedTabPayments,
  };
}
