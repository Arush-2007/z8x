import { nodes } from "@z8x/nodes";
import { expect, test } from "vitest";
import { FakeForm, type Server } from "./apps-script";

const { start } = nodes.find("google-form", 1) ?? {};
const script =
  (start?.kind === "webhook" &&
    start.setupText?.({ address: "https://x.example/1", secret: "s" })) ||
  "";

/** A form connected to a server that always gives this answer. */
async function connect(answer: () => number | null) {
  const received: string[] = [];
  const server: Server = async ({ payload }) => {
    const status = answer();
    if (status === null) return null;
    if (status < 300) received.push(JSON.parse(payload).responseId);
    return { status, text: "from the server" };
  };
  const form = new FakeForm(script, server);
  await form.run("setup");
  return { form, received };
}

test("setting it up twice does not send answers twice", async () => {
  const { form, received } = await connect(() => 200);
  await form.run("setup");
  await form.submit("a", {});
  expect(form.world.triggers).toHaveLength(2);
  expect(received).toEqual(["a"]);
});

test.for([null, 408, 429, 500, 503])(
  "an answer is kept and sent again after %s",
  async (failure) => {
    let status: number | null = failure;
    const { form, received } = await connect(() => status);
    await form.submit("a", {});
    expect(form.emails).toEqual([]);
    expect(form.waiting()).toBe(1);

    status = 200;
    await form.passHours(1);
    expect(received).toEqual(["a"]);
    expect(form.waiting()).toBe(0);
  },
);

test.for([400, 401, 404, 413])(
  "a wrong setup is reported at once after %s, and the answer arrives once it is right",
  async (refusal) => {
    let status = refusal;
    const { form, received } = await connect(() => status);
    await form.submit("a", {});
    expect(form.emails).toHaveLength(1);
    expect(form.emails[0]).toContain(String(status));
    expect(form.emails[0]).toContain("from the server");

    status = 200;
    await form.passHours(1);
    expect(received).toEqual(["a"]);
    expect(form.waiting()).toBe(0);
    expect(form.emails).toHaveLength(1);
  },
);

test("an answer is kept before it is sent, in case Google stops the script", async () => {
  let kept = 0;
  const form: FakeForm = new FakeForm(script, async () => {
    kept = form.waiting();
    return { status: 200, text: "" };
  });
  await form.run("setup");
  await form.submit("a", {});
  expect(kept).toBe(1);
  expect(form.waiting()).toBe(0);
});

test("an answer is still sent when Google has no room to keep it", async () => {
  let status = 200;
  const { form, received } = await connect(() => status);
  form.world.storageIsFull = true;
  await form.submit("a", {});
  expect(received).toEqual(["a"]);
  expect(form.emails).toEqual([]);

  status = 503;
  await form.submit("b", {});
  expect(form.emails[0]).toContain("Storage is full");
});

test("the owner hears about it after 24 hours, and it gives up after 7 days", async () => {
  const { form } = await connect(() => null);
  await form.submit("a", {});
  const hours = 60 * 60 * 1000;
  form.world.now += 23 * hours;
  await form.passHours(1);
  expect(form.emails).toEqual([]);
  await form.passHours(1);
  expect(form.emails).toEqual([
    expect.stringContaining("not arrived for over 24 hours: 1"),
  ]);

  form.world.now += 6 * 24 * hours;
  await form.passHours(1);
  expect(form.waiting()).toBe(0);
  expect(form.emails[1]).toContain("Gave up after 7 days");
  expect(form.emails[1]).toContain("workflow: a.");

  await form.passHours(1);
  expect(form.emails).toHaveLength(2);
});

test("it waits a minute when the server is busy, and goes on", async () => {
  let up = false;
  let calls = 0;
  const { form, received } = await connect(() => {
    if (!up) return null;
    // Busy every other time.
    return calls++ % 2 === 0 ? 429 : 200;
  });
  for (const id of ["a", "b", "c"]) await form.submit(id, {});
  up = true;
  await form.passHours(1);
  expect(received).toEqual(["a", "b", "c"]);
  expect(form.world.slept).toBe(3 * 60_000);
});

test("one answer that is refused does not hold up the others", async () => {
  let up = false;
  const sent: string[] = [];
  const form = new FakeForm(script, async ({ payload }) => {
    if (!up) return null;
    const { responseId } = JSON.parse(payload);
    if (responseId === "bad") return { status: 400, text: "refused" };
    sent.push(responseId);
    return { status: 200, text: "" };
  });
  await form.run("setup");
  for (const id of ["bad", "good"]) await form.submit(id, {});
  up = true;
  await form.passHours(1);
  expect(sent).toEqual(["good"]);
  expect(form.emails[0]).toContain("refused");
});

test("an answer that the owner deleted is forgotten", async () => {
  const { form } = await connect(() => null);
  await form.submit("a", {});
  form.world.responses = [];
  await form.passHours(1);
  expect(form.waiting()).toBe(0);
  expect(form.emails).toEqual([]);
});
