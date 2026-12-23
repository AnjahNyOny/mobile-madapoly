/**
 * kv.ts — Petit stockage clé/valeur persistant (téléphone et web).
 * Sans le module natif (ancien build), tout devient inactif au lieu de planter.
 */
let backend: any = null;
try {
  backend = require('@react-native-async-storage/async-storage').default;
} catch {
  // module natif absent
}

export const readJson = async <T>(key: string): Promise<T | null> => {
  try {
    const raw = await backend?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const writeJson = async (key: string, value: unknown) => {
  try {
    await backend?.setItem(key, JSON.stringify(value));
  } catch {
    // stockage plein ou indisponible : la partie continue
  }
};

export const removeKey = async (key: string) => {
  try {
    await backend?.removeItem(key);
  } catch {}
};
