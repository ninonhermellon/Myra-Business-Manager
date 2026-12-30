// js/import-validator.js
export function validatePersonnelRow(row, index) {
  const errors = [];
  if (!row.nom || row.nom.trim().length < 2) errors.push(`Ligne ${index}: Nom invalide ou trop court.`);
  if (!row.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) errors.push(`Ligne ${index}: Format d'email invalide.`);
  if (row.telephone && !/^\+?[0-9\s\-]{8,15}$/.test(row.telephone)) errors.push(`Ligne ${index}: Format de téléphone invalide.`);
  if (!['owner', 'admin', 'manager', 'staff'].includes(row.role?.toLowerCase())) {
    errors.push(`Ligne ${index}: Rôle invalide. Valeurs acceptées: owner, admin, manager, staff.`);
  }
  return { isValid: errors.length === 0, errors };
}

export function processImportFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const workbook = XLSX.read(e.target.result, { type: 'binary' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const data = XLSX.utils.sheet_to_json(sheet);
        
        const results = { valid: [], invalid: [] };
        data.forEach((row, idx) => {
          const validation = validatePersonnelRow(row, idx + 2);
          if (validation.isValid) results.valid.push(row);
          else results.invalid.push({ row, errors: validation.errors });
        });
        resolve(results);
      } catch (err) {
        reject(new Error("Erreur de lecture du fichier : " + err.message));
      }
    };
    reader.readAsBinaryString(file);
  });
}
