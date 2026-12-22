import { limits } from "@z8x/core/limits";
import { type IntakeAnswer, receiveWebhook } from "@z8x/core/triggers";
import { nodes } from "@z8x/nodes";
import { readBody } from "../../../read-body";
import { secretKey, triggers } from "../../../triggers";

/** Both webhook addresses lead here. */
export async function POST(request: Request): Promise<Response> {
  const body = await readBody(request, limits.webhookBodyBytes);
  if (!body) return respond({ status: 413, message: "Too large" });

  const { pathname, searchParams } = new URL(request.url);
  return respond(
    await receiveWebhook(
      {
        method: request.method,
        path: pathname,
        headers: Object.fromEntries(request.headers),
        query: Object.fromEntries(searchParams),
        body,
      },
      { triggers: triggers(), nodes, secretKey: secretKey() },
    ),
  );
}

function respond({ status, message, retryAfterSeconds }: IntakeAnswer) {
  return Response.json(
    { message },
    {
      status,
      headers: retryAfterSeconds
        ? { "Retry-After": String(retryAfterSeconds) }
        : {},
    },
  );
}
