import { supabase } from "~/db/supabase";

// Only fixed labels can be stored or reused. Never copy free text from a chat.
const topics: [string, RegExp][] = [
  ["Partiell integration", /partiell integration|integration by parts/i],
  [
    "Variabelsubstitution",
    /variabelsubstitution|substitutionsmetod|u-substitution/i,
  ],
  [
    "Taylorutveckling",
    /taylor(?:serie|utveckling|polynom| expansion| series)/i,
  ],
  ["Gränsvärden", /gränsvärd|limits? of/i],
  ["Differentialekvationer", /differentialekvation|differential equation/i],
  ["Derivator", /derivat|derivera/i],
  ["Integraler", /integral|integrera/i],
  ["Egenvärden", /egenvärd|eigenvalue/i],
  ["Matriser", /matris|matrices|matrix/i],
  ["Vektorer", /vektor|vector/i],
  ["Linjär algebra", /linjär algebra|linear algebra/i],
  ["Komplexa tal", /komplexa tal|complex numbers/i],
  ["Sannolikhet", /sannolikhet|probabilit/i],
  ["Normalfördelning", /normalfördelning|normal distribution/i],
  ["Hypotesprövning", /hypotesprövning|hypothesis testing/i],
  ["Binära sökträd", /binär[at]? sökträd|binary search tree/i],
  ["Rekursion", /rekursi|recursi/i],
  ["Sorteringsalgoritmer", /sorteringsalgoritm|sorting algorithm/i],
  ["Dynamisk programmering", /dynamisk programmering|dynamic programming/i],
  ["Objektorientering", /objektorient|object.oriented/i],
  ["Databaser", /databas|\bsql\b/i],
  ["Termodynamik", /termodynam|thermodynam/i],
  ["Elektromagnetism", /elektromagnet|electromagnet/i],
  ["Kretsanalys", /kretsanalys|circuit analysis/i],
  ["Fourieranalys", /fourier/i],
  ["Laplacetransform", /laplacetransform|laplace transform/i],
  ["Reglerteknik", /reglerteknik|control theory/i],
  ["Organisk kemi", /organisk kemi|organic chemistry/i],
  ["Redovisning", /redovisning|accounting/i],
  ["Mikroekonomi", /mikroekonomi|microeconomics/i],
];
const styles: [string, RegExp][] = [
  ["Steg för steg", /steg för steg|step by step/i],
  ["Korta svar", /korta svar|kortfattat|short answers/i],
  ["Utförliga svar", /utförliga svar|utförligt|detailed answers/i],
  ["Konkreta exempel", /konkreta exempel|concrete examples/i],
  ["Ledtrådar först", /ledtrådar först|hints first/i],
];
const resume =
  /^(?:(?:kan vi |vi )?fortsätt(?:a)? där vi slutade|vad (?:gjorde|pluggade|övade) vi (?:sist|senast|förra gången)|vad (?:borde|ska|behöver) jag (?:öva på|repetera|plugga)|(?:can we )?(?:continue|pick up) where we left off|what did we study last time)[.!? ]*$/i;
const practice =
  /övning|uppgifter|träna|öva|repetera|fler exempel|practice|exercises|more examples/i;
const explain = /förklara|hjälp mig förstå|explain|teach me/i;

export function memoryIntent(text: string) {
  if (
    !text.trim() ||
    /sammanfatta|summari[sz]e|utan minne|ignorera tidigare|glöm|forget|do not remember|spara inte|kom inte ihåg/i.test(
      text,
    )
  )
    return;
  const preference =
    /^(?:jag föredrar|kom ihåg att jag föredrar|förklara alltid|svara alltid|i prefer|always answer|always explain)\s/i.test(
      text.trim(),
    ) && !/\b(?:inte|not|never|aldrig)\b/i.test(text)
      ? styles.find(([, pattern]) => pattern.test(text))?.[0]
      : undefined;
  const topic = topics.find(([, pattern]) => pattern.test(text))?.[0];
  const continuing = resume.test(text.trim());
  if (!topic && !preference && !continuing && !explain.test(text)) return;
  return {
    topic,
    preference,
    continuing,
    practice: practice.test(text),
    style:
      !continuing && !preference && (practice.test(text) || explain.test(text)),
  };
}

type Intent = NonNullable<ReturnType<typeof memoryIntent>>;
type Memory = { kind: string; summary: string; course_id: string | null };
export function selectMemories(
  intent: Intent,
  courseId: string | null,
  rows: Memory[],
) {
  const result: string[] = [];
  const note = rows.find(
    (row) =>
      row.kind !== "preference" &&
      row.course_id === courseId &&
      topics.some(([label]) => label === row.summary) &&
      (intent.continuing || (intent.practice && intent.topic === row.summary)),
  );
  if (note) result.push("Senaste studieområde: " + note.summary);
  const style = rows.find(
    (row) =>
      row.kind === "preference" &&
      styles.some(([label]) => label === row.summary),
  );
  if (intent.style && style)
    result.push("Önskad förklaringsstil: " + style.summary);
  return result;
}

export async function prepareLearnMemory(
  userId: string,
  conversationId: string,
  courseId: string | null,
  text: string,
  firstQuestion: boolean,
) {
  const intent = memoryIntent(text);
  if (!intent || (intent.continuing && !firstQuestion)) return;
  const signal = AbortSignal.timeout(1500);
  const [settings, conversation] = await Promise.all([
    supabase
      .from("learn_memory_settings")
      .select("enabled,revision")
      .eq("user_id", userId)
      .abortSignal(signal)
      .maybeSingle(),
    supabase
      .from("conversations")
      .select("course_id")
      .eq("id", conversationId)
      .eq("user_id", userId)
      .eq("kind", "learn")
      .eq("memory_disabled", false)
      .abortSignal(signal)
      .maybeSingle(),
  ]);
  if (!settings.data?.enabled || conversation.data?.course_id !== courseId)
    return;
  const revision = settings.data.revision;
  const started = Date.now();
  let prompt = "";
  if (intent.continuing || intent.style) {
    // Fetch at most one matching topic and one explicit style preference.
    const latest = () =>
      supabase
        .from("learn_memories")
        .select("kind,summary,course_id")
        .eq("user_id", userId)
        .neq("conversation_id", conversationId)
        .or("expires_at.is.null,expires_at.gt." + new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(1)
        .abortSignal(signal);
    const topic = latest().eq("kind", courseId ? "course" : "recent");
    if (courseId) topic.eq("course_id", courseId);
    if (intent.topic) topic.eq("summary", intent.topic);
    const [study, style] = await Promise.all([
      intent.continuing || (intent.practice && intent.topic) ? topic : null,
      intent.style ? latest().eq("kind", "preference") : null,
    ]);
    const notes = selectMemories(intent, courseId, [
      ...(study?.data ?? []),
      ...(style?.data ?? []),
    ]);
    if (notes.length)
      prompt =
        "\nOptional study context: " +
        notes.join(". ") +
        ". Use only when directly relevant. Prioritize the current conversation. Never force connections, infer progress or mention memory unprompted.";
  }
  return {
    prompt,
    async save() {
      const base = {
        user_id: userId,
        conversation_id: conversationId,
        revision,
        created_at: new Date(started).toISOString(),
      };
      const rows = [];
      if (intent.topic)
        rows.push({
          ...base,
          kind: courseId ? "course" : "recent",
          course_id: courseId,
          summary: intent.topic,
          expires_at: new Date(
            started + (courseId ? 60 : 14) * 86400000,
          ).toISOString(),
        });
      if (intent.preference)
        rows.push({
          ...base,
          kind: "preference",
          course_id: null,
          summary: intent.preference,
          expires_at: null,
        });
      if (rows.length) {
        const { error } = await supabase
          .from("learn_memories")
          .upsert(rows, { onConflict: "conversation_id,kind" });
        if (error) throw error;
      }
    },
  };
}
