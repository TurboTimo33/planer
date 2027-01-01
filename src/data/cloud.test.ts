import { describe, expect, it } from 'vitest';
import { newItem } from '../core/ops';
import { DEFAULT_SETTINGS, type AppData } from '../core/types';
import { parseBackup } from './backup';
import { authToken, backupPayload, decodeRecoveryCode, decryptText, encodeRecoveryCode, encryptText, generateSecret, setupSql } from './cloud';

const cloud = { url: 'https://abc.supabase.co', anonKey: 'sb_publishable_xyz', secret: generateSecret() };

describe('Online-Sicherung', () => {
  it('verschlüsselt und entschlüsselt verlustfrei, Server sieht nur Zeichensalat', async () => {
    const text = JSON.stringify({ title: 'Hausarbeit äöüß', notes: 'geheim' });
    const payload = await encryptText(text, cloud.secret);
    expect(payload).not.toContain('Hausarbeit');
    expect(payload).not.toContain('geheim');
    expect(await decryptText(payload, cloud.secret)).toBe(text);
  });

  it('mit falschem Schlüssel nicht lesbar', async () => {
    const payload = await encryptText('geheim', cloud.secret);
    await expect(decryptText(payload, generateSecret())).rejects.toThrow();
  });

  it('der Server-Schlüssel (authToken) ist nicht der Schlüssel zum Entschlüsseln', async () => {
    const token = await authToken(cloud.secret);
    expect(token).not.toBe(cloud.secret);
    const payload = await encryptText('geheim', cloud.secret);
    await expect(decryptText(payload, token)).rejects.toThrow();
    // Das SQL enthält weder den Schlüssel noch den authToken, nur dessen Hash
    const sql = await setupSql(cloud.secret);
    expect(sql).not.toContain(cloud.secret);
    expect(sql).not.toContain(token);
  });

  it('Sicherungscode enthält alles zum Wiederherstellen', () => {
    const code = encodeRecoveryCode(cloud);
    expect(code.startsWith('PLANER1-')).toBe(true);
    expect(decodeRecoveryCode(`  ${code}\n`)).toEqual(cloud);
    expect(() => decodeRecoveryCode('irgendwas')).toThrow(/kein Planer-Sicherungscode/);
  });

  it('gesicherte Daten lassen sich als Backup laden, Zugangsdaten sind nicht enthalten', async () => {
    const data: AppData = {
      items: [newItem({ title: 'Laufen', kind: 'routine', recurrence: { type: 'daily' } }, '2027-01-01T08:00:00')],
      goals: [{ id: 'g', title: 'Halbmarathon', createdAt: '2027-01-01T08:00:00', status: 'active' }],
      completions: [],
      settings: { ...DEFAULT_SETTINGS, cloud },
    };
    const json = backupPayload(data);
    expect(json).not.toContain(cloud.secret);
    const restored = parseBackup(await decryptText(await encryptText(json, cloud.secret), cloud.secret));
    expect(restored.items).toEqual(data.items);
    expect(restored.goals).toEqual(data.goals);
    expect(restored.settings.cloud).toBeUndefined();
  });
});
