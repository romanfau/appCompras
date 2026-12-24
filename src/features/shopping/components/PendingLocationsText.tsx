import React from 'react';
import type { ShoppingList } from '../types/shopping';

interface PendingLocationsTextProps {
  lists: readonly ShoppingList[];
  prefix?: string;
}

/**
 * Renders a compact inline colored list of locations where a product is pending,
 * preceded by a middle-dot separator (e.g. "· Pendiente en SanAgus, Sejas").
 */
export const PendingLocationsText: React.FC<PendingLocationsTextProps> = ({
  lists,
  prefix = 'Pendiente en',
}) => {
  if (lists.length === 0) return null;

  return (
    <>
      <span aria-hidden="true">·</span>
      <span>
        {prefix}{' '}
        {lists.map((loc, idx) => (
          <React.Fragment key={loc.id}>
            {idx > 0 && ', '}
            <span className="font-semibold" style={{ color: loc.color }}>
              {loc.name}
            </span>
          </React.Fragment>
        ))}
      </span>
    </>
  );
};
