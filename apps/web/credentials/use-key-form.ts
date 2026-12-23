import { useRef, useState } from "react";
import { sendKey } from "./requests";
import type { ShownLogin, ShownWay } from "./shown-logins";

/** One kind of key, such as “Bearer token”. */
export interface KeyType {
  id: string;
  name: string;
  login: ShownLogin;
  way: ShownWay;
}

/** Every kind of key of these logins. A login with only one has its own name. */
export const keyTypesOf = (logins: ShownLogin[]): KeyType[] =>
  logins.flatMap((login) =>
    login.ways.map((way) => ({
      id: `${login.app}:${way.id}`,
      name: login.ways.length === 1 ? login.name : way.name,
      login,
      way,
    })),
  );

/** What a person types to save a key, on the Credentials page and in a panel. */
export function useKeyForm(types: KeyType[], connectionId?: string) {
  const [typeId, setTypeId] = useState(types[0]?.id);
  const [name, setName] = useState("");
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  /** A second click may come before the button is drawn as disabled. */
  const isSending = useRef(false);
  const type = types.find(({ id }) => id === typeId) ?? types[0];
  const forget = (field: string) => {
    setProblem(null);
    setProblems(({ [field]: _, ...others }) => others);
  };

  return {
    types,
    type,
    name,
    typed,
    problems,
    problem,
    isSaving,
    /** Whether something would be lost by closing the form. */
    isTouched: name !== "" || Object.values(typed).some((text) => text !== ""),
    changeType(id: string) {
      setTypeId(id);
      // A secret must not wait in a field that nobody sees.
      setTyped({});
      setProblems({});
      setProblem(null);
    },
    changeName(text: string) {
      setName(text);
      forget("name");
    },
    change(field: string, text: string) {
      setTyped((now) => ({ ...now, [field]: text }));
      forget(field);
    },
    clear() {
      setName("");
      setTyped({});
      setProblems({});
      setProblem(null);
    },
    /** The id of the saved login, or null after showing what is wrong. */
    async save(): Promise<string | null> {
      if (!type || isSending.current) return null;
      isSending.current = true;
      setIsSaving(true);
      setProblems({});
      setProblem(null);
      const { login, way } = type;
      const answer = await sendKey({
        app: login.app,
        way: way.id,
        typed,
        ...(connectionId === undefined ? { name } : { connectionId }),
      });
      isSending.current = false;
      setIsSaving(false);
      if ("id" in answer) return answer.id;
      if ("problems" in answer) setProblems(answer.problems);
      else setProblem(answer.problem);
      return null;
    },
  };
}

export type KeyFormState = ReturnType<typeof useKeyForm>;
