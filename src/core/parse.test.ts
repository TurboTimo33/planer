import { describe, expect, it } from 'vitest';
import { appointmentIcs } from './ics';
import { newItem } from './ops';
import { parseQuick, splitPastedLines } from './parse';

const MON = '2027-01-04';

describe('Schnelle Eingabe', () => {
  it('„Friseur Mi 15 Uhr“ → Termin', () => {
    expect(parseQuick('Friseur Mi 15 Uhr', MON)).toEqual({
      title: 'Friseur',
      date: '2027-01-06',
      time: '15:00',
      deadline: undefined,
      isAppointment: true,
    });
  });

  it('verschiedene Schreibweisen', () => {
    expect(parseQuick('Zahnarzt morgen um 9:30', MON)).toMatchObject({ title: 'Zahnarzt', date: '2027-01-05', time: '09:30' });
    expect(parseQuick('Treffen mit Anna am Freitag 18 Uhr', MON)).toMatchObject({ title: 'Treffen mit Anna', date: '2027-01-08', time: '18:00' });
    expect(parseQuick('Arzt 12.2. 10 Uhr', MON)).toMatchObject({ title: 'Arzt', date: '2027-02-12', time: '10:00' });
    expect(parseQuick('Call nächsten Montag 14:00', MON)).toMatchObject({ title: 'Call', date: '2027-01-11' });
  });

  it('ohne Uhrzeit kein Termin, normale Wörter bleiben', () => {
    expect(parseQuick('Mail an Person X', MON)).toMatchObject({ title: 'Mail an Person X', isAppointment: false, date: undefined });
    expect(parseQuick('So viel lesen', MON)).toMatchObject({ title: 'So viel lesen', date: undefined });
    expect(parseQuick('Uni-Aufgabe 13b', MON)).toMatchObject({ title: 'Uni-Aufgabe 13b', isAppointment: false });
  });

  it('„bis Fr“ wird Deadline', () => {
    expect(parseQuick('Hausarbeit abgeben bis Freitag', MON)).toMatchObject({ title: 'Hausarbeit abgeben', deadline: '2027-01-08', isAppointment: false });
  });
});

describe('Mehrzeiliges Einfügen', () => {
  it('Apple-Notizen-Liste wird zu einzelnen Einträgen', () => {
    const text = 'Montag\n- Mail an Person X\n☐ Uni-Aufgabe 13b\n\n• Krafttraining\nDienstag, 5.1.\n1. Hanteltraining';
    expect(splitPastedLines(text)).toEqual(['Mail an Person X', 'Uni-Aufgabe 13b', 'Krafttraining', 'Hanteltraining']);
  });
});

describe('Kalender-Export', () => {
  it('Termin mit Erinnerung vor dem Losgehen', () => {
    const a = newItem({ title: 'Friseur', kind: 'appointment', date: '2027-01-06', time: '15:00', durationMin: 45, travelMin: 30, location: 'Hauptstr. 1' }, '2027-01-04T09:00:00');
    const ics = appointmentIcs(a, new Date('2027-01-04T09:00:00Z'));
    expect(ics).toContain('DTSTART:20270106T150000');
    expect(ics).toContain('DTEND:20270106T154500');
    expect(ics).toContain('TRIGGER:-PT45M');
    expect(ics).toContain('LOCATION:Hauptstr. 1');
  });
});
