// Japanese pitch accent: where the voice falls. Dictionaries give a number:
// 0 stays high, 1 falls after the first beat, and so on.

/** A reading cut into beats: きょう is きょ and う. */
export const beats = (reading: string): string[] => reading.match(/[^ャュョァィゥェォヮゃゅょぁぃぅぇぉゎ][ャュョァィゥェォヮゃゅょぁぃぅぇぉゎ]?/g) ?? [];

/** High or low for each beat, and after which beat the voice falls (−1 for none). */
export function contour(reading: string, accent: number): { beat: string; high: boolean; falls: boolean }[] {
  return beats(reading).map((beat, i) => {
    const high = accent === 0 ? i > 0 : accent === 1 ? i === 0 : i > 0 && i < accent;
    return { beat, high, falls: accent > 0 && i === accent - 1 };
  });
}
