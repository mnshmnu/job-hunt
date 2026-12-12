import type { Env } from "../types";

export interface EmailPayload {
  digestId: string;
  recipients: string[];
  subject: string;
  html: string;
  text: string;
}

export async function sendDigestEmail(
  env: Env,
  payload: EmailPayload
): Promise<{ provider: string; status: string }> {
  if (env.APPS_SCRIPT_URL && env.APPS_SCRIPT_SECRET) {
    const res = await fetch(env.APPS_SCRIPT_URL, {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: env.APPS_SCRIPT_SECRET,
        digestId: payload.digestId,
        to: payload.recipients.join(","),
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
      }),
    });

    const bodyText = await res.text();
    if (!res.ok) {
      throw new Error(`Apps Script relay failed (${res.status}): ${bodyText}`);
    }
    try {
      const parsed = JSON.parse(bodyText) as { ok?: boolean; error?: string };
      if (parsed.ok === false) {
        throw new Error(`Apps Script relay error: ${parsed.error ?? bodyText}`);
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("Apps Script relay error:")) {
        throw err;
      }
    }
    return { provider: "apps-script", status: "sent" };
  }

  if (env.RESEND_API_KEY && env.RESEND_FROM) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.RESEND_FROM,
        to: payload.recipients,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Resend failed (${res.status}): ${body}`);
    }
    return { provider: "resend", status: "sent" };
  }

  throw new Error(
    "No email relay configured. Set APPS_SCRIPT_URL + APPS_SCRIPT_SECRET (or RESEND_API_KEY + RESEND_FROM)."
  );
}
