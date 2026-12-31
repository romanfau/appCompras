import React, { useMemo, useState } from 'react';
import { BookOpen, Pencil, Search, Star, Trash2, X } from 'lucide-react';
import { useEscapeKey } from '../../../../core/hooks/useEscapeKey';
import {
  FIELD_LIMITS,
  type ShoppingList,
} from '../../types/shopping';
import { useShoppingStore } from '../../store/useShoppingStore';
import { compareAlphaEs, formatShortDateEs, normalizeProductName } from '../../utils/normalize';
import { PendingLocationsText } from '../PendingLocationsText';
import { SortControl } from '../SortControl';

export const CatalogManagerSection: React.FC = () => {
  const {
    lists,
    products,
    entries,
    renameProduct,
    toggleFavorite,
    deleteProductPermanently,
    getSortMode,
    setSortMode,
  } = useShoppingStore();

  const [catalogSearch, setCatalogSearch] = useState('');
  const catalogSort = getSortMode('catalog');
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [editProdName, setEditProdName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEscapeKey(Boolean(confirmDeleteId), () => setConfirmDeleteId(null));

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

  const countLabel =
    catalogSearch.trim().length > 0
      ? `${filteredCatalog.length} de ${products.length}`
      : products.length === 1
        ? '1 producto'
        : `${products.length} productos`;

  return (
    <div
      aria-labelledby="settings-catalog-heading"
      className="p-3 sm:p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5"
    >
      {/* Compact single-row header: Title + Count on left, Filter + Sort toggle on right */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <BookOpen className="w-3.5 h-3.5 text-accent-600 shrink-0" />
          <div className="flex items-baseline gap-2 min-w-0 flex-wrap">
            <h3
              id="settings-catalog-heading"
              className="text-xs font-bold text-slate-700 uppercase tracking-wider"
            >
              Catálogo de productos
            </h3>
            <span className="text-[11px] font-medium text-slate-500 tabular-nums">
              {countLabel}
            </span>
          </div>
        </div>

        <div className="flex items-center space-x-1.5 ml-auto flex-wrap gap-1.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
              placeholder="Filtrar..."
              aria-label="Filtrar catálogo de productos"
              className="pl-8 pr-6 py-1 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-accent-500 w-36 sm:w-44 transition"
            />
            {catalogSearch && (
              <button
                type="button"
                onClick={() => setCatalogSearch('')}
                aria-label="Limpiar filtro"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <SortControl
            value={catalogSort}
            onChange={(next) => {
              setSortMode('catalog', next);
            }}
          />
        </div>
      </div>

      <div className="rounded-xl bg-white border border-slate-200 shadow-2xs overflow-hidden">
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
              const isConfirmingDelete = confirmDeleteId === prod.id;
              const activeInLists = activeListsByProduct.get(prod.id) ?? [];

              return (
                <li
                  key={prod.id}
                  className={`px-3.5 py-2 transition-colors ${
                    isConfirmingDelete
                      ? 'bg-rose-50/70'
                      : 'flex items-center justify-between gap-2 hover:bg-slate-50/70'
                  }`}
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
                  ) : isConfirmingDelete ? (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-rose-900">
                          ¿Eliminar «{prod.name}» definitivamente?
                        </p>
                        <p className="text-[11px] text-rose-700/90 leading-snug">
                          {activeInLists.length > 0
                            ? `Se borrará del catálogo, Favoritos y ${activeInLists.length} ${activeInLists.length === 1 ? 'lista pendiente' : 'listas pendientes'}.`
                            : 'Se borrará del catálogo y de Favoritos (no se puede deshacer).'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            setConfirmDeleteId(null);
                            await deleteProductPermanently(prod.id);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Eliminar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-800 truncate">{prod.name}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
                          <span>{formatShortDateEs(prod.lastCheckedAt)}</span>
                          <PendingLocationsText lists={activeInLists} />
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
                            setConfirmDeleteId(null);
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
                          onClick={() => {
                            setEditingProdId(null);
                            setConfirmDeleteId(prod.id);
                          }}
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
    </div>
  );
};
