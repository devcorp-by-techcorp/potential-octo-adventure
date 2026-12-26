const baseUrl = (import.meta.env.VITE_BACKEND_URL || "").replace(/\/$/, "");
const UNREACHABLE = "We couldn’t reach the studio. Please try again or contact us by email.";

async function post(path, body, accept) {
  try {
    return await fetch(`${baseUrl}/api${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: accept },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(75000),
    });
  } catch {
    throw new Error(UNREACHABLE);
  }
}

function failure(status, detail) {
  const error = new Error(
    typeof detail === "string" ? detail : "Please check your details and try again.",
  );
  error.status = status;
  return error;
}

async function readJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw failure(response.status, data.detail);
  return data;
}

export async function api(path, body) {
  return readJson(await post(path, body, "application/json"));
}

/**
 * Like `api`, for an answer that arrives in parts: `onText` gets each new part, and the whole answer
 * is returned at the end. Its text is the final word, and can differ from the parts.
 */
export async function streamApi(path, body, onText) {
  const response = await post(path, body, "text/event-stream");
  if (!(response.headers.get("content-type") || "").startsWith("text/event-stream")) {
    return readJson(response);
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let waiting = "";
  for (;;) {
    const { done, value } = await reader.read().catch(() => ({ done: true }));
    if (done) throw new Error(UNREACHABLE);
    const blocks = (waiting + value).split("\n\n");
    waiting = blocks.pop();
    for (const block of blocks) {
      const { type, ...event } = JSON.parse(block.slice("data: ".length));
      if (type === "delta") onText(event.text);
      if (type === "error") throw failure(event.status, event.detail);
      if (type === "done") return event;
    }
  }
}
