import { validatePersonnelRow } from '../../js/import-validator.js';

describe('Validation Import Personnel', () => {
  it('doit rejeter un email invalide', () => {
    const result = validatePersonnelRow({ nom: 'Jean', email: 'jean.sans-at', role: 'staff' }, 1);
    expect(result.isValid).toBe(false);
    expect(result.errors[0]).toContain('Format d\'email invalide');
  });

  it('doit accepter une ligne valide', () => {
    const result = validatePersonnelRow({ nom: 'Marie', email: 'marie@myra.cg', telephone: '+242 06 123 4567', role: 'manager' }, 1);
    expect(result.isValid).toBe(true);
  });
});
