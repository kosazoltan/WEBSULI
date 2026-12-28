/** Rövid koppintós lecke a tesztekhez (nem éles tananyag). */
import type { TapLesson, TapTask } from "../tap-lesson";

const task = (round: string, groups: number, size: number): TapTask => ({
  id: `${round}-${groups}x${size}`, topic: `${groups} · ${size}`, prompt: `Mennyi ${groups} · ${size}?`, say: `Mennyi ${groups}-szor ${size}?`, expression: `${groups} · ${size}`,
  picture: { item: "alma", box: "tanyer", groups: Array<number>(groups).fill(size) },
  options: [{ label: String(groups * size) }, { label: String(groups * size + size) }, { label: String(groups + size + 30) }, { label: String(groups * size + 1) }], correct: 0,
  hint: { text: `Számold csoportonként! ${groups} csoport van.`, say: "Számold csoportonként!", picture: { item: "gomb", box: "lap", groups: Array<number>(groups).fill(size) } },
});
const round = (id: string, title: string, size: number) => ({ id, title, intro: "Nézd a képet, és koppints!", say: "Nézd a képet, és koppints!", tasks: [2, 3, 4, 5, 6, 7, 8, 9].map((n) => task(id, n, size)) });

export const tapLessonFixture = (): TapLesson => ({
  version: 1, title: "Próbalecke koppintással", description: "Két rövid kör képekkel.", subject: "matematika", classroom: 2,
  rounds: [round("harmas", "A 3-as tábla", 3), round("negyes", "A 4-es tábla", 4)],
  parentGuide: ["Napi 5–10 perc elég."],
});
