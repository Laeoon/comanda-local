import { useState } from 'react';
import { BottomSheet } from './BottomSheet';
import { IconCheck, IconPlus, IconTrash } from './Icons';
import { getDefaultOptionGroupsForProductId } from '../data/options.ts';
import type { Product, ProductOptionChoice, ProductOptionGroup, StockItem } from '../types.ts';
import { parseDecimalInput, round2 } from '../utils/format.ts';

interface ProductOptionsEditorSheetProps {
  product: Product | null;
  stockItems: StockItem[];
  onClose: () => void;
  onSave: (productId: string, optionGroups: ProductOptionGroup[]) => void;
}

export function ProductOptionsEditorSheet({
  product,
  stockItems,
  onClose,
  onSave,
}: ProductOptionsEditorSheetProps) {
  return (
    <BottomSheet
      open={Boolean(product)}
      title={product ? `Opciones · ${product.nombre}` : 'Opciones del producto'}
      onClose={onClose}
      id="product-options-editor-sheet"
      variant="drawer"
    >
      {product && (
        <ProductOptionsEditorBody
          key={product.id}
          product={product}
          stockItems={stockItems}
          onClose={onClose}
          onSave={onSave}
        />
      )}
    </BottomSheet>
  );
}

function ProductOptionsEditorBody({
  product,
  stockItems,
  onClose,
  onSave,
}: {
  product: Product;
  stockItems: StockItem[];
  onClose: () => void;
  onSave: (productId: string, optionGroups: ProductOptionGroup[]) => void;
}) {
  const [groups, setGroups] = useState<ProductOptionGroup[]>(() =>
    (product.optionGroups ?? []).map((g) => ({
      ...g,
      choices: g.choices.map((c) => ({ ...c })),
    })),
  );
  const [newGroupLabel, setNewGroupLabel] = useState('');
  const [newGroupCount, setNewGroupCount] = useState('1');
  const [newGroupRepeat, setNewGroupRepeat] = useState(false);

  const defaultPreset = getDefaultOptionGroupsForProductId(product.id);
  const relevantStock = stockItems.filter((s) =>
    product.station === 'cocina' ? s.area === 'cocina' : s.area !== 'cocina',
  );

  const handleAddGroup = () => {
    const label = newGroupLabel.trim();
    if (!label) return;
    const req = Math.max(1, Math.min(24, Math.floor(Number(newGroupCount) || 1)));
    setGroups((prev) => [
      ...prev,
      {
        id: `grp_${Date.now().toString(36)}`,
        label,
        requiredCount: req,
        allowRepeat: req > 1 ? true : newGroupRepeat,
        choices: [],
      },
    ]);
    setNewGroupLabel('');
    setNewGroupCount('1');
    setNewGroupRepeat(false);
  };

  const updateGroup = (idx: number, patch: Partial<ProductOptionGroup>) => {
    setGroups((prev) => prev.map((g, i) => (i === idx ? { ...g, ...patch } : g)));
  };

  const addChoice = (groupIdx: number) => {
    setGroups((prev) =>
      prev.map((g, i) =>
        i === groupIdx
          ? {
              ...g,
              choices: [
                ...g.choices,
                { id: `ch_${Date.now().toString(36)}_${g.choices.length}`, label: 'Nueva opción' },
              ],
            }
          : g,
      ),
    );
  };

  const updateChoice = (
    groupIdx: number,
    choiceIdx: number,
    patch: Partial<ProductOptionChoice>,
  ) => {
    setGroups((prev) =>
      prev.map((g, i) =>
        i === groupIdx
          ? {
              ...g,
              choices: g.choices.map((c, j) => (j === choiceIdx ? { ...c, ...patch } : c)),
            }
          : g,
      ),
    );
  };

  const removeChoice = (groupIdx: number, choiceIdx: number) => {
    setGroups((prev) =>
      prev.map((g, i) =>
        i === groupIdx ? { ...g, choices: g.choices.filter((_, j) => j !== choiceIdx) } : g,
      ),
    );
  };

  const handleSave = () => {
    const cleaned = groups
      .map((g) => ({
        ...g,
        label: g.label.trim() || 'Opciones',
        requiredCount: Math.max(1, Math.min(24, Math.floor(g.requiredCount || 1))),
        choices: g.choices
          .map((c) => ({
            ...c,
            label: c.label.trim(),
          }))
          .filter((c) => c.label.length > 0),
      }))
      .filter((g) => g.choices.length > 0);
    onSave(product.id, cleaned);
    onClose();
  };

  return (
    <div className="form-stack">
      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
        Configura grupos como Pan, Proteínas o Sabores. No modifica el precio base del producto.
      </p>

      {defaultPreset && (
        <button
          type="button"
          className="btn btn-xs btn-secondary"
          onClick={() => setGroups(defaultPreset)}
        >
          Cargar opciones sugeridas para este plato
        </button>
      )}

      {groups.map((g, gIdx) => (
        <div key={g.id} className="card-elevated form-stack" style={{ gap: 8 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              type="text"
              className="field-input"
              style={{ flex: 2, minWidth: 120 }}
              value={g.label}
              onChange={(e) => updateGroup(gIdx, { label: e.target.value })}
              aria-label="Nombre del grupo"
            />
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.78rem' }}>
              <span>Cant.</span>
              <input
                type="number"
                min={1}
                max={24}
                className="field-input tabular"
                style={{ width: 58 }}
                value={g.requiredCount}
                onChange={(e) =>
                  updateGroup(gIdx, {
                    requiredCount: Math.max(1, Math.min(24, Number(e.target.value) || 1)),
                  })
                }
              />
            </label>
            <button
              type="button"
              className="btn btn-xs btn-danger"
              onClick={() => setGroups((prev) => prev.filter((_, i) => i !== gIdx))}
              aria-label={`Quitar grupo ${g.label}`}
            >
              <IconTrash size={14} />
            </button>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.78rem', fontWeight: 700 }}>
            <input
              type="checkbox"
              checked={Boolean(g.allowRepeat)}
              onChange={(e) => updateGroup(gIdx, { allowRepeat: e.target.checked })}
            />
            <span>Permitir repetir opciones (ej. mixto 3 queso + 3 chistorra)</span>
          </label>

          <div className="form-stack" style={{ gap: 6 }}>
            {g.choices.map((c, cIdx) => (
              <div
                key={c.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr auto',
                  gap: 6,
                  alignItems: 'center',
                }}
              >
                <input
                  type="text"
                  className="field-input"
                  value={c.label}
                  onChange={(e) => updateChoice(gIdx, cIdx, { label: e.target.value })}
                  placeholder="Opción"
                />
                <select
                  className="field-input"
                  value={c.stockId ?? ''}
                  onChange={(e) =>
                    updateChoice(gIdx, cIdx, { stockId: e.target.value || undefined })
                  }
                  aria-label="Insumo vinculado"
                >
                  <option value="">Sin insumo</option>
                  {relevantStock.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nombre}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-xs btn-ghost"
                  onClick={() => removeChoice(gIdx, cIdx)}
                  aria-label="Quitar opción"
                >
                  ×
                </button>
                <input
                  type="text"
                  inputMode="decimal"
                  className="field-input tabular"
                  style={{ fontSize: '0.78rem', minHeight: 34 }}
                  value={c.qtyPerUnit !== undefined ? String(c.qtyPerUnit) : '1'}
                  onChange={(e) => {
                    const parsed = parseDecimalInput(e.target.value);
                    updateChoice(gIdx, cIdx, {
                      qtyPerUnit:
                        e.target.value.trim() !== '' && Number.isFinite(parsed) && parsed > 0
                          ? round2(parsed)
                          : 1,
                    });
                  }}
                  placeholder="Desc. (1)"
                  aria-label="Cantidad de insumo descontada por opción"
                />
                <input
                  type="text"
                  inputMode="decimal"
                  className="field-input tabular"
                  style={{ fontSize: '0.78rem', minHeight: 34 }}
                  value={c.priceDeltaUsd !== undefined ? String(c.priceDeltaUsd) : ''}
                  onChange={(e) => {
                    const parsed = parseDecimalInput(e.target.value);
                    updateChoice(gIdx, cIdx, {
                      priceDeltaUsd:
                        e.target.value.trim() !== '' && Number.isFinite(parsed) && parsed >= 0
                          ? round2(parsed)
                          : undefined,
                    });
                  }}
                  placeholder="Recargo $ (0)"
                />
              </div>
            ))}
            <button
              type="button"
              className="btn btn-xs btn-secondary"
              onClick={() => addChoice(gIdx)}
            >
              <IconPlus size={14} />
              <span>Agregar opción</span>
            </button>
          </div>
        </div>
      ))}

      {/* Add New Group */}
      <div className="card-elevated form-stack" style={{ gap: 8 }}>
        <span className="field-label" style={{ marginBottom: 0 }}>
          Nuevo grupo de opciones
        </span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <input
            type="text"
            className="field-input"
            style={{ flex: 2, minWidth: 140 }}
            value={newGroupLabel}
            onChange={(e) => setNewGroupLabel(e.target.value)}
            placeholder="Ej. Sabores, Pan, Proteínas..."
          />
          <input
            type="number"
            min={1}
            max={24}
            className="field-input tabular"
            style={{ width: 64 }}
            value={newGroupCount}
            onChange={(e) => setNewGroupCount(e.target.value)}
            aria-label="Cantidad requerida"
          />
          <button type="button" className="btn btn-sm btn-secondary" onClick={handleAddGroup}>
            + Grupo
          </button>
        </div>
      </div>

      <button type="button" id="btn-save-product-options" className="btn btn-lg btn-primary btn-block" onClick={handleSave}>
        <IconCheck size={18} />
        <span>Guardar opciones</span>
      </button>
    </div>
  );
}
