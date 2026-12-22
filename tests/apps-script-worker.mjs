// Runs one function of a generated Apps Script the way Google does. Requests
// block, as they do there: the main thread sends them and writes the answer.
import { createHmac } from "node:crypto";
import { parentPort, workerData } from "node:worker_threads";

const { script, call, eventId, world, shared } = workerData;
const signal = new Int32Array(shared, 0, 2);
const answerBytes = new Uint8Array(shared, 8);

function ask(request) {
  Atomics.store(signal, 0, 0);
  parentPort.postMessage({ request, world });
  Atomics.wait(signal, 0, 0);
  const text = Buffer.from(answerBytes.slice(0, signal[1])).toString("utf8");
  return JSON.parse(text);
}

const FakeDate = class extends Date {
  static now() {
    return world.now;
  }
};

const responseOf = ({ id, email, answers, at }) => ({
  getId: () => id,
  getTimestamp: () => new Date(at),
  getRespondentEmail: () => email,
  getItemResponses: () =>
    Object.entries(answers).map(([title, answer]) => ({
      getItem: () => ({ getTitle: () => title }),
      getResponse: () => answer,
    })),
});

const form = {
  getId: () => "form-1",
  getTitle: () => "Test drive",
  getResponse(id) {
    const response = world.responses.find((one) => one.id === id);
    return response ? responseOf(response) : null;
  },
};

const newTrigger = (name) => {
  const trigger = { name, kind: "" };
  const builder = {
    forForm: () => builder,
    timeBased: () => builder,
    onFormSubmit() {
      trigger.kind = "submit";
      return builder;
    },
    everyHours(hours) {
      trigger.kind = `every ${hours} hours`;
      return builder;
    },
    create: () => world.triggers.push(trigger),
  };
  return builder;
};

const services = {
  Date: FakeDate,
  console: { warn() {} },
  FormApp: { getActiveForm: () => form },
  ScriptApp: {
    getProjectTriggers: () =>
      world.triggers.map((trigger) => ({
        trigger,
        getHandlerFunction: () => trigger.name,
      })),
    deleteTrigger({ trigger }) {
      world.triggers = world.triggers.filter((one) => one !== trigger);
    },
    newTrigger,
  },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperties: () => ({ ...world.properties }),
      setProperty(key, value) {
        if (world.storageIsFull) throw new Error("Storage is full");
        if (typeof value !== "string") throw new Error("Only text is saved");
        world.properties[key] = value;
      },
      deleteProperty(key) {
        delete world.properties[key];
      },
    }),
  },
  Utilities: {
    MacAlgorithm: { HMAC_SHA_256: "HMAC_SHA_256" },
    Charset: { UTF_8: "UTF_8" },
    sleep(ms) {
      world.now += ms;
      world.slept += ms;
    },
    computeHmacSignature(algorithm, text, key, charset) {
      // Anything else could turn text into other bytes than the server reads.
      if (algorithm !== "HMAC_SHA_256" || charset !== "UTF_8") {
        throw new Error("The script must sign UTF-8 text with HMAC-SHA256");
      }
      // Google gives bytes from -128 to 127.
      return [...createHmac("sha256", key).update(text, "utf8").digest()].map(
        (byte) => (byte > 127 ? byte - 256 : byte),
      );
    },
  },
  UrlFetchApp: {
    fetch(url, options) {
      const answer = ask({ url, ...options });
      if (answer === null) throw new Error(`Address unavailable: ${url}`);
      if (answer.status >= 300 && !options.muteHttpExceptions) {
        throw new Error(`Request failed: ${answer.status}`);
      }
      return {
        getResponseCode: () => answer.status,
        getContentText: () => answer.text,
      };
    },
  },
};

let thrown = null;
try {
  const functions = new Function(
    ...Object.keys(services),
    `${script}\nreturn { setup, onFormSubmit, sendWaiting };`,
  )(...Object.values(services));
  functions[call](
    call === "onFormSubmit"
      ? { source: form, response: form.getResponse(eventId) }
      : undefined,
  );
} catch (error) {
  thrown = error.message;
}
parentPort.postMessage({ done: { world, thrown } });
