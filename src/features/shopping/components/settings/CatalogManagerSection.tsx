import React, { useMemo, useState } from 'react';
import { Pencil, Search, Star, Trash2, X } from 'lucide-react';
import { ConfirmDialog } from '../../../../core/components/ConfirmDialog';
import { SettingsSection } from '../../../../core/components/settings/CoreSettingsLayout';
import {
  FIELD_LIMITS,
  type CatalogProduct,
  type ShoppingList,
  type SortMode,
} from '../../types/shopping';
import { useShoppingStore } from '../../store/useShoppingStore';
import { compareAlphaEs, formatRelativeTimeEs, normalizeProductName } from '../../utils/normalize';
import { getSavedSort, saveSort } from '../../utils/sortPrefs';
import { SortControl } from '../SortControl';

interface CatalogManagerSectionProps {
  sectionNumber?: number;
}

export const CatalogManagerSection: React.FC<CatalogManagerSectionProps> = ({ sectionNumber }) => {
  const {
    lists,
    products,
    entries,
    renameProduct,
    toggleFavorite,
    deleteProductPermanently,
  } = useShoppingStore();

  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogSort, setCatalogSort] = useState<SortMode>(() => getSavedSort('catalog'));
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [editProdName, setEditProdName] = useState('');
  const [deletingProd, setDeletingProd] = useState<CatalogProduct | null>(null);

  const activeListsByProduct = useMemo(() => {
    const listMap = new Map(lists.map((l) => [l.id, l]));
    const map = new Map<string, ShoppingList[]>();
    for (const e of entries) {
      const loc = listMap.get(e.listId);
      if (!loc) continue;
      const arr = map.get(e.productId) ?? [];
      if (!arr.some((item) => item.id === loc.id)) {
        arr.push(loc);
      }
      map.set(e.productId, arr);
    }
    return map;
  }, [entries, lists]);

  const filteredCatalog = useMemo(() => {
    const norm = normalizeProductName(catalogSearch);
    const items = norm ? products.filter((p) => p.normalizedName.includes(norm)) : products;
    return [...items].sort((a, b) =>
      catalogSort === 'alpha' ? compareAlphaEs(a.name, b.name) : b.updatedAt - a.updatedAt
    );
  }, [products, catalogSearch, catalogSort]);

  return (
    <SettingsSection
      id="settings-catalog-heading"
      number={sectionNumber}
      title={`Gestión del Catálogo (${products.length})`}
      subtitle="Memoria de todos tus productos. Renombra, gestiona Favoritos o elimina definitivamente."
      headerRight={
        <SortControl
          value={catalogSort}
          onChange={(next) => {
            setCatalogSort(next);
            saveSort('catalog', next);
          }}
        />
      }
    >

      <div className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-3 border-b border-slate-100">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
              placeholder="Buscar en el catálogo..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-8 py-1.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-accent-500 focus:outline-none"
            />
            {catalogSearch && (
              <button
                type="button"
                onClick={() => setCatalogSearch('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {filteredCatalog.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-500">
            {products.length === 0
              ? 'Todavía no hay productos guardados en el catálogo.'
              : 'No hay productos que coincidan con tu búsqueda.'}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 max-h-[360px] overflow-y-auto">
            {filteredCatalog.map((prod) => {
              const isEditing = editingProdId === prod.id;
              const activeInLists = activeListsByProduct.get(prod.id) ?? [];

              return (
                <li
                  key={prod.id}
                  className="px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-slate-50/70"
                >
                  {isEditing ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const ok = await renameProduct(prod.id, editProdName);
                        if (ok) setEditingProdId(null);
                      }}
                      className="flex-1 flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        autoFocus
                        maxLength={FIELD_LIMITS.PRODUCT_NAME_MAX}
                        value={editProdName}
                        onChange={(e) => setEditProdName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setEditingProdId(null);
                        }}
                        className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-accent-500 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-accent-600 hover:bg-accent-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                      >
                        Guardar
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingProdId(null)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-800 truncate">{prod.name}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
                          <span>{formatRelativeTimeEs(prod.lastCheckedAt)}</span>
                          {activeInLists.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                Pendiente en{' '}
                                {activeInLists.map((loc, idx) => (
                                  <React.Fragment key={loc.id}>
                                    {idx > 0 && ', '}
                                    <span className="font-semibold" style={{ color: loc.color }}>
                                      {loc.name}
                                    </span>
                                  </React.Fragment>
                                ))}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void toggleFavorite(prod.id)}
                          aria-label={
                            prod.isFavorite ? 'Quitar de Favoritos' : 'Marcar como Favorito'
                          }
                          className={`w-8 h-8 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                            prod.isFavorite
                              ? 'text-amber-500 hover:bg-amber-50'
                              : 'text-slate-300 hover:text-amber-500 hover:bg-slate-100'
                          }`}
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${prod.isFavorite ? 'fill-current' : ''}`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProdId(prod.id);
                            setEditProdName(prod.name);
                          }}
                          aria-label={`Renombrar ${prod.name}`}
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingProd(prod)}
                          aria-label={`Eliminar definitivamente ${prod.name}`}
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deletingProd)}
        title={`¿Eliminar "${deletingProd?.name ?? ''}" definitivamente?`}
        description="Se borrará por completo del catálogo, de Favoritos y de cualquier lista donde esté pendiente. Esta acción no se puede deshacer."
        confirmLabel="Eliminar definitivamente"
        onCancel={() => setDeletingProd(null)}
        onConfirm={async () => {
          if (!deletingProd) return;
          const id = deletingProd.id;
          setDeletingProd(null);
          await deleteProductPermanently(id);
        }}
      />
    </SettingsSection>
  );
};
