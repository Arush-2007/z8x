/** Lower case, as the web app gives the names of headers. */
export const SIGNATURE_HEADER = "x-z8x-signature";

/**
 * The Apps Script that a customer pastes into their Google Form.
 *
 * - It signs the exact text it sends, as UTF-8 bytes. The shorter
 *   `computeHmacSha256Signature` does not say how it turns text into bytes, and
 *   an answer with an accent or an emoji could then be refused.
 * - It fails loudly. An error makes Google email the owner of the form, while a
 *   caught one would leave a form that silently starts nothing.
 * - It keeps an answer until our server has taken it, and tries again every hour.
 *   So an answer also arrives after the owner has mended a wrong setup. Sending
 *   one twice is harmless, because its id starts only one run.
 */
export function formScript({
  address,
  secret,
}: {
  address: string;
  secret: string;
}): string {
  return `// Sends every answer to this form to your workflow.
//
// 1. In your form, open the menu with three dots and choose Apps Script.
// 2. Replace everything there with this text, and save it.
// 3. Choose "setup" at the top, press Run, and allow what Google asks.
//
// The secret below is like a password: whoever has it can start your workflow.
var ADDRESS = ${JSON.stringify(address)};
var SECRET = ${JSON.stringify(secret)};

var HOUR = 60 * 60 * 1000;
var REPORT_AFTER = 24 * HOUR;
var GIVE_UP_AFTER = 7 * 24 * HOUR;
// Google stops a script after 6 minutes.
var WORK_AT_MOST = 4.5 * 60 * 1000;
var WAITING = 'waiting:';

// Run this once. Running it again is harmless.
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    var name = trigger.getHandlerFunction();
    if (name === 'onFormSubmit' || name === 'sendWaiting') {
      ScriptApp.deleteTrigger(trigger);
    }
  });
  ScriptApp.newTrigger('onFormSubmit')
    .forForm(FormApp.getActiveForm()).onFormSubmit().create();
  ScriptApp.newTrigger('sendWaiting').timeBased().everyHours(1).create();
}

// Google calls this for every answer.
function onFormSubmit(event) {
  var saved = PropertiesService.getScriptProperties();
  var key = WAITING + event.response.getId();
  // Kept before it is sent, so it is not lost if the setup is wrong or Google
  // stops this script. sendWaiting sends what is still kept.
  var notKept = null;
  try {
    saved.setProperty(key, String(Date.now()));
  } catch (error) {
    notKept = error;
  }
  var result = send(event.source, event.response);
  if (result.delivered) {
    saved.deleteProperty(key);
  } else if (notKept) {
    throw notKept;
  }
}

// Google calls this every hour. It sends the answers that did not arrive.
function sendWaiting() {
  var stopAt = Date.now() + WORK_AT_MOST;
  var saved = PropertiesService.getScriptProperties();
  var since = saved.getProperties();
  var keys = Object.keys(since)
    .filter(function (key) { return key.indexOf(WAITING) === 0; })
    .sort(function (a, b) { return since[a] - since[b]; });
  if (keys.length === 0) return;

  var form = FormApp.getActiveForm();
  var stopped = false;
  var problem = null;
  var late = 0;
  var lost = [];

  keys.forEach(function (key) {
    var id = key.slice(WAITING.length);
    var delivered = false;
    if (!stopped) {
      try {
        delivered = sendAgain(form, id, stopAt);
        // The server is still down, so the others wait an hour as well.
        stopped = !delivered || Date.now() > stopAt;
      } catch (error) {
        // One answer that cannot be sent must not hold up the others.
        problem = error;
      }
    }
    var age = Date.now() - Number(since[key]);
    if (delivered || age > GIVE_UP_AFTER) saved.deleteProperty(key);
    if (delivered) return;
    if (age > GIVE_UP_AFTER) lost.push(id);
    else if (age > REPORT_AFTER) late++;
  });

  // An error here makes Google email the owner of the form.
  var reason = problem ? ' ' + problem.message : '';
  if (lost.length > 0) {
    throw new Error('Gave up after 7 days. These answers did not start your ' +
      'workflow: ' + lost.join(', ') + '.' + reason);
  }
  if (late > 0) {
    throw new Error('Answers that have not arrived for over 24 hours: ' + late +
      '. They are sent again every hour, for 7 days.' + reason);
  }
  if (problem) throw problem;
}

// Says whether the answer arrived. Waits while the server is only busy.
function sendAgain(form, id, stopAt) {
  var response = form.getResponse(id);
  if (!response) return true; // The owner has deleted it.
  var result = send(form, response);
  while (result.waitMs && Date.now() + result.waitMs < stopAt) {
    Utilities.sleep(result.waitMs);
    result = send(form, response);
  }
  return result.delivered;
}

// Says whether the answer arrived, and how long to wait if the server is busy.
// Throws when trying again cannot help, because the setup is wrong.
function send(form, response) {
  var responses = {};
  response.getItemResponses().forEach(function (item) {
    var question = String(item.getItem().getTitle()).trim();
    if (question) responses[question] = item.getResponse();
  });
  var body = JSON.stringify({
    formId: form.getId(),
    formTitle: form.getTitle() || '',
    responseId: response.getId(),
    timestamp: response.getTimestamp(),
    respondentEmail: response.getRespondentEmail() || '',
    responses: responses
  });

  var answer;
  try {
    answer = UrlFetchApp.fetch(ADDRESS, {
      method: 'post',
      contentType: 'application/json',
      payload: body,
      headers: { 'X-Z8x-Signature': sign(body) },
      // Otherwise an error would hide which code the server answered.
      muteHttpExceptions: true
    });
  } catch (error) {
    console.warn('The server could not be reached: ' + error.message);
    return { delivered: false };
  }

  var code = answer.getResponseCode();
  if (code >= 200 && code < 300) return { delivered: true };
  if (code === 429) return { delivered: false, waitMs: 60 * 1000 };
  if (code === 408 || code >= 500) return { delivered: false };
  throw new Error('Your workflow refused this answer (' + code + '): ' +
    answer.getContentText() + '. Copy the script from your workflow again. The answer is kept for 7 days.');
}

// The signature of the exact text that is sent.
function sign(body) {
  var bytes = Utilities.computeHmacSignature(
    Utilities.MacAlgorithm.HMAC_SHA_256, body, SECRET, Utilities.Charset.UTF_8);
  return 'sha256=' + bytes.map(function (byte) {
    // Google gives bytes from -128 to 127.
    return ('0' + (byte & 255).toString(16)).slice(-2);
  }).join('');
}
`;
}
