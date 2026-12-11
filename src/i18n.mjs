import en from './locales/en.json' with { type: 'json' };
export const locale = 'en-US';
export function createTranslator(catalog = en, fallback = en) {
  return (id, values = {}) => {
    const source = Object.hasOwn(catalog, id) ? catalog : fallback;
    if (!Object.hasOwn(source, id)) throw new Error(`Unknown UI message: ${id}`);
    return source[id].replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g, (token, key) => Object.hasOwn(values, key) ? String(values[key]) : token);
  };
}
export const msg = createTranslator();
export const number = (value, options) => new Intl.NumberFormat(locale, options).format(value);
export const dateTime = (value, options) => new Intl.DateTimeFormat(locale, options).format(new Date(value));
