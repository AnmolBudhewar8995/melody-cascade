// Public-domain melodies, written out as notes and played by the in-game synth.
// Format: NOTE[:length in units]; "-" is a rest.
const AM = 'A2 E3 A3 -:3', EM = 'E2 E3 G#3 -:3';
const FE = 'E5 D#5 E5 B4 D5 C5 A4:3 C4 E4 A4 B4:3 E4 G#4 B4 C5:3 E4 E5 D#5 ' +
  'E5 D#5 E5 B4 D5 C5 A4:3 C4 E4 A4 B4:3 E4 C5 B4';
const FEB = `-:6 ${AM} ${EM} ${AM} -:6 ${AM} ${EM}`;
const TW = 'C5 C5 G5 G5 A5 A5 G5:2 F5 F5 E5 E5 D5 D5 C5:2';
const TWB = 'C3:2 C3:2 F3:2 C3:2 F3:2 C3:2 G2:2 C3:2';
const OJ = 'E5 E5 F5 G5 G5 F5 E5 D5 C5 C5 D5 E5';
const OJ2 = `${OJ} D5:1.5 C5:0.5 C5:2`;
const OJB = 'C3:4 G2:4 C3:4';

export const SONGS = [
  {
    id: 'twinkle', title: 'Twinkle Twinkle', by: 'Traditional', unit: 0.5, hold: 2,
    melody: `${TW} G5 G5 F5 F5 E5 E5 D5:2 G5 G5 F5 F5 E5 E5 D5:2 ${TW}`,
    bass: `${TWB} C3:2 G2:2 C3:2 G2:2 C3:2 G2:2 C3:2 G2:2 ${TWB}`,
  },
  {
    id: 'ode', title: 'Ode to Joy', by: 'Beethoven', unit: 0.44, hold: 2,
    melody: `${OJ} E5:1.5 D5:0.5 D5:2 ${OJ2} D5 D5 E5 C5 D5 E5:0.5 F5:0.5 E5 C5 ` +
      `D5 E5:0.5 F5:0.5 E5 D5 C5 D5 G4:2 ${OJ2}`,
    bass: `${OJB} C3:2 G2:2 ${OJB} G2:2 C3:2 G2:4 G2:4 G2:4 A2:2 G2:2 ${OJB} G2:2 C3:2`,
  },
  {
    id: 'elise', title: 'Für Elise', by: 'Beethoven', unit: 0.22, hold: 3,
    melody: `E5 D#5 ${FE} A4:3 B4 C5 D5 E5:3 G4 F5 E5 D5:3 F4 E5 D5 C5:3 E4 D5 C5 ` +
      `B4:3 E4 E5 D#5 ${FE} A4:6`,
    bass: `-:2 ${FEB} ${AM} C3 G3 C4 -:3 G2 G3 B3 -:3 ${AM} ${EM} ${FEB} A2:6`,
  },
];
