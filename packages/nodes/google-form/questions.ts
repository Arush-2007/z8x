import type { FormQuestion, Json } from "@z8x/core/contracts";
import type { GoogleAnswer } from "./form";

/** One part of a form, as Google gives it, with the kinds that hold questions. */
export interface GoogleItem {
  title?: string;
  questionItem?: { question?: GoogleQuestion };
  /** A grid: each of its rows is a question of its own. */
  questionGroupItem?: {
    questions?: GoogleQuestion[];
    grid?: { columns?: { type?: string } };
  };
}

interface GoogleQuestion {
  questionId?: string;
  choiceQuestion?: { type?: string };
  rowQuestion?: { title?: string };
}

export interface KnownQuestion extends FormQuestion {
  /** People can tick several answers, so its answer is a list. */
  isList: boolean;
}

const SEVERAL = "CHECKBOX";

/** The questions in the order of the form, without headings and pictures. */
export function questionsIn(items: GoogleItem[]): KnownQuestion[] {
  const all = items.flatMap(({ title, questionItem, questionGroupItem }) => {
    const { questions = [], grid } = questionGroupItem ?? {};
    const alone = questionItem?.question;
    return [
      ...(alone
        ? [
            {
              id: alone.questionId,
              title: title ?? "",
              isList: alone.choiceQuestion?.type === SEVERAL,
            },
          ]
        : []),
      ...questions.map(({ questionId, rowQuestion }) => ({
        id: questionId,
        title: [title, rowQuestion?.title].filter(Boolean).join(": "),
        isList: grid?.columns?.type === SEVERAL,
      })),
    ];
  });
  return withOwnTitles(
    all.flatMap(({ id, ...question }) => (id ? [{ id, ...question }] : [])),
  );
}

/** Each title is there once: a second “Phone” is called “Phone (2)”. */
function withOwnTitles<Titled extends FormQuestion>(all: Titled[]): Titled[] {
  const taken = new Set<string>();
  return all.map((question) => {
    const title =
      question.title.replace(/\s+/g, " ").trim() || "Untitled question";
    let own = title;
    for (let count = 2; taken.has(own); count++) own = `${title} (${count})`;
    taken.add(own);
    return { ...question, title: own };
  });
}

/**
 * What a person answered, by the id of each question, and the titles that the
 * questions have now. Without an answer it is empty. A question that was deleted
 * since is still there if it was answered.
 */
export function answersTo(
  known: KnownQuestion[],
  given: Record<string, GoogleAnswer>,
): { answers: Record<string, Json>; questions: FormQuestion[] } {
  const ids = new Set(known.map(({ id }) => id));
  const deleted = Object.keys(given)
    .filter((id) => !ids.has(id))
    .map((id) => ({ id, title: "Deleted question", isList: false }));
  const all = withOwnTitles([...known, ...deleted]);
  return {
    answers: Object.fromEntries(
      all.map(({ id, isList }) => {
        const texts = textsOf(given[id]);
        return [id, isList && texts.length > 0 ? texts : texts.join(", ")];
      }),
    ),
    questions: all.map(({ id, title }) => ({ id, title })),
  };
}

const textsOf = ({
  textAnswers,
  fileUploadAnswers,
}: GoogleAnswer = {}): string[] => [
  ...(textAnswers?.answers ?? []).map(({ value = "" }) => value),
  ...(fileUploadAnswers?.answers ?? []).map(
    ({ fileId = "" }) => `https://drive.google.com/open?id=${fileId}`,
  ),
];
