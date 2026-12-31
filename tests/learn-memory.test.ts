import { expect, test } from "bun:test";
import { memoryIntent, selectMemories } from "../src/utils/learn-memory";

const rows = [
  { kind: "course", course_id: "other", summary: "Rekursion" },
  { kind: "course", course_id: "math", summary: "Partiell integration" },
  { kind: "recent", course_id: null, summary: "Gränsvärden" },
  { kind: "preference", course_id: null, summary: "Steg för steg" },
];
const notes = (text: string, course: string | null = "math") => {
  const intent = memoryIntent(text);
  return intent ? selectMemories(intent, course, rows) : [];
};

test("resume stays within a single course or standalone history", () => {
  expect(notes("Kan vi fortsätta där vi slutade?")).toEqual([
    "Senaste studieområde: Partiell integration",
  ]);
  expect(notes("Vad borde jag repetera?", null)).toEqual([
    "Senaste studieområde: Gränsvärden",
  ]);
  expect(notes("Vad pluggade vi sist?", "new")).toEqual([]);
});
test("no unrelated topic, even within a course", () => {
  expect(notes("Vad är derivatan av sin(x)?")).toEqual([]);
  expect(notes("Förklara binära sökträd")).toEqual([
    "Önskad förklaringsstil: Steg för steg",
  ]);
  expect(notes("Ge mig fler uppgifter om partiell integration")).toHaveLength(
    2,
  );
  expect(notes("Sammanfatta mina uppgifter om partiell integration")).toEqual(
    [],
  );
  expect(notes("Spara inte detta om integraler")).toEqual([]);
});
test("only fixed labels and explicit enduring preferences", () => {
  expect(memoryIntent("Förklara steg för steg")?.preference).toBeUndefined();
  expect(memoryIntent("Jag föredrar korta svar")?.preference).toBe(
    "Korta svar",
  );
  expect(
    memoryIntent("Jag föredrar inte korta svar")?.preference,
  ).toBeUndefined();
  expect(
    memoryIntent("Min e-post är foo@example.com, hjälp med rekursion")?.topic,
  ).toBe("Rekursion");
  expect(
    selectMemories(memoryIntent("Vad pluggade vi sist?")!, null, [
      { kind: "recent", course_id: null, summary: "arbitrary text" },
    ]),
  ).toEqual([]);
});
