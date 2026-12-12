/**
 * Google Apps Script Web App Relay for Cloudflare Job Hunt Agent.
 *
 * Setup:
 * 1. Go to https://script.google.com and create a new project.
 * 2. Paste this file, save, then open Project Settings -> Script Properties
 *    and add: RELAY_SECRET = <a long random secret string>
 * 3. Deploy -> New deployment -> Web app:
 *      - Execute as: Me
 *      - Who has access: Anyone
 * 4. Copy the Web App URL and run:
 *      npx wrangler secret put APPS_SCRIPT_URL
 *      npx wrangler secret put APPS_SCRIPT_SECRET
 */

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    var props = PropertiesService.getScriptProperties();
    var expectedSecret = props.getProperty("RELAY_SECRET");

    if (!expectedSecret || payload.secret !== expectedSecret) {
      return jsonResponse({ ok: false, error: "Unauthorized" });
    }

    var sentKey = "SENT_" + payload.digestId;
    if (payload.digestId && props.getProperty(sentKey)) {
      return jsonResponse({ ok: true, deduplicated: true });
    }

    GmailApp.sendEmail(payload.to, payload.subject, payload.text || "", {
      htmlBody: payload.html,
      name: "Job Hunt Agent",
    });

    if (payload.digestId) {
      props.setProperty(sentKey, new Date().toISOString());
    }

    return jsonResponse({ ok: true });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
