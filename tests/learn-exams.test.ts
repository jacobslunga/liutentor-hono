import { expect, test } from "bun:test";
import { learnExamTarget } from "../src/utils/learn-exams";

test("Learn resolves exam requests per message", () => {
  const target = (text: string) =>
    learnExamTarget(text, " tata41 ", [{ code: "TDDD78" }]);
  expect(target("Ge en översikt över gamla tentor")).toEqual({
    code: "TATA41",
  });
  expect(target("Tentor inom kurs <tata42>")).toEqual({ code: "TATA42" });
  expect(target("Past exams for @TDDD73")).toEqual({ code: "TDDD73" });
  expect(target("Förklara integraler")).toBeNull();
  expect(target("Tentor TATA41 och TATA42")).toEqual({ code: null });
  expect(learnExamTarget("Tentafrågor", "Matte", [])).toEqual({ code: null });
  expect(learnExamTarget("Omtentor", undefined, [{ code: "TATA41" }])).toEqual({
    code: "TATA41",
  });
});

test("a bare code can clarify the previous exam request", () => {
  expect(learnExamTarget("TATA41", undefined, [], "Visa gamla tentor")).toEqual(
    { code: "TATA41" },
  );
  expect(
    learnExamTarget("TATA41", undefined, [], "Visa kursplanen"),
  ).toBeNull();
});
