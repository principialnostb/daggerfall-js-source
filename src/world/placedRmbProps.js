import catalogue from './art/rmbFurnishingCatalogue.json' with { type: 'json' };

// These records replace authored RMB billboards, including DET aliases.
// Dungeon treasure continues to resolve its own records through its own pass.
export const placedRmbProp = id => Object.hasOwn(catalogue, id) ? catalogue[id] : null;
export const placedRmbPropIds = Object.keys(catalogue);
