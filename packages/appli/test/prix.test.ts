import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErreurApi } from '../src/api.ts';
import { chargerPrixUtilisateur, enregistrerPrix, libelleUnite, lirePrix, retablirPrix } from '../src/prix.ts';
import { supabase } from '../src/supabase.ts';

vi.mock('../src/supabase.ts', () => ({ supabase: { from: vi.fn() } }));

const from = vi.mocked(supabase.from);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('lirePrix', () => {
  it('accepte la virgule française, le point, les espaces et le symbole €', () => {
    expect(lirePrix('2,5')).toBe(2.5);
    expect(lirePrix('2.5')).toBe(2.5);
    expect(lirePrix('2.50 €')).toBe(2.5);
    expect(lirePrix(' 2,50 € ')).toBe(2.5);
    expect(lirePrix('2,50 €')).toBe(2.5);
    expect(lirePrix('12')).toBe(12);
  });

  it('arrondit au centime', () => {
    expect(lirePrix('1,234')).toBe(1.23);
    expect(lirePrix('1,235')).toBe(1.24);
  });

  it('borne de 0,01 € à 999,99 €', () => {
    expect(lirePrix('0,01')).toBe(0.01);
    expect(lirePrix('999,99')).toBe(999.99);
    expect(lirePrix('1000')).toBeNull();
    expect(lirePrix('999,999')).toBeNull(); // 1 000,00 une fois arrondi
    expect(lirePrix('0,004')).toBeNull(); // 0,00 une fois arrondi
  });

  it('refuse le vide, zéro, un négatif et ce qui n\'est pas un nombre', () => {
    for (const saisie of ['', '   ', '0', '0,00', '-1', '-2,5', 'abc', '2,5,1', '1e3', '€', '2 kg']) {
      expect(lirePrix(saisie), JSON.stringify(saisie)).toBeNull();
    }
  });
});

describe('libelleUnite', () => {
  it('donne l\'unité de prix de l\'ingrédient', () => {
    expect(libelleUnite('kg')).toBe('€/kg');
    expect(libelleUnite('L')).toBe('€/L');
    expect(libelleUnite('unite')).toBe('€/unité');
  });
});

describe('prix_utilisateur', () => {
  let enLigne: boolean;
  beforeEach(() => {
    enLigne = true;
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => enLigne);
  });

  it('chargerPrixUtilisateur lit la table et rend un dictionnaire ingrédient → prix', async () => {
    const select = vi.fn().mockResolvedValue({ data: [{ ingredient_id: 'riz', prix: 3.2 }, { ingredient_id: 'lait', prix: '1.15' }], error: null, status: 200 });
    from.mockReturnValue({ select } as never);
    expect(await chargerPrixUtilisateur()).toEqual({ riz: 3.2, lait: 1.15 });
    expect(from).toHaveBeenCalledWith('prix_utilisateur');
    expect(select).toHaveBeenCalledWith('ingredient_id,prix');
  });

  it('chargerPrixUtilisateur : hors ligne, rejet hors_ligne sans requête ; erreur de la base, rejet', async () => {
    enLigne = false;
    await expect(chargerPrixUtilisateur()).rejects.toMatchObject({ statut: 0, code: 'hors_ligne' });
    expect(from).not.toHaveBeenCalled();
    enLigne = true;
    from.mockReturnValue({ select: vi.fn().mockResolvedValue({ data: null, error: { message: 'x' }, status: 500 }) } as never);
    await expect(chargerPrixUtilisateur()).rejects.toBeInstanceOf(ErreurApi);
    from.mockReturnValue({ select: vi.fn().mockResolvedValue({ data: null, error: { message: 'Failed to fetch' }, status: 0 }) } as never);
    await expect(chargerPrixUtilisateur()).rejects.toMatchObject({ statut: 0, code: 'hors_ligne' });
  });

  it('enregistrerPrix fait un upsert sur la clé (utilisateur_id, ingredient_id)', async () => {
    const upsert = vi.fn().mockResolvedValue({ data: null, error: null, status: 201 });
    from.mockReturnValue({ upsert } as never);
    await enregistrerPrix('riz', 3.2);
    expect(from).toHaveBeenCalledWith('prix_utilisateur');
    expect(upsert).toHaveBeenCalledWith({ ingredient_id: 'riz', prix: 3.2 }, { onConflict: 'utilisateur_id,ingredient_id' });
  });

  it('enregistrerPrix : hors ligne ou en échec, rejet', async () => {
    enLigne = false;
    await expect(enregistrerPrix('riz', 3.2)).rejects.toMatchObject({ statut: 0, code: 'hors_ligne' });
    expect(from).not.toHaveBeenCalled();
    enLigne = true;
    from.mockReturnValue({ upsert: vi.fn().mockResolvedValue({ data: null, error: { message: 'x' }, status: 400 }) } as never);
    await expect(enregistrerPrix('riz', 3.2)).rejects.toMatchObject({ statut: 400, code: 'echec_serveur', details: ['x'] });
  });

  it('retablirPrix supprime la ligne de l\'ingrédient', async () => {
    const eq = vi.fn().mockResolvedValue({ data: null, error: null, status: 204 });
    const supprimer = vi.fn(() => ({ eq }));
    from.mockReturnValue({ delete: supprimer } as never);
    await retablirPrix('riz');
    expect(from).toHaveBeenCalledWith('prix_utilisateur');
    expect(eq).toHaveBeenCalledWith('ingredient_id', 'riz');
  });

  it('retablirPrix : hors ligne, rejet sans requête ; requête rejetée (réseau coupé), hors_ligne', async () => {
    enLigne = false;
    await expect(retablirPrix('riz')).rejects.toMatchObject({ statut: 0, code: 'hors_ligne' });
    expect(from).not.toHaveBeenCalled();
    enLigne = true;
    from.mockReturnValue({ delete: () => ({ eq: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')) }) } as never);
    await expect(retablirPrix('riz')).rejects.toMatchObject({ statut: 0, code: 'hors_ligne' });
  });
});
